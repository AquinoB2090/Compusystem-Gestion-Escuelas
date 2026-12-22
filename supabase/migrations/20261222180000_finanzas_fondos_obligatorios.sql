begin;

-- Mantiene los apartados existentes como ahorro y permite registrar el fondo de inversión.
alter table public.finanzas_ahorros_apartados
  add column tipo_fondo text not null default 'ahorro';

alter table public.finanzas_ahorros_apartados
  add constraint finanzas_ahorros_apartados_tipo_fondo_check
  check (tipo_fondo in ('ahorro', 'inversion'));

commit;
