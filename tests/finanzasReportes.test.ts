import assert from "node:assert/strict";
import test from "node:test";
import {
  balanceGeneralDesdeSaldos,
  agruparDistribucionGastos,
  basesVigentesDesdeAsientos,
  calcularMontoObligatorio,
  compararGastosEsperados,
  elegirAsientoVigente,
  estadoResultadosDesdeMayor,
  extraerBaseOrigenId,
  MENSAJE_IVA_PENDIENTE,
  origenGastoEsperado,
  proximoVencimiento,
  quetzal,
  resumenDesdeMayor,
  resumirInstalaciones,
  utilidadAcumuladaDesdeSaldos,
} from "../src/lib/finanzasReportes";
import { cargarPaginasFinanzas } from "../src/lib/finanzasPaginacion";
import {
  periodoGastoFijo,
  periodicidadCategoriaGasto,
  requiereConsumoCategoriaGasto,
  requiereUbicacionCategoriaGasto,
} from "../src/lib/finanzasGastosFijos";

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

test("el resumen calcula ahorro e inversión obligatorios al 10% de la utilidad neta", () => {
  const filas = [
    mayor("ingreso", 0, 800, "escuelas"),
    mayor("ingreso", 0, 200, "instalacion"),
    mayor("ingreso", 100, 0, "libreria"),
    mayor("costo", 300, 0, "manual"),
    mayor("gasto", 100, 0, "manual"),
  ];
  const resumen = resumenDesdeMayor(filas);
  assert.equal(resumen.ingresosTotales, 900);
  assert.equal(resumen.utilidadNeta, 500);
  assert.equal(resumen.ahorroObligatorio, 50);
  assert.equal(resumen.fondoInversionObligatorio, 50);
  assert.equal(resumen.tratamientoIva, "no-separable");
  const escuelas = resumen.ingresosPorModulo.find((fila) => fila.modulo === "escuelas");
  const libreria = resumen.ingresosPorModulo.find((fila) => fila.modulo === "libreria");
  assert.equal(escuelas?.monto, 800);
  assert.equal(libreria?.monto, -100);
  assert.equal(resumen.porcentajeAhorro, 10);
  assert.equal(resumen.porcentajeFondoInversion, 10);
});


test("el resumen agrupa costos por m?dulo para mostrar costos de instalaciones", () => {
  const filas = [
    mayor("ingreso", 0, 800, "instalacion"),
    mayor("costo", 250, 0, "instalacion"),
    mayor("costo", 50, 0, "manual"),
  ];
  const resumen = resumenDesdeMayor(filas);
  assert.equal(resumen.costos, 300);
  const inst = resumen.costosPorModulo.find((fila) => fila.modulo === "instalacion");
  const manual = resumen.costosPorModulo.find((fila) => fila.modulo === "manual");
  assert.equal(inst?.monto, 250);
  assert.equal(manual?.monto, 50);
});
test("los fondos obligatorios son cero cuando la utilidad neta no es positiva", () => {
  const filas = [mayor("ingreso", 0, 100), mayor("gasto", 250, 0)];
  const resumen = resumenDesdeMayor(filas);
  assert.equal(resumen.ahorroObligatorio, 0);
  assert.equal(resumen.fondoInversionObligatorio, 0);
  assert.equal(calcularMontoObligatorio(1000, 10), 100);
});

test("la gráfica de gastos calcula porcentajes por categoría o destinatario sin duplicar montos", () => {
  const filas = [
    { categoria: "Luz", pagadoA: "Proveedor A", monto: 75 },
    { categoria: "luz", pagadoA: "Proveedor B", monto: 25 },
    { categoria: "Comida", pagadoA: null, monto: 100 },
    { categoria: "Otros costos", pagadoA: null, monto: -25 },
  ];

  assert.deepEqual(agruparDistribucionGastos(filas, "categoria"), [
    { etiqueta: "Luz", monto: 100, porcentaje: 50 },
    { etiqueta: "Comida", monto: 100, porcentaje: 50 },
  ]);
  assert.deepEqual(agruparDistribucionGastos(filas, "persona"), [
    { etiqueta: "Sin destinatario", monto: 100, porcentaje: 50 },
    { etiqueta: "Proveedor A", monto: 75, porcentaje: 37.5 },
    { etiqueta: "Proveedor B", monto: 25, porcentaje: 12.5 },
  ]);
  assert.deepEqual(agruparDistribucionGastos([], "categoria"), []);
});

test("los vencimientos de gastos fijos se calculan por periodicidad", () => {
  const base = { id: 1, descripcion: "Alquiler", monto: 500, activo: true, creado_en: "2026-05-20T12:00:00-06:00" };
  assert.equal(proximoVencimiento({ ...base, periodicidad: "mensual", dia_pago: 5 }, "2027-01-10"), "2027-02-05");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "mensual", dia_pago: 5 }, "2027-01-03"), "2027-01-05");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "mensual", dia_pago: 31 }, "2027-02-01"), "2027-02-28");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "quincenal", dia_pago: 10 }, "2027-01-12"), "2027-01-25");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "semanal", dia_pago: 1 }, "2027-01-13"), "2027-01-18");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "anual", dia_pago: 20 }, "2027-01-10"), "2027-05-20");
  assert.equal(proximoVencimiento({ ...base, periodicidad: "diaria", dia_pago: 1 }, "2027-01-10"), "2027-01-10");
});

