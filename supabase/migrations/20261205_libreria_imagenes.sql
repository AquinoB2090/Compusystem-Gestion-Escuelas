begin;

alter table public.libreria_articulos add column if not exists imagen_path text;
alter table public.libreria_articulos add column if not exists imagen_thumb_path text;
update public.libreria_articulos
set imagen_path=regexp_replace(imagen_url,'^.*/storage/v1/object/public/libreria-articulos/','')
where imagen_path is null and imagen_url like '%/storage/v1/object/public/libreria-articulos/%';
update public.libreria_articulos set imagen_url=null where imagen_path is not null and imagen_url is not null;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('libreria-articulos','libreria-articulos',true,5242880,array['image/webp'])
on conflict(id) do update set public=true,file_size_limit=5242880,allowed_mime_types=array['image/webp'];
drop policy if exists libreria_imagenes_agregar on storage.objects;
drop policy if exists libreria_imagenes_actualizar on storage.objects;
drop policy if exists libreria_imagenes_eliminar on storage.objects;
drop policy if exists libreria_imagenes_ver on storage.objects;
create policy libreria_imagenes_ver on storage.objects for select to public using(bucket_id='libreria-articulos');

notify pgrst,'reload schema';
commit;
