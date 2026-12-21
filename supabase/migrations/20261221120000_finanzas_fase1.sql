begin;

-- Fase 1 de Finanzas. Objetos nuevos únicamente; no toca tablas operativas.
create table public.finanzas_cuentas (
  id bigint generated always as identity primary key,
  codigo text not null unique,
  nombre text not null,
  tipo text not null check (tipo in ('activo','pasivo','capital','ingreso','costo','gasto')),
  cuenta_padre_id bigint references public.finanzas_cuentas(id) on delete restrict,
  permite_movimientos boolean not null default true,
  activa boolean not null default true,
  creado_en timestamptz not null default now(),
  check (cuenta_padre_id is null or cuenta_padre_id <> id)
);

-- Catálogo inicial orientativo, pendiente de validación por contador colegiado.
insert into public.finanzas_cuentas(codigo,nombre,tipo,permite_movimientos) values
 ('1','Activo','activo',false),('2','Pasivo','pasivo',false),('3','Capital','capital',false),
 ('4','Ingresos','ingreso',false),('5','Costos','costo',false),('6','Gastos','gasto',false)
on conflict (codigo) do nothing;
insert into public.finanzas_cuentas(codigo,nombre,tipo,cuenta_padre_id) values
 ('1.01','Caja y bancos','activo',(select id from public.finanzas_cuentas where codigo='1')),
 ('1.02','Cuentas por cobrar','activo',(select id from public.finanzas_cuentas where codigo='1')),
 ('1.03','Inventarios','activo',(select id from public.finanzas_cuentas where codigo='1')),
 ('2.01','Cuentas por pagar','pasivo',(select id from public.finanzas_cuentas where codigo='2')),
 ('3.01','Capital aportado','capital',(select id from public.finanzas_cuentas where codigo='3')),
 ('4.01','Ingresos operativos','ingreso',(select id from public.finanzas_cuentas where codigo='4')),
 ('4.02','Otros ingresos','ingreso',(select id from public.finanzas_cuentas where codigo='4')),
 ('5.01','Costo de ventas','costo',(select id from public.finanzas_cuentas where codigo='5')),
 ('6.01','Gastos de operación','gasto',(select id from public.finanzas_cuentas where codigo='6')),
 ('3.02','Reserva para ahorro','capital',(select id from public.finanzas_cuentas where codigo='3'))
on conflict (codigo) do nothing;

create table public.finanzas_periodos (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('mensual','anual')),
  fecha_inicio date not null,
  fecha_fin date not null,
  estado text not null default 'abierto' check (estado in ('abierto','cerrado')),
  abierto_por uuid references public.perfiles(id) on delete restrict,
  abierto_en timestamptz not null default now(),
  cerrado_por uuid references public.perfiles(id) on delete restrict,
  cerrado_en timestamptz,
  unique (tipo, fecha_inicio),
  check (fecha_fin >= fecha_inicio),
  check ((estado = 'abierto' and cerrado_en is null and cerrado_por is null)
      or (estado = 'cerrado' and cerrado_en is not null and cerrado_por is not null))
);

create table public.finanzas_asientos (
  id bigint generated always as identity primary key,
  fecha date not null,
  descripcion text not null check (length(btrim(descripcion)) between 1 and 500),
  estado text not null default 'borrador' check (estado in ('borrador','contabilizado')),
  origen_modulo text not null check (origen_modulo in ('escuelas','libreria','instalacion','manual')),
  origen_id text not null,
  reversa_de_id bigint unique references public.finanzas_asientos(id) on delete restrict,
  moneda char(3) not null default 'GTQ' check (moneda = 'GTQ'),
  creado_por uuid references public.perfiles(id) on delete restrict,
  contabilizado_por uuid references public.perfiles(id) on delete restrict,
  creado_en timestamptz not null default now(),
  contabilizado_en timestamptz,
  unique (origen_modulo, origen_id),
  check ((estado = 'borrador' and contabilizado_en is null and contabilizado_por is null)
      or (estado = 'contabilizado' and contabilizado_en is not null and contabilizado_por is not null))
);

create table public.finanzas_partidas (
  id bigint generated always as identity primary key,
  asiento_id bigint not null references public.finanzas_asientos(id) on delete restrict,
  cuenta_id bigint not null references public.finanzas_cuentas(id) on delete restrict,
  descripcion text not null default '',
  debe numeric(14,2) not null default 0 check (debe >= 0),
  haber numeric(14,2) not null default 0 check (haber >= 0),
  check ((debe > 0 and haber = 0) or (haber > 0 and debe = 0))
);
create index finanzas_partidas_cuenta_idx on public.finanzas_partidas(cuenta_id, asiento_id);
create index finanzas_asientos_fecha_idx on public.finanzas_asientos(fecha, estado);

