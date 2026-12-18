begin;

alter table public.instalaciones_equipos
  alter column fecha_instalacion set default current_date;

commit;
