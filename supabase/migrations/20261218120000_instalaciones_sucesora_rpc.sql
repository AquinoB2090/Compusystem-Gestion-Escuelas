begin;

alter table public.instalaciones_equipos
  add column if not exists periodo_mantenimiento_meses integer not null default 6
  check (periodo_mantenimiento_meses between 1 and 36);

-- The predecessor row is often owned by a different salesperson. The trigger must
-- be able to set its successor pointer without granting users broad update access.
alter function public.instalaciones_actualizar_cadena_orden() security definer;
alter function public.instalaciones_actualizar_cadena_orden() set search_path = public;

create or replace function public.instalaciones_crear_orden_sucesora(p_orden_id bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  anterior public.instalaciones_salidas%rowtype;
  nueva_id bigint;
begin
  if not exists (
    select 1 from public.perfiles p
    where p.id = auth.uid() and p.activo and p.rol in ('admin','ventas')
  ) then
    raise exception 'No tienes permiso para crear órdenes de instalaciones';
  end if;

  select * into anterior
  from public.instalaciones_salidas
  where id = p_orden_id
  for update;

  if not found then raise exception 'La orden anterior no existe'; end if;
  if anterior.estado <> 'finalizada' then raise exception 'Solo puedes crear la siguiente orden desde una orden finalizada'; end if;
  if anterior.orden_siguiente_id is not null then raise exception 'Esta orden ya tiene una sucesora'; end if;

  insert into public.instalaciones_salidas (
    nombre_cliente, lugar, descripcion_solicitud, tecnico, estado,
    orden_anterior_id, creado_por
  ) values (
    anterior.nombre_cliente,
    anterior.lugar,
    coalesce(nullif(trim(anterior.descripcion_solicitud), ''), 'Continuación de ' || anterior.numero),
    anterior.tecnico,
    'activa',
    anterior.id,
    auth.uid()
  ) returning id into nueva_id;

  insert into public.instalaciones_orden_equipos (
    orden_id, equipo_id, tipo_servicio, estado, motivo_omision, tecnico, creado_por
  )
  select nueva_id, oe.equipo_id, oe.tipo_servicio, null, '', coalesce(nullif(oe.tecnico, ''), anterior.tecnico), auth.uid()
  from public.instalaciones_orden_equipos oe
  where oe.orden_id = anterior.id;

  return nueva_id;
end;
$$;

revoke all on function public.instalaciones_crear_orden_sucesora(bigint) from public, anon;
grant execute on function public.instalaciones_crear_orden_sucesora(bigint) to authenticated;

create or replace function public.instalaciones_completar_equipo_orden_historica(
  p_orden_id bigint,
  p_equipo_id bigint,
  p_tipo_servicio text,
  p_estado text,
  p_motivo_omision text,
  p_observaciones text,
  p_repuestos text,
  p_tecnico text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  orden public.instalaciones_salidas%rowtype;
  equipo public.instalaciones_equipos%rowtype;
  nuevo_detalle bigint;
  permiso_previo text;
  fecha_servicio date;
begin
  if not exists (
    select 1 from public.perfiles p
    where p.id = auth.uid() and p.activo and p.rol = 'admin'
  ) then raise exception 'Solo administración puede completar el historial de órdenes finalizadas'; end if;

  select * into orden from public.instalaciones_salidas where id = p_orden_id;
  if not found or orden.estado <> 'finalizada' then raise exception 'La corrección aplica solo a órdenes finalizadas existentes'; end if;
  select * into equipo from public.instalaciones_equipos where id = p_equipo_id;
  if not found or lower(trim(equipo.cliente)) <> lower(trim(orden.nombre_cliente)) then raise exception 'El equipo debe pertenecer al mismo cliente de la orden'; end if;
  if p_tipo_servicio not in ('mantenimiento','reparacion','instalacion','diagnostico') then raise exception 'Tipo de servicio inválido'; end if;
  if p_estado not in ('realizado','omitido') then raise exception 'El servicio debe quedar realizado u omitido'; end if;
  if p_estado = 'omitido' and length(trim(coalesce(p_motivo_omision,''))) = 0 then raise exception 'Indica el motivo obligatorio de la omisión'; end if;

  permiso_previo := current_setting('app.instalaciones_auditoria_especial', true);
  perform set_config('app.instalaciones_auditoria_especial', 'on', true);
  insert into public.instalaciones_orden_equipos(
    orden_id,equipo_id,tipo_servicio,estado,motivo_omision,observaciones,repuestos,tecnico,creado_por
  ) values (
    orden.id,p_equipo_id,p_tipo_servicio,p_estado,coalesce(p_motivo_omision,''),coalesce(p_observaciones,''),coalesce(p_repuestos,''),coalesce(p_tecnico,''),auth.uid()
  ) returning id into nuevo_detalle;
  if p_estado = 'realizado' and p_tipo_servicio = 'mantenimiento' then
    fecha_servicio := coalesce(orden.fecha_fin::date, orden.fecha_inicio::date);
    if equipo.ultimo_mantenimiento is null or equipo.ultimo_mantenimiento < fecha_servicio then
      update public.instalaciones_equipos
      set ultimo_mantenimiento = fecha_servicio,
          proximo_mantenimiento = fecha_servicio + make_interval(months => equipo.periodo_mantenimiento_meses)
      where id = equipo.id;
    end if;
  end if;
  perform set_config('app.instalaciones_auditoria_especial', coalesce(permiso_previo,''), true);
  return nuevo_detalle;
end;
$$;

revoke all on function public.instalaciones_completar_equipo_orden_historica(bigint,bigint,text,text,text,text,text,text) from public, anon;
grant execute on function public.instalaciones_completar_equipo_orden_historica(bigint,bigint,text,text,text,text,text,text) to authenticated;

commit;
