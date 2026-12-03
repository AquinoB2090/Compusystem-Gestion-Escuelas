begin;

do $$
declare v_articulos regclass:=to_regclass('public.libreria_articulos');
declare v_categorias regclass:=to_regclass('public.libreria_categorias');
begin
  if v_articulos is null or v_categorias is null then
    raise exception 'Aplica primero las migraciones iniciales de Librería.';
  end if;
  if not exists(
    select 1 from pg_constraint c
    where c.conrelid=v_articulos and c.confrelid=v_categorias and c.contype='f'
      and c.conkey=array[(select attnum from pg_attribute where attrelid=v_articulos and attname='categoria_id')]
  ) then
    alter table public.libreria_articulos
      add constraint libreria_articulos_categoria_id_fkey
      foreign key (categoria_id) references public.libreria_categorias(id)
      on delete restrict not valid;
  end if;
end $$;

notify pgrst,'reload schema';
commit;
