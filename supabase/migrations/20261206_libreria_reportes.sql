begin;

create or replace function public.libreria_reportes(p_desde date,p_hasta date,p_agrupacion text default 'day')
returns jsonb
language plpgsql security definer set search_path=public
as $$
declare v_group text;
begin
 if not exists(select 1 from public.perfiles where id=auth.uid() and activo=true and rol in ('admin','ventas')) then raise exception 'No tienes acceso a Librería.' using errcode='42501'; end if;
 if p_desde is null or p_hasta is null or p_hasta<p_desde or p_hasta-p_desde>366 then raise exception 'Selecciona un rango válido de hasta 367 días.' using errcode='22023'; end if;
 v_group:=case p_agrupacion when 'day' then 'day' when 'week' then 'week' when 'month' then 'month' else null end;
 if v_group is null then raise exception 'La agrupación debe ser día, semana o mes.' using errcode='22023'; end if;
 return (
  with sales as (
    select s.id,s.numero,s.total,s.creado_en,date_trunc(v_group,s.creado_en at time zone 'America/Guatemala') as periodo
    from public.libreria_ventas s
    where s.estado='activa' and s.creado_en>=p_desde::timestamp at time zone 'America/Guatemala' and s.creado_en<(p_hasta+1)::timestamp at time zone 'America/Guatemala'
  ),
  lineas as (
    select d.venta_id,d.articulo_id,d.nombre_articulo,d.cantidad,d.total_linea,d.precio_costo,
      s.periodo,(d.total_linea-d.cantidad*d.precio_costo) as utilidad
    from public.libreria_venta_detalles d join sales s on s.id=d.venta_id
  ),
  periodo_ventas as (
    select periodo,count(*) transacciones,sum(total) total_ventas from sales group by periodo
  ),
  periodo_lineas as (
    select periodo,sum(total_linea) neto_lineas,sum(cantidad*precio_costo) costo,sum(utilidad) utilidad from lineas group by periodo
  ),
  ventas_resumen as (
    select pv.periodo,pv.transacciones,pv.total_ventas,coalesce(pl.costo,0) costo,coalesce(pl.utilidad,0) utilidad
    from periodo_ventas pv left join periodo_lineas pl using(periodo) order by pv.periodo
  ),
  articulos_vendidos as (
    select articulo_id,nombre_articulo,sum(cantidad) unidades,sum(total_linea) venta_neta,sum(cantidad*precio_costo) costo,sum(utilidad) utilidad
    from lineas where articulo_id is not null group by articulo_id,nombre_articulo
  ),
  mas_vendidos as (
    select a.articulo_id,a.nombre_articulo,a.unidades,a.venta_neta,a.utilidad from articulos_vendidos a order by a.unidades desc,a.nombre_articulo limit 10
  ),
  menor_rotacion as (
    select a.id articulo_id,a.nombre nombre_articulo,coalesce(v.unidades,0) unidades,coalesce(v.venta_neta,0) venta_neta
    from public.libreria_articulos a left join articulos_vendidos v on v.articulo_id=a.id where a.activo=true order by coalesce(v.unidades,0),a.nombre limit 10
  ),
  existencia_baja as (
    select id,codigo,nombre,stock_actual,stock_minimo,precio_costo,precio_venta,agotado from public.libreria_articulos where activo=true and stock_bajo order by agotado desc,stock_actual,nombre limit 200
  ),
  valuacion as (
    select coalesce(sum(stock_actual*precio_costo),0) costo,coalesce(sum(stock_actual*precio_venta),0) venta,coalesce(sum(stock_actual),0)::bigint unidades from public.libreria_articulos where activo=true
  ),
  utilidad_total as (
    select coalesce(sum(utilidad),0) monto from lineas
  )
  select jsonb_build_object(
    'ventas_periodo',coalesce((select jsonb_agg(to_jsonb(r)) from ventas_resumen r),'[]'::jsonb),
    'mas_vendidos',coalesce((select jsonb_agg(to_jsonb(r)) from mas_vendidos r),'[]'::jsonb),
    'menor_rotacion',coalesce((select jsonb_agg(to_jsonb(r)) from menor_rotacion r),'[]'::jsonb),
    'stock_bajo',coalesce((select jsonb_agg(to_jsonb(r)) from existencia_baja r),'[]'::jsonb),
    'inventario',(select to_jsonb(r) from valuacion r),
    'utilidad_estimada',(select monto from utilidad_total)
  )
 );
end;
$$;
revoke all on function public.libreria_reportes(date,date,text) from public,anon;
grant execute on function public.libreria_reportes(date,date,text) to authenticated;
notify pgrst,'reload schema';
commit;