create table public.finanzas_ingresos_manuales (
  id bigint generated always as identity primary key,
  fecha date not null,
  descripcion text not null check (length(btrim(descripcion)) between 1 and 500),
  monto numeric(14,2) not null check (monto > 0),
  cuenta_id bigint not null references public.finanzas_cuentas(id) on delete restrict,
  asiento_id bigint unique references public.finanzas_asientos(id) on delete restrict,
  creado_por uuid references public.perfiles(id) on delete restrict,
  creado_en timestamptz not null default now()
);

create table public.finanzas_costos (
  id bigint generated always as identity primary key,
  fecha date not null,
  descripcion text not null check (length(btrim(descripcion)) between 1 and 500),
  monto numeric(14,2) not null check (monto > 0),
  cuenta_id bigint not null references public.finanzas_cuentas(id) on delete restrict,
  origen_modulo text not null default 'manual' check (origen_modulo in ('escuelas','libreria','instalacion','manual')),
  origen_id text not null,
  asiento_id bigint unique references public.finanzas_asientos(id) on delete restrict,
  creado_por uuid references public.perfiles(id) on delete restrict,
  creado_en timestamptz not null default now(),
  unique (origen_modulo, origen_id)
);

create table public.finanzas_gastos_fijos (
  id bigint generated always as identity primary key,
  descripcion text not null check (length(btrim(descripcion)) between 1 and 300),
  periodicidad text not null check (periodicidad in ('semanal','quincenal','mensual','anual')),
  monto numeric(14,2) not null check (monto > 0),
  dia_pago smallint not null check (dia_pago between 1 and 31),
  cuenta_id bigint not null references public.finanzas_cuentas(id) on delete restrict,
  activo boolean not null default true,
  creado_por uuid references public.perfiles(id) on delete restrict,
  creado_en timestamptz not null default now()
);

create table public.finanzas_gastos_esperados (
  id bigint generated always as identity primary key,
  fecha_estimada date not null,
  descripcion text not null check (length(btrim(descripcion)) between 1 and 500),
  monto numeric(14,2) not null check (monto > 0),
  estado text not null default 'pendiente' check (estado in ('pendiente','pagado','cancelado')),
  cuenta_id bigint not null references public.finanzas_cuentas(id) on delete restrict,
  asiento_id bigint unique references public.finanzas_asientos(id) on delete restrict,
  creado_por uuid references public.perfiles(id) on delete restrict,
  creado_en timestamptz not null default now()
);

create table public.finanzas_configuracion (
  id boolean primary key default true check (id),
  porcentaje_ahorro numeric(5,2) not null default 20 check (porcentaje_ahorro between 0 and 100),
  marco_contable text not null default 'NIIF para las PYMES',
  moneda char(3) not null default 'GTQ' check (moneda = 'GTQ'),
  actualizado_por uuid references public.perfiles(id) on delete restrict,
  actualizado_en timestamptz not null default now()
);
insert into public.finanzas_configuracion(id) values (true);

create table public.finanzas_ahorros_apartados (
  id bigint generated always as identity primary key,
  fecha date not null,
  monto numeric(14,2) not null check (monto > 0),
  descripcion text not null check (length(btrim(descripcion)) between 1 and 300),
  asiento_id bigint unique references public.finanzas_asientos(id) on delete restrict,
  creado_por uuid references public.perfiles(id) on delete restrict,
  creado_en timestamptz not null default now()
);

