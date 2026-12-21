import assert from "node:assert/strict";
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