test("los gastos variables agrupan facturas por mes y comida por día", () => {
  assert.equal(periodoGastoFijo("mensual", "2027-01-18"), "2027-01-01");
  assert.equal(periodoGastoFijo("diaria", "2027-01-18"), "2027-01-18");
  assert.equal(periodoGastoFijo("semanal", "2027-01-18"), null);
  assert.equal(periodoGastoFijo("diaria", "2027-02-30"), null);
});

test("las categorías de recibos asignan periodicidad mensual o diaria", () => {
  assert.equal(periodicidadCategoriaGasto("Luz"), "mensual");
  assert.equal(periodicidadCategoriaGasto("Comida"), "diaria");
  assert.equal(periodicidadCategoriaGasto("Otro"), null);
  assert.equal(requiereConsumoCategoriaGasto("Luz"), true);
  assert.equal(requiereConsumoCategoriaGasto("Agua"), true);
  assert.equal(requiereConsumoCategoriaGasto("Internet"), false);
  assert.equal(requiereUbicacionCategoriaGasto("Luz"), true);
  assert.equal(requiereUbicacionCategoriaGasto("Agua"), true);
  assert.equal(requiereUbicacionCategoriaGasto("Internet"), true);
  assert.equal(requiereUbicacionCategoriaGasto("Comida"), false);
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

test("extrae clave base y detecta asientos vigentes excluyendo revertidos", () => {
  assert.equal(extraerBaseOrigenId("instalacion:salida:14:v1:e60e9e331fa9cf41"), "instalacion:salida:14");
  assert.equal(extraerBaseOrigenId("instalacion:costo-salida:10:v2:abcd1234"), "instalacion:costo-salida:10");
  assert.equal(extraerBaseOrigenId("libreria:venta:5"), "libreria:venta:5");

  const vigentes = basesVigentesDesdeAsientos([
    { id: 1, origen_modulo: "instalacion", origen_id: "instalacion:salida:10:v1:1111111122222222", estado: "contabilizado", reversa_de_id: null },
    { id: 2, origen_modulo: "manual", origen_id: "reversa:1", estado: "contabilizado", reversa_de_id: 1 },
    { id: 3, origen_modulo: "instalacion", origen_id: "instalacion:salida:14:v1:e60e9e331fa9cf41", estado: "contabilizado", reversa_de_id: null },
    { id: 4, origen_modulo: "libreria", origen_id: "libreria:venta:8:v1:aaaabbbbccccdddd", estado: "borrador", reversa_de_id: null },
  ]);
  assert.equal(vigentes.has("instalacion:salida:10"), false);
  assert.equal(vigentes.get("instalacion:salida:14"), 3);
  assert.equal(vigentes.has("libreria:venta:8"), false);
});

test("resumirInstalaciones calcula cobrado, invertido, descuento, ganancia y pendientes", () => {
  const bases = new Map<string, number>([["instalacion:salida:14", 4]]);
  const resumen = resumirInstalaciones(
    [
      { id: 14, cobrado: 1000, invertido: 0, descuento_factura: 0, ganancia: 1000 },
      { id: 10, cobrado: 4790, invertido: 3000, descuento_factura: 0, ganancia: 1790 },
      { id: 4, cobrado: 198.9, invertido: 198.9, descuento_factura: 9.95, ganancia: -9.95 },
    ],
    { activas: 7, pendientesCobro: 0, totalOrdenes: 10 },
    bases,
  );
  assert.equal(resumen.cobrado, 5988.9);
  assert.equal(resumen.invertido, 3198.9);
  assert.equal(resumen.descuentoFactura, 9.95);
  assert.equal(resumen.ganancia, 2780.05);
  assert.equal(resumen.ingresosContabilizados, 1);
  assert.equal(resumen.ingresosPendientes, 2);
  assert.equal(resumen.montoPendienteIngreso, 4988.9);
  assert.equal(resumen.costosContabilizados, 0);
  assert.equal(resumen.costosPendientes, 2);
  assert.equal(resumen.montoPendienteCosto, 3198.9);
  assert.equal(resumen.activas, 7);
});

test("utilidadAcumuladaDesdeSaldos cuadra el balance general multiperiodo", () => {
  const saldos = [
    { codigo: "1.01", nombre: "Caja", tipo: "activo", total_debe: 11782.9, total_haber: 3673.9, saldo: 8109 },
    { codigo: "4.01", nombre: "Ingresos", tipo: "ingreso", total_debe: 0, total_haber: 11782.9, saldo: -11782.9 },
    { codigo: "5.01", nombre: "Costo de ventas", tipo: "costo", total_debe: 3673.9, total_haber: 0, saldo: 3673.9 },
  ];
  const utilidad = utilidadAcumuladaDesdeSaldos(saldos);
  assert.equal(utilidad, 8109);
  const balance = balanceGeneralDesdeSaldos(saldos, utilidad);
  assert.equal(balance.cuadra, true);
  assert.equal(balance.diferencia, 0);
});

test("la paginación contable reúne todas las partidas y conserva el rango completo", async () => {
  const rangos: Array<[number, number]> = [];
  const resultado = await cargarPaginasFinanzas((desde, hasta) => {
    rangos.push([desde, hasta]);
    const total = 1005;
    const data = Array.from({ length: Math.max(0, Math.min(hasta + 1, total) - desde) }, (_, indice) => ({
      partida_id: desde + indice + 1,
    }));
    return Promise.resolve({ data, error: null });
  });

  assert.equal(resultado.error, null);
  assert.equal(resultado.data.length, 1005);
  assert.equal(resultado.data[0].partida_id, 1);
  assert.equal(resultado.data[1004].partida_id, 1005);
  assert.deepEqual(rangos, [[0, 999], [1000, 1999]]);
});
