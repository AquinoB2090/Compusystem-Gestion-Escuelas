begin;

alter table public.finanzas_gastos_fijos_registros
  add column consumo numeric(14,3),
  add column ubicacion text,
  add constraint finanzas_gastos_fijos_registros_consumo_check
    check (consumo is null or consumo > 0),
  add constraint finanzas_gastos_fijos_registros_ubicacion_check
    check (ubicacion is null or length(btrim(ubicacion)) between 1 and 250);

create function public.finanzas_registrar_recibo_gasto_fijo_detalle(
  p_categoria text,
  p_fecha date,
  p_periodo date,
  p_monto numeric,
  p_estado text,
  p_fecha_pago date,
  p_pagado_a text,
  p_consumo numeric,
  p_ubicacion text
)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_categoria text := lower(btrim(p_categoria));
  v_consumo numeric(14,3) := p_consumo;
  v_ubicacion text := nullif(btrim(p_ubicacion), '');
  v_registro_id bigint;
begin
  if v_categoria not in ('luz', 'agua', 'internet', 'comida') then
    raise exception 'Selecciona un tipo de recibo válido' using errcode = '22023';
  end if;
  if v_categoria in ('luz', 'agua') then
    if v_consumo is null or v_consumo <= 0 or v_ubicacion is null or length(v_ubicacion) > 250 then
      raise exception 'Luz y agua requieren consumo positivo y ubicación (máximo 250 caracteres)' using errcode = '22023';
    end if;
  elsif v_categoria = 'internet' then
    if v_consumo is not null or v_ubicacion is null or length(v_ubicacion) > 250 then
      raise exception 'Internet requiere ubicación y no lleva consumo' using errcode = '22023';
    end if;
  elsif v_consumo is not null or v_ubicacion is not null then
    raise exception 'Comida no admite consumo ni ubicación' using errcode = '22023';
  end if;

  v_registro_id := public.finanzas_registrar_recibo_gasto_fijo(
    p_categoria,
    p_fecha,
    p_periodo,
    p_monto,
    p_estado,
    p_fecha_pago,
    p_pagado_a
  );

  update public.finanzas_gastos_fijos_registros
    set consumo = v_consumo, ubicacion = v_ubicacion
    where id = v_registro_id;
  if not found then
    raise exception 'No se encontró el recibo para guardar sus detalles' using errcode = 'P0002';
  end if;

  return v_registro_id;
end;
$$;

revoke all on function public.finanzas_registrar_recibo_gasto_fijo_detalle(text,date,date,numeric,text,date,text,numeric,text) from public, anon;
grant execute on function public.finanzas_registrar_recibo_gasto_fijo_detalle(text,date,date,numeric,text,date,text,numeric,text) to authenticated;

commit;
