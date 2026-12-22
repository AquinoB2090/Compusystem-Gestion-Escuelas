begin;

alter table public.finanzas_gastos_fijos_registros
  add column pagado_a text
    check (pagado_a is null or length(btrim(pagado_a)) between 1 and 150);

alter table public.finanzas_costos
  add column pagado_a text
    check (pagado_a is null or length(btrim(pagado_a)) between 1 and 150);

create function public.finanzas_registrar_gasto_fijo_variable_estado_con_beneficiario(
  p_gasto_fijo_id bigint,
  p_fecha date,
  p_periodo date,
  p_monto numeric,
  p_estado text,
  p_fecha_pago date,
  p_pagado_a text
)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_registro_id bigint;
  v_pagado_a text := nullif(btrim(p_pagado_a), '');
begin
  if v_pagado_a is not null and length(v_pagado_a) > 150 then
    raise exception 'El nombre de la persona o proveedor no puede superar 150 caracteres' using errcode = '22023';
  end if;

  v_registro_id := finanzas_registrar_gasto_fijo_variable_estado(
    p_gasto_fijo_id,
    p_fecha,
    p_periodo,
    p_monto,
    p_estado,
    p_fecha_pago
  );

  update finanzas_gastos_fijos_registros
    set pagado_a = v_pagado_a
    where id = v_registro_id;

  return v_registro_id;
end;
$$;
revoke all on function public.finanzas_registrar_gasto_fijo_variable_estado_con_beneficiario(bigint,date,date,numeric,text,date,text) from public, anon;
grant execute on function public.finanzas_registrar_gasto_fijo_variable_estado_con_beneficiario(bigint,date,date,numeric,text,date,text) to authenticated;

commit;
