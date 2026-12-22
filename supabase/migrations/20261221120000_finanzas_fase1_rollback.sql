-- Reversión manual exclusiva de los objetos creados por 20261221120000_finanzas_fase1.sql.
-- Ejecutar únicamente en la misma base donde se aplicó esa migración y tras exportar
-- los registros financieros nuevos que deban conservarse. No toca tablas preexistentes.
begin;
drop view if exists public.finanzas_balance_saldos;
drop view if exists public.finanzas_libro_mayor;
drop trigger if exists finanzas_partidas_inmutables on public.finanzas_partidas;
drop trigger if exists finanzas_asientos_inmutables on public.finanzas_asientos;
drop function if exists public.finanzas_proteger_asiento_contabilizado();
drop function if exists public.finanzas_revertir_asiento(bigint,date,text);
drop function if exists public.finanzas_cerrar_periodo(bigint);
drop function if exists public.finanzas_abrir_periodo(text,date,date);
drop function if exists public.finanzas_registrar_asiento(date,text,text,text,jsonb);
drop function if exists public.finanzas_publicar_asiento(bigint);
drop table if exists public.finanzas_ahorros_apartados;
drop table if exists public.finanzas_configuracion;
drop table if exists public.finanzas_gastos_esperados;
drop table if exists public.finanzas_gastos_fijos;
drop table if exists public.finanzas_costos;
drop table if exists public.finanzas_ingresos_manuales;
drop table if exists public.finanzas_partidas;
drop table if exists public.finanzas_asientos;
drop table if exists public.finanzas_periodos;
drop table if exists public.finanzas_cuentas;
commit;
