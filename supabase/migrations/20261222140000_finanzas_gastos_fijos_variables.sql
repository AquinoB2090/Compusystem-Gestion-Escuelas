begin;

alter table public.finanzas_gastos_fijos
  drop constraint if exists finanzas_gastos_fijos_periodicidad_check;
alter table public.finanzas_gastos_fijos
  add constraint finanzas_gastos_fijos_periodicidad_check
  check (periodicidad in ('diaria','semanal','quincenal','mensual','anual'));

create table public.finanzas_gastos_fijos_registros (
  id bigint generated always as identity primary key,
  gasto_fijo_id bigint not null references public.finanzas_gastos_fijos(id) on delete restrict,
  fecha date not null,
  periodo date not null,
  monto numeric(14,2) not null check (monto > 0),
  asiento_id bigint not null unique references public.finanzas_asientos(id) on delete restrict,
  creado_por uuid references public.perfiles(id) on delete restrict,
  creado_en timestamptz not null default now(),
  unique (gasto_fijo_id, periodo)
);
create index finanzas_gastos_fijos_registros_fecha_idx
  on public.finanzas_gastos_fijos_registros(fecha desc);

alter table public.finanzas_gastos_fijos_registros enable row level security;
create policy finanzas_gastos_fijos_registros_admin_read
  on public.finanzas_gastos_fijos_registros for select to authenticated
  using (exists (
    select 1 from public.perfiles p
    where p.id = auth.uid() and p.activo = true and p.rol = 'admin'
  ));
grant select on public.finanzas_gastos_fijos_registros to authenticated;

create function public.finanzas_registrar_gasto_fijo_variable(
  p_gasto_fijo_id bigint,
  p_fecha date,
  p_periodo date,
  p_monto numeric
)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_descripcion text;
  v_periodicidad text;
  v_cuenta_gasto bigint;
  v_caja bigint;
  v_periodo_esperado date;
  v_asiento bigint;
  v_registro bigint;
  v_origen_id text;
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

  select id into v_caja from finanzas_cuentas
    where codigo = '1.01' and tipo = 'activo' and activa = true and permite_movimientos = true;
  if v_caja is null then
    raise exception 'Falta una cuenta de caja activa (1.01)' using errcode = '23514';
  end if;
  if not exists (
    select 1 from finanzas_cuentas
    where id = v_cuenta_gasto and tipo = 'gasto' and activa = true and permite_movimientos = true
  ) then
    raise exception 'La cuenta del gasto debe ser una cuenta de gasto activa' using errcode = '23514';
  end if;

  v_origen_id := format(
    'gasto-fijo:%s:%s',
    p_gasto_fijo_id,
    to_char(p_periodo, 'YYYY-MM-DD')
  );
  v_asiento := finanzas_registrar_asiento(
    p_fecha,
    'Gasto fijo pagado: ' || v_descripcion,
    'manual',
    v_origen_id,
    jsonb_build_array(
      jsonb_build_object('cuenta_id', v_cuenta_gasto, 'descripcion', v_descripcion, 'debe', p_monto, 'haber', 0),
      jsonb_build_object('cuenta_id', v_caja, 'descripcion', 'Pago de gasto fijo', 'debe', 0, 'haber', p_monto)
    )
  );

  insert into finanzas_gastos_fijos_registros(gasto_fijo_id, fecha, periodo, monto, asiento_id, creado_por)
  values (p_gasto_fijo_id, p_fecha, p_periodo, p_monto, v_asiento, auth.uid())
  returning id into v_registro;
  return v_registro;
end;
$$;
revoke all on function public.finanzas_registrar_gasto_fijo_variable(bigint,date,date,numeric) from public, anon;
grant execute on function public.finanzas_registrar_gasto_fijo_variable(bigint,date,date,numeric) to authenticated;

commit;
