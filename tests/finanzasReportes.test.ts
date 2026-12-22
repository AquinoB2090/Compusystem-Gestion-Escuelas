import assert from "node:assert/strict";
import test from "node:test";
import {
  balanceGeneralDesdeSaldos,
  compararGastosEsperados,
  elegirAsientoVigente,
  estadoResultadosDesdeMayor,
  MENSAJE_IVA_PENDIENTE,
  origenGastoEsperado,
  proximoVencimiento,
  quetzal,
  resumenDesdeMayor,
} from "../src/lib/finanzasReportes";

const mayor = (tipo: string, debe: number, haber: number, origen = "libreria") => ({
  fecha: "2027-01-15", descripcion: "Prueba", origen_modulo: origen, origen_id: "x",
  cuenta_codigo: "1.01", cuenta_nombre: "Caja", tipo, debe, haber,
});

test("el estado de resultados suma ingresos, costos y gastos", () => {
  const filas = [
    mayor("ingreso", 0, 1000, "escuelas"),
    mayor("ingreso", 0, 500, "libreria"),
    mayor("costo", 300, 0, "manual"),
    mayor("gasto", 200, 0, "manual"),
    mayor("activo", 1200, 0, "manual"),
  ];
  const resultados = estadoResultadosDesdeMayor(filas);
  assert.equal(resultados.ingresos, 1500);
  assert.equal(resultados.costos, 300);
  assert.equal(resultados.gastos, 200);
  assert.equal(resultados.utilidadNeta, 1000);
});

test("el balance general cuadra activo contra pasivo, capital y utilidad", () => {
  const saldos = [
    { codigo: "1.01", nombre: "Caja", tipo: "activo", total_debe: 2200, total_haber: 0, saldo: 2200 },
    { codigo: "2.01", nombre: "Cuentas por pagar", tipo: "pasivo", total_debe: 0, total_haber: 200, saldo: -200 },
    { codigo: "3.01", nombre: "Capital aportado", tipo: "capital", total_debe: 0, total_haber: 1000, saldo: -1000 },
    { codigo: "4.01", nombre: "Ingresos", tipo: "ingreso", total_debe: 0, total_haber: 1500, saldo: -1500 },
  ];
  const balance = balanceGeneralDesdeSaldos(saldos, 1000);
  assert.equal(balance.activo, 2200);
  assert.equal(balance.pasivo, 200);
  assert.equal(balance.capital, 1000);
  assert.equal(balance.totalPasivoCapital, 2200);
  assert.equal(balance.diferencia, 0);
  assert.equal(balance.cuadra, true);
});

test("el resumen agrupa ingresos por m?dulo y aparta ahorro sobre la utilidad neta", () => {
  const filas = [
    mayor("ingreso", 0, 800, "escuelas"),
    mayor("ingreso", 0, 200, "instalacion"),
    mayor("ingreso", 100, 0, "libreria"),
    mayor("costo", 300, 0, "manual"),
    mayor("gasto", 100, 0, "manual"),
  ];
  const resumen = resumenDesdeMayor(filas, 20);
  assert.equal(resumen.ingresosTotales, 900);
  assert.equal(resumen.utilidadNeta, 500);
  assert.equal(resumen.ahorroSugerido, 100);
  assert.equal(resumen.tratamientoIva, "no-separable");
  const escuelas = resumen.ingresosPorModulo.find((fila) => fila.modulo === "escuelas");
  const libreria = resumen.ingresosPorModulo.find((fila) => fila.modulo === "libreria");
  assert.equal(escuelas?.monto, 800);
  assert.equal(libreria?.monto, -100);
  const conOtroPorcentaje = resumenDesdeMayor(filas, 30);
  assert.equal(conOtroPorcentaje.ahorroSugerido, 150);
  assert.equal(resumenDesdeMayor(filas, 20).porcentajeAhorro, 20);
});


test("el resumen agrupa costos por m?dulo para mostrar costos de instalaciones", () => {
  const filas = [
    mayor("ingreso", 0, 800, "instalacion"),
    mayor("costo", 250, 0, "instalacion"),
    mayor("costo", 50, 0, "manual"),
  ];
  const resumen = resumenDesdeMayor(filas, 20);
  assert.equal(resumen.costos, 300);
  const inst = resumen.costosPorModulo.find((fila) => fila.modulo === "instalacion");
  const manual = resumen.costosPorModulo.find((fila) => fila.modulo === "manual");
  assert.equal(inst?.monto, 250);
  assert.equal(manual?.monto, 50);
});
test("el ahorro sugerido es cero cuando la utilidad neta es negativa", () => {
  const filas = [mayor("ingreso", 0, 100), mayor("gasto", 250, 0)];
  assert.equal(resumenDesdeMayor(filas, 20).ahorroSugerido, 0);
});

test("los vencimientos de gastos fijos se calculan por periodicidad", () => {
  const base = { id: 1, descripcion: "Alquiler", monto: 500, activo: true, creado_en: "2026-05-20T12:00:00-06:00" };
  assert.equal(proximoVencimiento({ ...base, periodicidad: "mensual", dia_pago: 5 }, "2027-01-10"), "2027-02-05");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "mensual", dia_pago: 5 }, "2027-01-03"), "2027-01-05");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "mensual", dia_pago: 31 }, "2027-02-01"), "2027-02-28");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "quincenal", dia_pago: 10 }, "2027-01-12"), "2027-01-25");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "semanal", dia_pago: 1 }, "2027-01-13"), "2027-01-18");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "anual", dia_pago: 20 }, "2027-01-10"), "2027-05-20");
});

test("la comparación de gastos esperados contrasta presupuesto contra real", () => {
  const comparacion = compararGastosEsperados([
    { id: 1, fecha_estimada: "2027-01-05", descripcion: "Papel", monto: 500, estado: "pendiente", monto_real: null },
    { id: 2, fecha_estimada: "2027-01-08", descripcion: "Luz", monto: 300, estado: "pagado", monto_real: 280 },
    { id: 3, fecha_estimada: "2027-01-12", descripcion: "Agua", monto: 150, estado: "cancelado", monto_real: null },
  ]);
  assert.equal(comparacion.presupuesto, 950);
  assert.equal(comparacion.real, 280);
  assert.equal(comparacion.diferencia, -670);
  const luz = comparacion.filas.find((fila) => fila.id === 2);
  assert.equal(luz?.real, 280);
  assert.equal(luz?.diferencia, -20);
  const agua = comparacion.filas.find((fila) => fila.id === 3);
  assert.equal(agua?.real, 0);
});

test("el IVA se documenta como pendiente y sin tasa calculada", () => {
  assert.match(MENSAJE_IVA_PENDIENTE, /pendiente de validaci.n contable y fiscal/);
  assert.match(MENSAJE_IVA_PENDIENTE, /sin calcular tasa/);
});

test("el pago de un gasto esperado elige solo un asiento vigente por origen", () => {
  assert.equal(origenGastoEsperado(12), "gasto-esperado:12");
  const candidatos = [
    { id: 7, estado: "borrador", reversado: false },
    { id: 9, estado: "contabilizado", reversado: true },
    { id: 15, estado: "contabilizado", reversado: false },
  ];
  assert.equal(elegirAsientoVigente(candidatos), 15);
  assert.equal(elegirAsientoVigente(candidatos.filter((candidato) => candidato.id !== 15)), null);
});

test("los montos se formatean en quetzales", () => {
  const texto = quetzal(1234.5);
  assert.ok(texto.startsWith("Q "));
  assert.ok(texto.includes("50"));
});
