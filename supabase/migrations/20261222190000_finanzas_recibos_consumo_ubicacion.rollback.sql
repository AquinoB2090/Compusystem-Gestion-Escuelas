begin;

do $$
begin
  if exists (
    select 1 from public.finanzas_gastos_fijos_registros
    where consumo is not null or ubicacion is not null
  ) then
    raise exception 'No se puede revertir: existen recibos con consumo o ubicación registrados.';
  end if;
end;
$$;

drop function if exists public.finanzas_registrar_recibo_gasto_fijo_detalle(text,date,date,numeric,text,date,text,numeric,text);

alter table public.finanzas_gastos_fijos_registros
  drop constraint if exists finanzas_gastos_fijos_registros_consumo_check,
  drop constraint if exists finanzas_gastos_fijos_registros_ubicacion_check,
  drop column consumo,
  drop column ubicacion;

commit;
