begin;

-- Corrige el trigger compartido: OLD.estado solo existe en finanzas_asientos,
-- y las partidas deben inspeccionar OLD/NEW.asiento_id segun la operacion.
-- No modifica registros ni cambia la regla de inmutabilidad.
create or replace function public.finanzas_proteger_asiento_contabilizado()
returns trigger language plpgsql set search_path=public as $$
declare v_asiento_ids bigint[];
begin
  if tg_table_name='finanzas_asientos' then
    if tg_op<>'INSERT' then
      if old.estado='contabilizado' then
        raise exception 'Los asientos contabilizados son inmutables; registre una reversión' using errcode='23514';
      end if;
    end if;
  elsif tg_table_name='finanzas_partidas' then
    if tg_op='INSERT' then
      v_asiento_ids := array[new.asiento_id];
    elsif tg_op='DELETE' then
      v_asiento_ids := array[old.asiento_id];
    else
      v_asiento_ids := array[old.asiento_id,new.asiento_id];
    end if;
    if exists (
      select 1 from finanzas_asientos
      where id=any(v_asiento_ids) and estado='contabilizado'
    ) then
      raise exception 'Las partidas contabilizadas son inmutables; registre una reversión' using errcode='23514';
    end if;
  else
    raise exception 'Tabla no permitida para proteger asientos' using errcode='42501';
  end if;

  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.finanzas_proteger_asiento_contabilizado() from public, anon, authenticated;
commit;
