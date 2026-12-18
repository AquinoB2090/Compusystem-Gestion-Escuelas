begin;

-- RF-28 a RF-31 no incluyen completar servicios en órdenes finalizadas.
drop function if exists public.instalaciones_completar_equipo_orden_historica(bigint,bigint,text,text,text,text,text,text);
alter table public.instalaciones_equipos drop column if exists periodo_mantenimiento_meses;

commit;
