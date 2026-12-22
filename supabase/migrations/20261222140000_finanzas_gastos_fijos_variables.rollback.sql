begin;

do $$
begin
  if exists (select 1 from public.finanzas_gastos_fijos_registros) then
    raise exception 'No se puede revertir: existen registros de gastos fijos contabilizados.';
  end if;
  if exists (select 1 from public.finanzas_gastos_fijos where periodicidad = 'diaria') then
    raise exception 'No se puede revertir: existen gastos fijos diarios configurados.';
  end if;
end;
$$;

drop function if exists public.finanzas_registrar_gasto_fijo_variable(bigint,date,date,numeric);
drop policy if exists finanzas_gastos_fijos_registros_admin_read on public.finanzas_gastos_fijos_registros;
drop table if exists public.finanzas_gastos_fijos_registros;

alter table public.finanzas_gastos_fijos
  drop constraint if exists finanzas_gastos_fijos_periodicidad_check;
alter table public.finanzas_gastos_fijos
  add constraint finanzas_gastos_fijos_periodicidad_check
  check (periodicidad in ('semanal','quincenal','mensual','anual'));

commit;
