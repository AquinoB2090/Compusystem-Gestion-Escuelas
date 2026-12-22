begin;

create or replace function public.finanzas_proteger_asiento_contabilizado()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Separate table branches so PostgreSQL never evaluates OLD.estado for partidas.
  if tg_table_name = 'finanzas_asientos' then
    if tg_op <> 'INSERT' then
      if old.estado = 'contabilizado' then
        raise exception 'Los asientos contabilizados son inmutables; registre una reversión'
          using errcode = '23514';
      end if;
    end if;
  elsif tg_table_name = 'finanzas_partidas' then
    if exists (
      select 1
      from public.finanzas_asientos
      where id = case when tg_op = 'DELETE' then old.asiento_id else new.asiento_id end
        and estado = 'contabilizado'
    ) then
      raise exception 'Las partidas contabilizadas son inmutables; registre una reversión'
        using errcode = '23514';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

commit;
