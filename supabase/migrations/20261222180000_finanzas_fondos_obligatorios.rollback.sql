begin;

-- Conserva el significado de depósitos de inversión si se revierte el esquema.
update public.finanzas_ahorros_apartados
set descripcion = 'Fondo de inversión: ' || descripcion
where tipo_fondo = 'inversion'
  and descripcion not like 'Fondo de inversión: %';

alter table public.finanzas_ahorros_apartados
  drop constraint if exists finanzas_ahorros_apartados_tipo_fondo_check;

alter table public.finanzas_ahorros_apartados
  drop column if exists tipo_fondo;

commit;
