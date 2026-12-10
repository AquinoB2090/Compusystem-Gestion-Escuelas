begin;

alter table public.instalaciones_salidas
  add column if not exists nombre_cliente text not null default '';

alter table public.instalaciones_salidas
  drop constraint if exists instalaciones_salidas_estado_valido;
alter table public.instalaciones_salidas
  add constraint instalaciones_salidas_estado_valido check (
    (estado = 'activa' and fecha_fin is null)
    or
    (estado in ('pendiente_cobro','finalizada') and fecha_fin is not null
      and trabajo_realizado is not null and length(trim(trabajo_realizado)) > 0
      and cobrado is not null and invertido is not null)
  );
alter table public.instalaciones_salidas drop constraint if exists instalaciones_salidas_estado_check;
alter table public.instalaciones_salidas add constraint instalaciones_salidas_estado_check check (estado in ('activa','pendiente_cobro','finalizada'));
notify pgrst, 'reload schema';
commit;
