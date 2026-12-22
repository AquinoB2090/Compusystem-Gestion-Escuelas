begin;

create function public.finanzas_registrar_recibo_gasto_fijo(
  p_categoria text,
  p_fecha date,
  p_periodo date,
  p_monto numeric,
  p_estado text,
  p_fecha_pago date,
  p_pagado_a text
)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_descripcion text;
  v_periodicidad text;
  v_periodo_esperado date;
  v_cuenta_id bigint;
  v_gasto_fijo_id bigint;
  v_activo_original boolean;
  v_registro_id bigint;
begin
  if not exists (
    select 1 from perfiles
    where id = auth.uid() and activo = true and rol = 'admin'
  ) then
    raise exception 'Solo administración puede registrar recibos' using errcode = '42501';
  end if;

  v_descripcion := case lower(btrim(p_categoria))
    when 'luz' then 'Luz'
    when 'agua' then 'Agua'
    when 'internet' then 'Internet'
    when 'comida' then 'Comida'
    else null
  end;
  if v_descripcion is null then
    raise exception 'Selecciona un tipo de recibo válido' using errcode = '22023';
  end if;
  v_periodicidad := case when v_descripcion = 'Comida' then 'diaria' else 'mensual' end;

  if p_fecha is null or p_monto is null or p_monto <= 0 then
    raise exception 'La fecha y el monto positivo son obligatorios' using errcode = '22023';
  end if;
  if p_estado is null
    or p_estado not in ('pendiente', 'pagado')
    or (p_estado = 'pendiente' and p_fecha_pago is not null)
    or (p_estado = 'pagado' and (p_fecha_pago is null or p_fecha_pago < p_fecha)) then
    raise exception 'Indica el estado y la fecha de pago correspondiente' using errcode = '22023';
  end if;
  v_periodo_esperado := case
    when v_periodicidad = 'diaria' then p_fecha
    else date_trunc('month', p_fecha)::date
  end;
  if p_periodo is distinct from v_periodo_esperado then
    raise exception 'El periodo no corresponde a la fecha del recibo' using errcode = '22023';
  end if;

  select id into v_cuenta_id
    from finanzas_cuentas
    where codigo = '6.01' and tipo = 'gasto' and activa = true and permite_movimientos = true;
  if v_cuenta_id is null then
    raise exception 'Falta una cuenta de gastos activa (6.01)' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtext('finanzas-recibo:' || lower(v_descripcion)));
  select id, activo into v_gasto_fijo_id, v_activo_original
    from finanzas_gastos_fijos
    where lower(btrim(descripcion)) = lower(v_descripcion)
      and periodicidad = v_periodicidad
    order by activo desc, id desc
    limit 1
    for update;

  if not found then
    insert into finanzas_gastos_fijos(
      descripcion, periodicidad, monto, dia_pago, cuenta_id, activo, creado_por
    )
    values (v_descripcion, v_periodicidad, p_monto, 1, v_cuenta_id, true, auth.uid())
    returning id into v_gasto_fijo_id;
    v_activo_original := false;
  elsif not v_activo_original then
    update finanzas_gastos_fijos set activo = true where id = v_gasto_fijo_id;
  end if;

  v_registro_id := finanzas_registrar_gasto_fijo_variable_estado_con_beneficiario(
    v_gasto_fijo_id,
    p_fecha,
    p_periodo,
    p_monto,
    p_estado,
    p_fecha_pago,
    p_pagado_a
  );

  if not v_activo_original then
    update finanzas_gastos_fijos set activo = false where id = v_gasto_fijo_id;
  end if;
  return v_registro_id;
end;
$$;
revoke all on function public.finanzas_registrar_recibo_gasto_fijo(text,date,date,numeric,text,date,text) from public, anon;
grant execute on function public.finanzas_registrar_recibo_gasto_fijo(text,date,date,numeric,text,date,text) to authenticated;

commit;
