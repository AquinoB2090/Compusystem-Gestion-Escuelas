begin;

do $$
begin
  if exists (
    select 1 from public.finanzas_gastos_fijos_registros
    where pagado_a is not null
  ) or exists (
    select 1 from public.finanzas_costos
    where pagado_a is not null
  ) then
    raise exception 'No se puede revertir: existen registros asociados a una persona o proveedor.';
  end if;
end;
$$;

drop function if exists public.finanzas_registrar_gasto_fijo_variable_estado_con_beneficiario(bigint,date,date,numeric,text,date,text);

alter table public.finanzas_gastos_fijos_registros
  drop column pagado_a;

alter table public.finanzas_costos
  drop column pagado_a;

commit;
