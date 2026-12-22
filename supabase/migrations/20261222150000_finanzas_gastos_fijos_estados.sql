begin;

alter table public.finanzas_gastos_fijos_registros
  add column estado text not null default 'pagado'
    check (estado in ('pendiente','pagado')),
  add column fecha_pago date,
  add column asiento_pago_id bigint unique
    references public.finanzas_asientos(id) on delete restrict;

update public.finanzas_gastos_fijos_registros
set fecha_pago = fecha
where estado = 'pagado' and fecha_pago is null;

alter table public.finanzas_gastos_fijos_registros
  add constraint finanzas_gastos_fijos_registros_pago_estado_check
  check (
    (estado = 'pendiente' and fecha_pago is null and asiento_pago_id is null)
    or (estado = 'pagado' and fecha_pago is not null)
  );

create function public.finanzas_pagar_gasto_fijo_variable(
  p_registro_id bigint,
  p_fecha_pago date
)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_estado text;
  v_gasto_descripcion text;
  v_fecha_factura date;
  v_monto numeric(14,2);
  v_caja bigint;
  v_cuenta_pagar bigint;
  v_asiento_pago bigint;
begin
  if not exists (
    select 1 from perfiles
    where id = auth.uid() and activo = true and rol = 'admin'
  ) then
    raise exception 'Solo administración puede registrar pagos' using errcode = '42501';
  end if;
  if p_fecha_pago is null then
    raise exception 'La fecha de pago es obligatoria' using errcode = '22023';
  end if;

  select r.estado, g.descripcion, r.fecha, r.monto
    into v_estado, v_gasto_descripcion, v_fecha_factura, v_monto
    from finanzas_gastos_fijos_registros r
    join finanzas_gastos_fijos g on g.id = r.gasto_fijo_id
    where r.id = p_registro_id
    for update of r;
  if not found then
    raise exception 'No se encontró el recibo pendiente' using errcode = 'P0002';
  end if;
  if v_estado <> 'pendiente' then
    raise exception 'El recibo ya está pagado' using errcode = '23514';
  end if;
  if p_fecha_pago < v_fecha_factura then
    raise exception 'La fecha de pago no puede ser anterior a la fecha de factura' using errcode = '22023';
  end if;

  select id into v_caja from finanzas_cuentas
    where codigo = '1.01' and tipo = 'activo' and activa = true and permite_movimientos = true;
  select id into v_cuenta_pagar from finanzas_cuentas
    where codigo = '2.01' and tipo = 'pasivo' and activa = true and permite_movimientos = true;
  if v_caja is null or v_cuenta_pagar is null then
    raise exception 'Falta una cuenta activa de caja (1.01) o cuentas por pagar (2.01)' using errcode = '23514';
  end if;

  v_asiento_pago := finanzas_registrar_asiento(
    p_fecha_pago,
    'Pago de recibo: ' || v_gasto_descripcion,
    'manual',
    'gasto-fijo-pago:' || p_registro_id,
    jsonb_build_array(
      jsonb_build_object('cuenta_id', v_cuenta_pagar, 'descripcion', 'Liquidación de cuenta por pagar', 'debe', v_monto, 'haber', 0),
      jsonb_build_object('cuenta_id', v_caja, 'descripcion', 'Pago de recibo', 'debe', 0, 'haber', v_monto)
    )
  );

  update finanzas_gastos_fijos_registros
    set estado = 'pagado', fecha_pago = p_fecha_pago, asiento_pago_id = v_asiento_pago
    where id = p_registro_id;
  return v_asiento_pago;
end;
$$;
revoke all on function public.finanzas_pagar_gasto_fijo_variable(bigint,date) from public, anon;
grant execute on function public.finanzas_pagar_gasto_fijo_variable(bigint,date) to authenticated;

create function public.finanzas_registrar_gasto_fijo_variable_estado(
  p_gasto_fijo_id bigint,
  p_fecha date,
  p_periodo date,
  p_monto numeric,
  p_estado text,
  p_fecha_pago date
)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_descripcion text;
  v_periodicidad text;
  v_cuenta_gasto bigint;
  v_cuenta_pagar bigint;
  v_periodo_esperado date;
  v_asiento_factura bigint;
  v_registro bigint;
