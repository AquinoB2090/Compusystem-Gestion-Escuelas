begin;

alter table public.precios
  add column if not exists precio_venta numeric(12,2) check (precio_venta is null or precio_venta >= 0);

create or replace view public.precios_vigentes
  with (security_invoker = false, security_barrier = true) as
select distinct on (p.producto_id, p.proveedor_id, p.tipo) p.*
from public.precios p
where p.estado = 'aprobado'
  and p.vigente_desde <= public.mp_hoy()
  and (p.vigente_hasta is null or p.vigente_hasta >= public.mp_hoy())
order by p.producto_id, p.proveedor_id, p.tipo, p.vigente_desde desc, p.id desc;

create or replace view public.panel_precios
  with (security_invoker = false, security_barrier = true) as
select v.id as precio_id,
       c.nombre as categoria,
       p.id as producto_id,
       p.marca, p.modelo, p.nombre, p.especificaciones,
       pv.nombre as proveedor,
       v.tipo,
       case when v.precio_venta is not null then v.precio_venta
            when cfg.margen_porcentaje is null then null::numeric(12,2)
            else round(v.precio * (1 + cfg.margen_porcentaje / 100), 2)::numeric(12,2) end as precio,
       v.moneda, v.incluye_iva,
       v.vigente_desde, v.vigente_hasta,
       (v.vigente_hasta - public.mp_hoy()) as dias_restantes,
       v.condiciones,
       case when public.mp_es_admin() then v.documento_id else null end as documento_id,
       v.precio = min(v.precio) over (partition by v.producto_id, v.moneda) as es_mejor_precio,
       case when public.mp_es_admin() then v.precio else null end as costo_compra,
       (v.precio_venta is not null or cfg.margen_porcentaje is not null) as precio_configurado,
       p.descripcion
from public.precios_vigentes v
cross join public.configuracion_instalaciones cfg
join public.productos p on p.id = v.producto_id
join public.categorias c on c.id = p.categoria_id
left join public.proveedores pv on pv.id = v.proveedor_id
where p.activo and public.mp_es_staff();

create or replace view public.historial_precios
  with (security_invoker = false, security_barrier = true) as
select pr.id as precio_id,
       p.id as producto_id,
       c.nombre as categoria,
       p.marca, p.modelo, p.nombre,
       pv.nombre as proveedor,
       pr.tipo,
       case when pr.precio_venta is not null then pr.precio_venta
            when cfg.margen_porcentaje is null then null
            else round(pr.precio * (1 + cfg.margen_porcentaje / 100), 2) end as precio,
       pr.moneda, pr.incluye_iva,
       pr.vigente_desde, pr.vigente_hasta,
       (pr.vigente_hasta - public.mp_hoy()) as dias_restantes,
       pr.condiciones,
       case when public.mp_es_admin() then pr.documento_id else null end as documento_id,
       case when public.mp_es_admin() then pr.precio else null end as costo_compra,
       (pr.precio_venta is not null or cfg.margen_porcentaje is not null) as precio_configurado
from public.precios pr
cross join public.configuracion_instalaciones cfg
join public.productos p on p.id = pr.producto_id
join public.categorias c on c.id = p.categoria_id
left join public.proveedores pv on pv.id = pr.proveedor_id
where pr.estado = 'aprobado' and p.activo and public.mp_es_staff();

notify pgrst, 'reload schema';
commit;