-- Acceso de lectura autenticada para administradores; escrituras sensibles solo por RPC.
do $$ declare t text; begin
  foreach t in array array['finanzas_cuentas','finanzas_periodos','finanzas_asientos','finanzas_partidas',
    'finanzas_ingresos_manuales','finanzas_costos','finanzas_gastos_fijos','finanzas_gastos_esperados',
    'finanzas_configuracion','finanzas_ahorros_apartados'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (exists (select 1 from public.perfiles p where p.id = auth.uid() and p.activo = true and p.rol = ''admin''))', t || '_admin_read', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

create function public.finanzas_publicar_asiento(p_asiento_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_fecha date; v_estado text; v_debe numeric(16,2); v_haber numeric(16,2); v_count integer;
begin
  if not exists (select 1 from perfiles where id=auth.uid() and activo=true and rol='admin') then
    raise exception 'Solo administración puede contabilizar asientos' using errcode='42501';
  end if;
  select fecha, estado into v_fecha, v_estado from finanzas_asientos where id=p_asiento_id for update;
  if not found or v_estado <> 'borrador' then raise exception 'Asiento inexistente o ya contabilizado' using errcode='23514'; end if;
  if not exists (select 1 from finanzas_periodos where estado='abierto' and fecha_inicio<=v_fecha and fecha_fin>=v_fecha) then
    raise exception 'La fecha debe pertenecer a un periodo abierto' using errcode='23514';
  end if;
  select count(*), coalesce(sum(debe),0), coalesce(sum(haber),0) into v_count,v_debe,v_haber from finanzas_partidas where asiento_id=p_asiento_id;
  if v_count < 2 or v_debe <= 0 or v_debe <> v_haber then raise exception 'El asiento debe tener al menos dos partidas y debe igual a haber' using errcode='23514'; end if;
  if exists (select 1 from finanzas_partidas x join finanzas_cuentas c on c.id=x.cuenta_id where x.asiento_id=p_asiento_id and (not c.activa or not c.permite_movimientos)) then
    raise exception 'Todas las cuentas deben estar activas y aceptar movimientos' using errcode='23514';
  end if;
  update finanzas_asientos set estado='contabilizado', contabilizado_por=auth.uid(), contabilizado_en=now() where id=p_asiento_id;
end;
$$;
revoke all on function public.finanzas_publicar_asiento(bigint) from public, anon;
grant execute on function public.finanzas_publicar_asiento(bigint) to authenticated;

create function public.finanzas_registrar_asiento(p_fecha date,p_descripcion text,p_origen_modulo text,p_origen_id text,p_partidas jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_line record;
begin
  if not exists (select 1 from perfiles where id=auth.uid() and activo=true and rol='admin') then
    raise exception 'Solo administración puede registrar asientos' using errcode='42501';
  end if;
  if jsonb_typeof(p_partidas)<>'array' or jsonb_array_length(p_partidas)<2 or jsonb_array_length(p_partidas)>200 then
    raise exception 'El asiento requiere entre 2 y 200 partidas' using errcode='22023';
  end if;
  insert into finanzas_asientos(fecha,descripcion,origen_modulo,origen_id,creado_por)
  values(p_fecha,btrim(p_descripcion),p_origen_modulo,btrim(p_origen_id),auth.uid()) returning id into v_id;
  for v_line in select * from jsonb_to_recordset(p_partidas) as x(cuenta_id bigint,descripcion text,debe numeric,haber numeric) loop
    insert into finanzas_partidas(asiento_id,cuenta_id,descripcion,debe,haber)
    values(v_id,v_line.cuenta_id,coalesce(v_line.descripcion,''),v_line.debe,v_line.haber);
  end loop;
  perform finanzas_publicar_asiento(v_id);
  return v_id;
end;
$$;
revoke all on function public.finanzas_registrar_asiento(date,text,text,text,jsonb) from public, anon;
grant execute on function public.finanzas_registrar_asiento(date,text,text,text,jsonb) to authenticated;

create function public.finanzas_abrir_periodo(p_tipo text,p_fecha_inicio date,p_fecha_fin date)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not exists (select 1 from perfiles where id=auth.uid() and activo=true and rol='admin') then raise exception 'Solo administración puede abrir periodos' using errcode='42501'; end if;
  if p_tipo not in ('mensual','anual') or p_fecha_fin<p_fecha_inicio then raise exception 'Tipo o rango de periodo inválido' using errcode='22023'; end if;
  if (p_tipo='mensual' and (p_fecha_inicio<>date_trunc('month',p_fecha_inicio)::date or p_fecha_fin<>(date_trunc('month',p_fecha_inicio)+interval '1 month - 1 day')::date))
     or (p_tipo='anual' and (p_fecha_inicio<>make_date(extract(year from p_fecha_inicio)::integer,1,1) or p_fecha_fin<>make_date(extract(year from p_fecha_inicio)::integer,12,31))) then
    raise exception 'El periodo debe cubrir exactamente un mes o año calendario' using errcode='22023';
  end if;
  insert into finanzas_periodos(tipo,fecha_inicio,fecha_fin,abierto_por) values(p_tipo,p_fecha_inicio,p_fecha_fin,auth.uid()) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.finanzas_abrir_periodo(text,date,date) from public, anon;
grant execute on function public.finanzas_abrir_periodo(text,date,date) to authenticated;

create function public.finanzas_cerrar_periodo(p_periodo_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where id=auth.uid() and activo=true and rol='admin') then raise exception 'Solo administración puede cerrar periodos' using errcode='42501'; end if;
  update finanzas_periodos set estado='cerrado',cerrado_por=auth.uid(),cerrado_en=now() where id=p_periodo_id and estado='abierto';
  if not found then raise exception 'El periodo no existe o ya está cerrado' using errcode='23514'; end if;
end;
$$;
revoke all on function public.finanzas_cerrar_periodo(bigint) from public, anon;
grant execute on function public.finanzas_cerrar_periodo(bigint) to authenticated;

create function public.finanzas_revertir_asiento(p_asiento_id bigint,p_fecha date,p_motivo text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_asiento finanzas_asientos%rowtype; v_nuevo bigint;
begin
  if not exists (select 1 from perfiles where id=auth.uid() and activo=true and rol='admin') then
    raise exception 'Solo administración puede revertir asientos' using errcode='42501';
  end if;
  if nullif(btrim(p_motivo),'') is null then raise exception 'La reversión requiere motivo' using errcode='22023'; end if;
  select * into v_asiento from finanzas_asientos where id=p_asiento_id for update;
  if not found or v_asiento.estado <> 'contabilizado' then raise exception 'Solo se puede revertir un asiento contabilizado' using errcode='23514'; end if;
  if not exists (select 1 from finanzas_periodos where estado='abierto' and fecha_inicio<=p_fecha and fecha_fin>=p_fecha) then raise exception 'La reversión debe quedar en un periodo abierto' using errcode='23514'; end if;
  insert into finanzas_asientos(fecha,descripcion,estado,origen_modulo,origen_id,reversa_de_id,moneda,creado_por)
  values(p_fecha,'Reversión de asiento '||p_asiento_id||': '||btrim(p_motivo),'borrador','manual','reversa:'||p_asiento_id, p_asiento_id,v_asiento.moneda,auth.uid()) returning id into v_nuevo;
  insert into finanzas_partidas(asiento_id,cuenta_id,descripcion,debe,haber)
  select v_nuevo,cuenta_id,'Reversión: '||descripcion,haber,debe from finanzas_partidas where asiento_id=p_asiento_id;
  perform finanzas_publicar_asiento(v_nuevo);
  return v_nuevo;
end;
$$;
revoke all on function public.finanzas_revertir_asiento(bigint,date,text) from public, anon;
grant execute on function public.finanzas_revertir_asiento(bigint,date,text) to authenticated;

create function public.finanzas_proteger_asiento_contabilizado()
returns trigger language plpgsql set search_path=public as $$
begin
  if tg_table_name='finanzas_asientos' and tg_op<>'INSERT' and old.estado='contabilizado' then raise exception 'Los asientos contabilizados son inmutables; registre una reversión' using errcode='23514'; end if;
  if tg_table_name='finanzas_partidas' and exists(select 1 from finanzas_asientos where id=coalesce(new.asiento_id,old.asiento_id) and estado='contabilizado') then raise exception 'Las partidas contabilizadas son inmutables; registre una reversión' using errcode='23514'; end if;
  return case when tg_op='DELETE' then old else new end;
end;
$$;
create trigger finanzas_asientos_inmutables before update or delete on public.finanzas_asientos for each row execute function public.finanzas_proteger_asiento_contabilizado();
create trigger finanzas_partidas_inmutables before insert or update or delete on public.finanzas_partidas for each row execute function public.finanzas_proteger_asiento_contabilizado();
revoke all on function public.finanzas_proteger_asiento_contabilizado() from public, anon, authenticated;

create view public.finanzas_libro_mayor as
select a.id as asiento_id,a.fecha,a.descripcion,a.origen_modulo,a.origen_id,p.id as partida_id,
       c.id as cuenta_id,c.codigo as cuenta_codigo,c.nombre as cuenta_nombre,c.tipo,p.debe,p.haber
from public.finanzas_asientos a join public.finanzas_partidas p on p.asiento_id=a.id
join public.finanzas_cuentas c on c.id=p.cuenta_id where a.estado='contabilizado';
create view public.finanzas_balance_saldos as
select c.id as cuenta_id,c.codigo,c.nombre,c.tipo,coalesce(sum(p.debe),0)::numeric(16,2) as total_debe,
       coalesce(sum(p.haber),0)::numeric(16,2) as total_haber,
       (coalesce(sum(p.debe),0)-coalesce(sum(p.haber),0))::numeric(16,2) as saldo
from public.finanzas_cuentas c left join public.finanzas_partidas p on p.cuenta_id=c.id
left join public.finanzas_asientos a on a.id=p.asiento_id and a.estado='contabilizado'
where p.id is null or a.id is not null group by c.id,c.codigo,c.nombre,c.tipo;
alter view public.finanzas_libro_mayor set (security_invoker=true);
alter view public.finanzas_balance_saldos set (security_invoker=true);
grant select on public.finanzas_libro_mayor, public.finanzas_balance_saldos to authenticated;

commit;
