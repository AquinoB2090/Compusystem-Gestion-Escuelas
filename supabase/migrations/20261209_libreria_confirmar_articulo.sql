begin;

create or replace function public.libreria_confirmar_articulo_factura(p_id bigint,p_indice integer,p_articulos jsonb)
returns integer language plpgsql security definer set search_path=public as $$
  declare doc public.libreria_facturas_pendientes%rowtype; item record; article_id bigint; restantes integer;
begin
  if not exists(select 1 from public.perfiles where id=auth.uid() and activo=true and rol in ('admin','ventas')) then raise exception 'No tienes acceso a Librería.' using errcode='42501'; end if;
  if jsonb_typeof(p_articulos)<>'array' or jsonb_array_length(p_articulos)=0 then raise exception 'La factura no tiene artículos para registrar.' using errcode='22023'; end if;
  select * into doc from public.libreria_facturas_pendientes where id=p_id and estado='pendiente' for update;
  if not found then raise exception 'La factura ya fue procesada o no existe.' using errcode='P0002'; end if;
  if p_indice is null or p_indice<0 or p_indice>=jsonb_array_length(p_articulos) then raise exception 'El producto seleccionado no existe.' using errcode='22023'; end if;
  select * into item from jsonb_to_record(p_articulos->p_indice) as x(codigo text,nombre text,codigo_barras text,precio_costo numeric,precio_venta numeric,stock_actual integer,imagen_path text,imagen_thumb_path text);
  if nullif(btrim(item.nombre),'') is null or item.precio_costo is null or item.precio_costo<0 or item.precio_venta is null or item.precio_venta<=0 or item.stock_actual is null or item.stock_actual<0 or item.imagen_path is null or item.imagen_thumb_path is null or item.imagen_path !~ '^libreria/articulos/[0-9a-fA-F-]+/principal[.]webp$' or item.imagen_thumb_path !~ '^libreria/articulos/[0-9a-fA-F-]+/miniatura[.]webp$' or replace(item.imagen_path,'/principal.webp','/miniatura.webp')<>item.imagen_thumb_path then raise exception 'Completa nombre, precios, stock e imagen del artículo.' using errcode='22023'; end if;
  article_id:=null;
  if nullif(btrim(item.codigo_barras),'') is not null then
    select id into article_id from public.libreria_articulos where codigo_barras=btrim(item.codigo_barras) for update;
  end if;
  if article_id is null and nullif(btrim(item.codigo),'') is not null then
    select id into article_id from public.libreria_articulos where lower(codigo)=lower(btrim(item.codigo)) for update;
  end if;
  if article_id is null then
    insert into public.libreria_articulos(codigo,codigo_barras,nombre,precio_costo,precio_venta,stock_actual,imagen_path,imagen_thumb_path,creado_por,activo)
      values(nullif(btrim(item.codigo),''),nullif(btrim(item.codigo_barras),''),btrim(item.nombre),item.precio_costo,item.precio_venta,0,nullif(item.imagen_path,''),nullif(item.imagen_thumb_path,''),auth.uid(),true)
      returning id into article_id;
  else
    update public.libreria_articulos set nombre=btrim(item.nombre),precio_costo=item.precio_costo,precio_venta=item.precio_venta,imagen_path=nullif(item.imagen_path,''),imagen_thumb_path=nullif(item.imagen_thumb_path,''),activo=true,actualizado_en=now() where id=article_id;
  end if;
  if item.stock_actual>0 then perform public.libreria_aplicar_movimiento_stock(article_id,'entrada',item.stock_actual,'Entrada desde factura '||doc.nombre_archivo,null,auth.uid()); end if;
  restantes:=jsonb_array_length(p_articulos)-1;
  update public.libreria_facturas_pendientes
    set articulos=p_articulos-p_indice,
        estado=case when restantes=0 then 'procesada' else 'pendiente' end,
        procesado_en=case when restantes=0 then now() else null end
    where id=doc.id;
  return restantes;
end;
$$;
revoke all on function public.libreria_confirmar_articulo_factura(bigint,integer,jsonb) from public,anon;
grant execute on function public.libreria_confirmar_articulo_factura(bigint,integer,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
