begin;

-- The chain trigger only changes the predecessor's successor pointer. Mark that
-- narrow operation as an audited exception so the finalized-order guard permits it.
create or replace function public.instalaciones_actualizar_cadena_orden()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  permiso_previo text;
begin
  permiso_previo := current_setting('app.instalaciones_auditoria_especial', true);
  perform set_config('app.instalaciones_auditoria_especial', 'on', true);

  if tg_op = 'UPDATE' and old.orden_anterior_id is not null and old.orden_anterior_id is distinct from new.orden_anterior_id then
    update public.instalaciones_salidas
    set orden_siguiente_id = null
    where id = old.orden_anterior_id and orden_siguiente_id = old.id;
  end if;
  if tg_op <> 'DELETE' and new.orden_anterior_id is not null then
    update public.instalaciones_salidas
    set orden_siguiente_id = new.id
    where id = new.orden_anterior_id;
  end if;

  perform set_config('app.instalaciones_auditoria_especial', coalesce(permiso_previo, ''), true);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

commit;