begin
  if not exists (
    select 1 from perfiles
    where id = auth.uid() and activo = true and rol = 'admin'
  ) then
    raise exception 'Solo administración puede registrar gastos' using errcode = '42501';
  end if;
  if p_fecha is null or p_monto is null or p_monto <= 0 then
    raise exception 'La fecha y el monto positivo son obligatorios' using errcode = '22023';
  end if;
  if p_estado is null
    or p_estado not in ('pendiente','pagado')
    or (p_estado = 'pendiente' and p_fecha_pago is not null)
    or (p_estado = 'pagado' and p_fecha_pago is null)
    or (p_estado = 'pagado' and p_fecha_pago < p_fecha) then
    raise exception 'Indica el estado y la fecha de pago correspondiente' using errcode = '22023';
  end if;

  select descripcion, periodicidad, cuenta_id
    into v_descripcion, v_periodicidad, v_cuenta_gasto
    from finanzas_gastos_fijos
    where id = p_gasto_fijo_id and activo = true
    for update;
  if not found then
    raise exception 'El gasto fijo no existe o está inactivo' using errcode = 'P0002';
  end if;
  if v_periodicidad not in ('diaria', 'mensual') then
    raise exception 'Solo se pueden registrar importes para gastos mensuales o diarios' using errcode = '22023';
  end if;

  v_periodo_esperado := case
    when v_periodicidad = 'diaria' then p_fecha
    else date_trunc('month', p_fecha)::date
  end;
  if p_periodo is distinct from v_periodo_esperado then
    raise exception 'El periodo no corresponde a la fecha del gasto' using errcode = '22023';
  end if;
  if exists (
    select 1 from finanzas_gastos_fijos_registros
    where gasto_fijo_id = p_gasto_fijo_id and periodo = p_periodo
  ) then
    raise exception 'Ya existe un registro de este gasto para el periodo indicado' using errcode = '23505';
  end if;

  select id into v_cuenta_pagar from finanzas_cuentas
    where codigo = '2.01' and tipo = 'pasivo' and activa = true and permite_movimientos = true;
  if v_cuenta_pagar is null then
    raise exception 'Falta una cuenta de cuentas por pagar activa (2.01)' using errcode = '23514';
  end if;
  if not exists (
    select 1 from finanzas_cuentas
    where id = v_cuenta_gasto and tipo = 'gasto' and activa = true and permite_movimientos = true
  ) then
    raise exception 'La cuenta del gasto debe ser una cuenta de gasto activa' using errcode = '23514';
  end if;

  v_asiento_factura := finanzas_registrar_asiento(
    p_fecha,
    'Factura de gasto: ' || v_descripcion,
    'manual',
    format('gasto-fijo-factura:%s:%s', p_gasto_fijo_id, to_char(p_periodo, 'YYYY-MM-DD')),
    jsonb_build_array(
      jsonb_build_object('cuenta_id', v_cuenta_gasto, 'descripcion', v_descripcion, 'debe', p_monto, 'haber', 0),
      jsonb_build_object('cuenta_id', v_cuenta_pagar, 'descripcion', 'Factura pendiente de pago', 'debe', 0, 'haber', p_monto)
    )
  );

  insert into finanzas_gastos_fijos_registros(
    gasto_fijo_id, fecha, periodo, monto, asiento_id, estado, creado_por
  )
  values (p_gasto_fijo_id, p_fecha, p_periodo, p_monto, v_asiento_factura, 'pendiente', auth.uid())
  returning id into v_registro;

  if p_estado = 'pagado' then
    perform finanzas_pagar_gasto_fijo_variable(v_registro, p_fecha_pago);
  end if;
  return v_registro;
end;
$$;
revoke all on function public.finanzas_registrar_gasto_fijo_variable_estado(bigint,date,date,numeric,text,date) from public, anon;
grant execute on function public.finanzas_registrar_gasto_fijo_variable_estado(bigint,date,date,numeric,text,date) to authenticated;

-- Mantiene compatibilidad con clientes que aún llaman a la RPC anterior.
create or replace function public.finanzas_registrar_gasto_fijo_variable(
  p_gasto_fijo_id bigint,
  p_fecha date,
  p_periodo date,
  p_monto numeric
)
returns bigint language plpgsql security definer set search_path = public as $$
begin
  return finanzas_registrar_gasto_fijo_variable_estado(
    p_gasto_fijo_id, p_fecha, p_periodo, p_monto, 'pagado', p_fecha
  );
end;
$$;
revoke all on function public.finanzas_registrar_gasto_fijo_variable(bigint,date,date,numeric) from public, anon;
grant execute on function public.finanzas_registrar_gasto_fijo_variable(bigint,date,date,numeric) to authenticated;

commit;
