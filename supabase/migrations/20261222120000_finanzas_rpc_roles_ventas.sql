begin;

-- M2: permite contabilizacion automatica de origenes operativos desde funciones de servidor.
-- Los usuarios authenticated siguen siendo admin-only para las RPC generales. Los endpoints
-- validan el perfil y el acceso RLS al origen antes de llamar las RPC de evento con service_role.
-- No cambia tablas operativas ni datos.
-- Requiere aplicar esta migraci?n para que usuarios con rol ventas no queden con asientos pendientes.

create or replace function public.finanzas_publicar_asiento(p_asiento_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_fecha date; v_estado text; v_debe numeric(16,2); v_haber numeric(16,2); v_count integer; v_origen_modulo text; v_reversa_de_id bigint; v_rol text; v_auth_role text;
begin
  v_auth_role := coalesce(auth.role(), '');
  select rol into v_rol from perfiles where id=auth.uid() and activo=true;
  select fecha, estado, origen_modulo, reversa_de_id into v_fecha, v_estado, v_origen_modulo, v_reversa_de_id from finanzas_asientos where id=p_asiento_id for update;
  if not found or v_estado <> 'borrador' then raise exception 'Asiento inexistente o ya contabilizado' using errcode='23514'; end if;
  if v_auth_role = 'service_role' then
    if v_origen_modulo not in ('escuelas','libreria','instalacion') and not (
      v_origen_modulo='manual' and v_reversa_de_id is not null and exists (
        select 1 from finanzas_asientos original where original.id=v_reversa_de_id and original.origen_modulo in ('escuelas','libreria','instalacion')
      )
    ) then
      raise exception 'Solo administraci?n puede contabilizar asientos manuales' using errcode='42501';
    end if;
  else
    if v_rol <> 'admin' then raise exception 'Solo administraci?n puede contabilizar asientos' using errcode='42501'; end if;
  end if;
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

create or replace function public.finanzas_registrar_asiento(p_fecha date,p_descripcion text,p_origen_modulo text,p_origen_id text,p_partidas jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_line record; v_rol text; v_auth_role text;
begin
  v_auth_role := coalesce(auth.role(), '');
  select rol into v_rol from perfiles where id=auth.uid() and activo=true;
  if v_auth_role = 'service_role' then
    if p_origen_modulo not in ('escuelas','libreria','instalacion') then
      raise exception 'Solo administraci?n puede registrar asientos manuales' using errcode='42501';
    end if;
  else
    if v_rol <> 'admin' then raise exception 'Solo administraci?n puede registrar asientos' using errcode='42501'; end if;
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

create or replace function public.finanzas_revertir_asiento(p_asiento_id bigint,p_fecha date,p_motivo text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_asiento finanzas_asientos%rowtype; v_nuevo bigint; v_rol text; v_auth_role text;
begin
  v_auth_role := coalesce(auth.role(), '');
  select rol into v_rol from perfiles where id=auth.uid() and activo=true;
  if nullif(btrim(p_motivo),'') is null then raise exception 'La reversi?n requiere motivo' using errcode='22023'; end if;
  select * into v_asiento from finanzas_asientos where id=p_asiento_id for update;
  if not found or v_asiento.estado <> 'contabilizado' then raise exception 'Solo se puede revertir un asiento contabilizado' using errcode='23514'; end if;
  if v_auth_role = 'service_role' then
    if v_asiento.origen_modulo not in ('escuelas','libreria','instalacion') then
      raise exception 'Solo administraci?n puede revertir asientos manuales' using errcode='42501';
    end if;
  else
    if v_rol <> 'admin' then raise exception 'Solo administraci?n puede revertir asientos' using errcode='42501'; end if;
  end if;
  if not exists (select 1 from finanzas_periodos where estado='abierto' and fecha_inicio<=p_fecha and fecha_fin>=p_fecha) then raise exception 'La reversi?n debe quedar en un periodo abierto' using errcode='23514'; end if;
  insert into finanzas_asientos(fecha,descripcion,estado,origen_modulo,origen_id,reversa_de_id,moneda,creado_por)
  values(p_fecha,'Reversi?n de asiento '||p_asiento_id||': '||btrim(p_motivo),'borrador','manual','reversa:'||p_asiento_id, p_asiento_id,v_asiento.moneda,auth.uid()) returning id into v_nuevo;
  insert into finanzas_partidas(asiento_id,cuenta_id,descripcion,debe,haber)
  select v_nuevo,cuenta_id,'Reversi?n: '||descripcion,haber,debe from finanzas_partidas where asiento_id=p_asiento_id;
  perform finanzas_publicar_asiento(v_nuevo);
  return v_nuevo;
end;
$$;
revoke all on function public.finanzas_revertir_asiento(bigint,date,text) from public, anon;
grant execute on function public.finanzas_revertir_asiento(bigint,date,text) to authenticated;

-- Wrappers de servidor para ventas/admin. Solo service_role puede llamarlos y el actor se
-- valida contra perfiles antes de setear auth.uid() para conservar auditoria del usuario real.
create or replace function public.finanzas_registrar_asiento_evento(p_actor_id uuid,p_fecha date,p_descripcion text,p_origen_modulo text,p_origen_id text,p_partidas jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Solo el servidor puede registrar eventos financieros' using errcode='42501'; end if;
  if not exists (select 1 from perfiles where id=p_actor_id and activo=true and rol in ('admin','ventas')) then
    raise exception 'El usuario del evento no esta activo o no tiene permiso' using errcode='42501';
  end if;
  if p_origen_modulo not in ('escuelas','libreria','instalacion') then raise exception 'Origen operativo no permitido' using errcode='42501'; end if;
  perform set_config('request.jwt.claim.sub',p_actor_id::text,true);
  perform set_config('request.jwt.claims',jsonb_set(coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb),'{sub}',to_jsonb(p_actor_id::text),true)::text,true);
  return finanzas_registrar_asiento(p_fecha,p_descripcion,p_origen_modulo,p_origen_id,p_partidas);
end;
$$;
revoke all on function public.finanzas_registrar_asiento_evento(uuid,date,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.finanzas_registrar_asiento_evento(uuid,date,text,text,text,jsonb) to service_role;

create or replace function public.finanzas_publicar_asiento_evento(p_actor_id uuid,p_asiento_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Solo el servidor puede publicar eventos financieros' using errcode='42501'; end if;
  if not exists (select 1 from perfiles where id=p_actor_id and activo=true and rol in ('admin','ventas')) then
    raise exception 'El usuario del evento no esta activo o no tiene permiso' using errcode='42501';
  end if;
  perform set_config('request.jwt.claim.sub',p_actor_id::text,true);
  perform set_config('request.jwt.claims',jsonb_set(coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb),'{sub}',to_jsonb(p_actor_id::text),true)::text,true);
  perform finanzas_publicar_asiento(p_asiento_id);
end;
$$;
revoke all on function public.finanzas_publicar_asiento_evento(uuid,bigint) from public, anon, authenticated;
grant execute on function public.finanzas_publicar_asiento_evento(uuid,bigint) to service_role;

create or replace function public.finanzas_revertir_asiento_evento(p_actor_id uuid,p_asiento_id bigint,p_fecha date,p_motivo text)
returns bigint language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Solo el servidor puede revertir eventos financieros' using errcode='42501'; end if;
  if not exists (select 1 from perfiles where id=p_actor_id and activo=true and rol in ('admin','ventas')) then
    raise exception 'El usuario del evento no esta activo o no tiene permiso' using errcode='42501';
  end if;
  perform set_config('request.jwt.claim.sub',p_actor_id::text,true);
  perform set_config('request.jwt.claims',jsonb_set(coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb),'{sub}',to_jsonb(p_actor_id::text),true)::text,true);
  return finanzas_revertir_asiento(p_asiento_id,p_fecha,p_motivo);
end;
$$;
revoke all on function public.finanzas_revertir_asiento_evento(uuid,bigint,date,text) from public, anon, authenticated;
grant execute on function public.finanzas_revertir_asiento_evento(uuid,bigint,date,text) to service_role;

-- Ventas no necesita lectura directa de cuentas, asientos ni partidas; el servidor opera con clave secreta.
drop policy if exists finanzas_cuentas_ventas_read on public.finanzas_cuentas;
drop policy if exists finanzas_asientos_ventas_read on public.finanzas_asientos;
drop policy if exists finanzas_partidas_ventas_read on public.finanzas_partidas;

commit;
