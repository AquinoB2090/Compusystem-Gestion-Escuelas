begin;

create or replace function public.libreria_factura_guardar_caja(p_item jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare item record; article_id bigint;
begin
 select * into item from jsonb_to_record(p_item) as x(codigo text,codigo_barras text,nombre text,tipo_presentacion text,unidades_por_caja integer,precio_venta_caja numeric);
 if coalesce(item.tipo_presentacion,'unidad')<>'caja' then return; end if;
 if item.unidades_por_caja is null or item.unidades_por_caja<2 or item.precio_venta_caja is null or item.precio_venta_caja<0 then
   raise exception 'Completa unidades y precio de venta por caja.' using errcode='22023';
 end if;
 article_id:=null;
 if nullif(btrim(item.codigo_barras),'') is not null then
   select articulo_id into article_id from public.libreria_presentaciones where codigo_barras=btrim(item.codigo_barras) limit 1;
 end if;
 if article_id is null and nullif(btrim(item.codigo),'') is not null then
   select id into article_id from public.libreria_articulos where lower(codigo)=lower(btrim(item.codigo)) limit 1;
 end if;
 if article_id is null then
   select id into article_id from public.libreria_articulos where lower(nombre)=lower(btrim(item.nombre)) order by id desc limit 1;
 end if;
 if article_id is null then raise exception 'No se encontró el artículo para crear su presentación de caja.' using errcode='P0002'; end if;
 insert into public.libreria_presentaciones(articulo_id,nombre,factor,precio_venta,activa,es_base)
 values(article_id,'Caja',item.unidades_por_caja,round(item.precio_venta_caja,2),true,false)
 on conflict(articulo_id,nombre) do update set factor=excluded.factor,precio_venta=excluded.precio_venta,activa=true;
end $$;
revoke all on function public.libreria_factura_guardar_caja(jsonb) from public,anon,authenticated;

create or replace function public.libreria_confirmar_factura_con_presentaciones(p_id bigint,p_articulos jsonb)
returns integer language plpgsql security definer set search_path=public as $$
declare item jsonb; registrados integer;
begin
 registrados:=public.libreria_confirmar_factura_pendiente(p_id,p_articulos);
 for item in select value from jsonb_array_elements(p_articulos) loop
   perform public.libreria_factura_guardar_caja(item);
 end loop;
 return registrados;
end $$;
revoke all on function public.libreria_confirmar_factura_con_presentaciones(bigint,jsonb) from public,anon;
grant execute on function public.libreria_confirmar_factura_con_presentaciones(bigint,jsonb) to authenticated;

create or replace function public.libreria_confirmar_articulo_factura_con_presentacion(p_id bigint,p_indice integer,p_articulos jsonb)
returns integer language plpgsql security definer set search_path=public as $$
declare restantes integer;
begin
 restantes:=public.libreria_confirmar_articulo_factura(p_id,p_indice,p_articulos);
 perform public.libreria_factura_guardar_caja(p_articulos->p_indice);
 return restantes;
end $$;
revoke all on function public.libreria_confirmar_articulo_factura_con_presentacion(bigint,integer,jsonb) from public,anon;
grant execute on function public.libreria_confirmar_articulo_factura_con_presentacion(bigint,integer,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
