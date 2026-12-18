begin;

-- The predecessor row may belong to another salesperson. Let the chain trigger
-- update its successor pointer without granting broad update access to orders.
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

commit;
