begin;

-- Revierte la funcion al estado anterior. No altera asientos ni partidas.
create or replace function public.finanzas_proteger_asiento_contabilizado()
returns trigger language plpgsql set search_path=public as $$
begin
  if tg_table_name='finanzas_asientos' and tg_op<>'INSERT' and old.estado='contabilizado' then
    raise exception 'Los asientos contabilizados son inmutables; registre una reversión' using errcode='23514';
  end if;
  if tg_table_name='finanzas_partidas' and exists (
    select 1 from finanzas_asientos
    where id=coalesce(new.asiento_id,old.asiento_id) and estado='contabilizado'
  ) then
    raise exception 'Las partidas contabilizadas son inmutables; registre una reversión' using errcode='23514';
  end if;
  return case when tg_op='DELETE' then old else new end;
end;
$$;

revoke all on function public.finanzas_proteger_asiento_contabilizado() from public, anon, authenticated;
commit;
