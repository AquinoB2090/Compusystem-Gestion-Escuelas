import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FINANZAS_ORIGENES, validarPartidaDoble } from "../src/lib/finanzas";

test("acepta asiento balanceado con cargos y abonos múltiples", () => {
  assert.doesNotThrow(() => validarPartidaDoble([
    { cuenta_id: 1, debe: 125, haber: 0 },
    { cuenta_id: 2, debe: 25, haber: 0 },
    { cuenta_id: 3, debe: 0, haber: 150 },
  ]));
});

test("rechaza asiento desbalanceado, vacío o de una sola partida", () => {
  assert.throws(() => validarPartidaDoble([]), /al menos dos/);
  assert.throws(() => validarPartidaDoble([{ cuenta_id: 1, debe: 10, haber: 0 }]), /al menos dos/);
  assert.throws(() => validarPartidaDoble([
    { cuenta_id: 1, debe: 10, haber: 0 },
    { cuenta_id: 2, debe: 0, haber: 9.99 },
  ]), /debe ser igual/);
});

test("rechaza partidas con importes inválidos", () => {
  assert.throws(() => validarPartidaDoble([
    { cuenta_id: 1, debe: 10, haber: 1 },
    { cuenta_id: 2, debe: 0, haber: 11 },
  ]), /nunca ambos/);
  assert.throws(() => validarPartidaDoble([
    { cuenta_id: 1, debe: Number.NaN, haber: 0 },
    { cuenta_id: 2, debe: 0, haber: 10 },
  ]), /números finitos/);
});

test("los orígenes de Finanzas excluyen Taller", () => {
  assert.deepEqual(FINANZAS_ORIGENES, ["escuelas", "libreria", "instalacion", "manual"]);
});

test("la reserva de ahorro pertenece a capital y no a gastos", () => {
  const migration = readFileSync("supabase/migrations/20261221120000_finanzas_fase1.sql", "utf8");
  assert.match(migration, /\('3\.02','Reserva para ahorro','capital',\(select id from public\.finanzas_cuentas where codigo='3'\)\)/);
  assert.doesNotMatch(migration, /Ahorro apartado','gasto'/);
});

test("la migración de fondos agrega clasificación preservando apartados existentes", () => {
  const migration = readFileSync("supabase/migrations/20261222180000_finanzas_fondos_obligatorios.sql", "utf8");
  assert.match(migration, /add column tipo_fondo text not null default 'ahorro'/);
  assert.match(migration, /check \(tipo_fondo in \('ahorro', 'inversion'\)\)/);
  assert.doesNotMatch(migration, /update public\.finanzas_ahorros_apartados/i);
});

test("la migración de recibos añade consumo y ubicación sin modificar historiales previos", () => {
  const migration = readFileSync("supabase/migrations/20261222190000_finanzas_recibos_consumo_ubicacion.sql", "utf8");
  const rollback = readFileSync("supabase/migrations/20261222190000_finanzas_recibos_consumo_ubicacion.rollback.sql", "utf8");
  assert.match(migration, /add column consumo numeric\(14,3\)/);
  assert.match(migration, /add column ubicacion text/);
  assert.match(migration, /finanzas_registrar_recibo_gasto_fijo_detalle/);
  assert.match(rollback, /where consumo is not null or ubicacion is not null/);
  assert.match(rollback, /raise exception/);
});

test("el trigger de Finanzas separa los registros de asientos y partidas", () => {
  const migration = readFileSync("supabase/migrations/20261222130000_finanzas_triggers_seguras.sql", "utf8");
  assert.match(migration, /if tg_table_name='finanzas_asientos' then\s+if tg_op<>'INSERT' then\s+if old\.estado='contabilizado'/);
  assert.match(migration, /if tg_op='INSERT' then[\s\S]*new\.asiento_id[\s\S]*elsif tg_op='DELETE' then[\s\S]*old\.asiento_id/);
  assert.match(migration, /where id=any\(v_asiento_ids\) and estado='contabilizado'/);
});
