import assert from "node:assert/strict";
import test from "node:test";
import {
  MODULOS_INGRESO,
  baseOrigenConsumoClienteId,
  baseOrigenCostoInstalacion,
  baseOrigenId,
  costoDesdeSalida,
  ingresoDesdeConsumoCliente,
  planificarCostos,
  sincronizarCostoInstalacionPorEvento,
  sincronizarCostosInstalacionesPorRango,
  sincronizarIngresoPorEvento,
  sincronizarIngresosPorRango,
  validarRango,
  type AdaptadorCostosInstalaciones,
  type AdaptadorIngresos,
  type AsientoIngreso,
  type CostoParaRegistrar,
  type ConsumoClienteFuente,
  type IngresoParaRegistrar,
  type LiquidacionFuente,
  type SalidaFuente,
  type VentaFuente,
} from "../src/lib/finanzasIngresos";

interface EstadoMock {
  consumosClientes: ConsumoClienteFuente[];
  liquidaciones: LiquidacionFuente[];
  ventas: VentaFuente[];
  salidas: SalidaFuente[];
  asientos: AsientoIngreso[];
  registrados: IngresoParaRegistrar[];
  reversiones: Array<{ asientoId: number; fecha: string; motivo: string }>;
  publicaciones: number[];
}

function estadoInicial(): EstadoMock {
  return {
    consumosClientes: [],
    liquidaciones: [{ id: 11, fecha: "2026-12-20", monto: 150.5, descripcion: "Abono de colegiado" }],
    ventas: [{ id: 22, numero: "V-22", total: 80, estado: "activa", creado_en: "2026-12-20T10:00:00-06:00" }],
    salidas: [{
      id: 33,
      numero: "OT-33",
      fecha_fin: "2026-12-20",
      estado: "finalizada",
      cobrado: 300,
      invertido: 100,
      ganancia: 200,
    }],
    asientos: [],
    registrados: [],
    reversiones: [],
    publicaciones: [],
  };
}

function crearAdaptadorMock(estado: EstadoMock): AdaptadorIngresos {
  const siguienteId = () => estado.asientos.reduce((maximo, asiento) => Math.max(maximo, asiento.id), 0) + 1;

  return {
    async consumosClientes() { return [...estado.consumosClientes]; },
    async liquidaciones() { return [...estado.liquidaciones]; },
    async ventas() { return [...estado.ventas]; },
    async salidas() { return [...estado.salidas]; },
    async consumoClientePorId(id) { return estado.consumosClientes.find((fila) => fila.id === id) ?? null; },
    async liquidacionPorId(id) { return estado.liquidaciones.find((fila) => fila.id === id) ?? null; },
    async ventaPorId(id) { return estado.ventas.find((fila) => fila.id === id) ?? null; },
    async salidaPorId(id) { return estado.salidas.find((fila) => fila.id === id) ?? null; },
    async cuentas() { return { "1.01": 101, "1.02": 102, "4.01": 401, "5.01": 501 }; },
    async asientos() { return [...estado.asientos]; },

    async registrar(ingreso) {
      const asiento: AsientoIngreso = {
        id: siguienteId(),
        fecha: ingreso.fecha,
        descripcion: ingreso.descripcion,
        origenModulo: ingreso.origenModulo,
        origenId: ingreso.origenId,
        estado: "contabilizado",
        reversaDeId: null,
      };
      estado.asientos.push(asiento);
      estado.registrados.push(ingreso);
      return asiento.id;
    },

    async publicar(asientoId) {
      estado.publicaciones.push(asientoId);
      const asiento = estado.asientos.find((item) => item.id === asientoId);
      if (!asiento) throw new Error("El asiento no existe.");
      asiento.estado = "contabilizado";
    },

    async revertir(asientoId, fecha, motivo) {
      const original = estado.asientos.find((asiento) => asiento.id === asientoId);
      if (!original || original.estado !== "contabilizado") throw new Error("Solo se revierte un asiento contabilizado.");
      const reversa: AsientoIngreso = {
        id: siguienteId(),
        fecha,
        descripcion: `Reversión de asiento ${asientoId}: ${motivo}`,
        origenModulo: "manual",
        origenId: `reversa:${asientoId}`,
        estado: "contabilizado",
        reversaDeId: asientoId,
      };
      estado.asientos.push(reversa);
      estado.reversiones.push({ asientoId, fecha, motivo });
      return reversa.id;
    },
  };
}

const opciones = { desde: "2026-12-01", hasta: "2026-12-31", fechaReversion: "2026-12-21" };

test("sincroniza los tres módulos una sola vez y es idempotente", async () => {
  const estado = estadoInicial();
  const adaptador = crearAdaptadorMock(estado);

  const primero = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(primero.registros, 3);
  assert.equal(primero.reversiones, 0);
  assert.deepEqual(
    new Set(estado.registrados.map((ingreso) => ingreso.origenBase)),
    new Set([
      baseOrigenId("escuelas", 11),
      baseOrigenId("libreria", 22),
      baseOrigenId("instalacion", 33),
    ]),
  );
  assert.equal(new Set(estado.registrados.map((ingreso) => ingreso.origenId)).size, 3);

  for (const ingreso of estado.registrados) {
    assert.equal(ingreso.moneda, "GTQ");
    assert.equal(ingreso.tratamientoIva, "no-separable");
    assert.deepEqual(
      ingreso.partidas.map((partida) => partida.cuentaCodigo),
      ingreso.origenBase.startsWith("escuelas:liquidacion:")
        ? ["1.01", "1.02"]
        : ["1.01", "4.01"],
    );
    const debe = ingreso.partidas.reduce((total, partida) => total + partida.debe, 0);
    const haber = ingreso.partidas.reduce((total, partida) => total + partida.haber, 0);
    assert.equal(debe, ingreso.monto);
    assert.equal(haber, ingreso.monto);
  }

  const segundo = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(segundo.registros, 0);
  assert.equal(segundo.reversiones, 0);
  assert.equal(segundo.omitidos, 3);
  assert.equal(estado.registrados.length, 3);
  assert.equal(estado.asientos.filter((asiento) => asiento.origenModulo !== "manual").length, 3);
});

test("consumos de clientes reconocen ingreso y cuenta por cobrar usando la conversión vigente", async () => {
  const consumo = { id: 91, cliente_id: 8, fecha: "2026-12-20", descripcion: "Fotocopias", cantidad: 10, unidad: "fotocopias" as const };
  const ingreso = ingresoDesdeConsumoCliente(consumo);
  assert.ok(ingreso);
  assert.equal(ingreso.monto, 2.5);
  assert.equal(ingreso.origenBase, baseOrigenConsumoClienteId(91));
  assert.deepEqual(ingreso.partidas.map((partida) => [partida.cuentaCodigo, partida.debe, partida.haber]), [
    ["1.02", 2.5, 0],
    ["4.01", 0, 2.5],
  ]);

  const estado = estadoInicial();
  estado.consumosClientes = [consumo];
  const primero = await sincronizarIngresosPorRango(crearAdaptadorMock(estado), opciones);
  assert.equal(primero.registros, 4);
  assert.ok(estado.registrados.some((movimiento) => movimiento.origenBase === baseOrigenConsumoClienteId(91)));
  const segundo = await sincronizarIngresosPorRango(crearAdaptadorMock(estado), opciones);
  assert.equal(segundo.registros, 0);
  assert.equal(segundo.omitidos, 4);
});

test("al eliminar un consumo revierte su asiento de cuentas por cobrar", async () => {
  const estado = estadoInicial();
  estado.consumosClientes = [{
    id: 92,
    cliente_id: 8,
    fecha: "2026-12-20",
    descripcion: "Consumo",
    cantidad: 20,
    unidad: "quetzales",
  }];
  const adaptador = crearAdaptadorMock(estado);
  await sincronizarIngresosPorRango(adaptador, opciones);
  const asiento = estado.asientos.find((fila) => fila.origenId.startsWith("escuelas:consumo:92:"));
  assert.ok(asiento);

  estado.consumosClientes = [];
  const resultado = await sincronizarIngresoPorEvento(adaptador, {
    modulo: "escuelas",
    id: 92,
    tipoEscuela: "consumo",
    fechaReversion: "2026-12-21",
  });
  assert.equal(resultado.reversiones, 1);
  assert.ok(estado.reversiones.some((reversa) => reversa.asientoId === asiento.id));
});

test("liquidaciones históricas con cuenta de ingresos se reversan y reclasifican a cuentas por cobrar", async () => {
  const estado = estadoInicial();
  const liquidacion = estado.liquidaciones[0]!;
  const descripcion = `Cobro de liquidación ${liquidacion.id}: ${liquidacion.descripcion}`;
  const contenido = JSON.stringify([
    baseOrigenId("escuelas", liquidacion.id),
    liquidacion.fecha,
    Math.round(Number(liquidacion.monto) * 100),
    descripcion,
  ]);
  let hashA = 0x811c9dc5;
  let hashB = 0x811c9dc5 ^ contenido.length;
  for (let index = 0; index < contenido.length; index += 1) {
    const codigo = contenido.charCodeAt(index);
    hashA = Math.imul(hashA ^ codigo, 0x01000193) >>> 0;
    hashB = Math.imul(hashB ^ (codigo + index), 0x01000193) >>> 0;
  }
  estado.asientos.push({
    id: 70,
    fecha: liquidacion.fecha,
    descripcion,
    origenModulo: "escuelas",
    origenId: `${baseOrigenId("escuelas", liquidacion.id)}:v1:${hashA.toString(16).padStart(8, "0")}${hashB.toString(16).padStart(8, "0")}`,
    estado: "contabilizado",
    reversaDeId: null,
  });

  const resultado = await sincronizarIngresosPorRango(crearAdaptadorMock(estado), opciones);
  assert.equal(resultado.reversiones, 1);
  assert.equal(resultado.registros, 3);
  assert.ok(estado.reversiones.some((reversa) => reversa.asientoId === 70));
  assert.ok(estado.registrados.some((movimiento) =>
    movimiento.origenBase === baseOrigenId("escuelas", liquidacion.id)
    && movimiento.partidas[1]?.cuentaCodigo === "1.02",
  ));
});

test("Taller queda fuera de los módulos de ingreso", () => {
  assert.deepEqual(MODULOS_INGRESO, ["escuelas", "libreria", "instalacion"]);
  assert.ok(!(MODULOS_INGRESO as readonly string[]).includes("taller"));
});

test("una venta anulada revierte el asiento sin editarlo", async () => {
  const estado = estadoInicial();
  const adaptador = crearAdaptadorMock(estado);
  await sincronizarIngresosPorRango(adaptador, opciones);
  const original = estado.asientos.find((asiento) => asiento.origenId.startsWith("libreria:venta:"));
  assert.ok(original);

  estado.ventas[0]!.estado = "anulada";
  const anulacion = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(anulacion.reversiones, 1);
  assert.equal(anulacion.registros, 0);
  assert.deepEqual(estado.reversiones.map((reversa) => reversa.asientoId), [original.id]);
  assert.equal(original.estado, "contabilizado");
  assert.ok(estado.asientos.some((asiento) => asiento.origenId === `reversa:${original.id}`));

  const repeticion = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(repeticion.reversiones, 0);
  assert.equal(repeticion.registros, 0);
});

test("un cambio de importe crea una nueva versión y vuelve a ser idempotente", async () => {
  const estado = estadoInicial();
  const adaptador = crearAdaptadorMock(estado);
  await sincronizarIngresosPorRango(adaptador, opciones);

  estado.ventas[0]!.total = 95;
  const cambio = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(cambio.reversiones, 1);
  assert.equal(cambio.registros, 1);

  const versiones = estado.registrados
    .filter((ingreso) => ingreso.origenBase === baseOrigenId("libreria", 22))
    .map((ingreso) => ingreso.origenId);
  assert.equal(versiones.length, 2);
  assert.match(versiones[0]!, /:v1:/);
  assert.match(versiones[1]!, /:v2:/);

  const repeticion = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(repeticion.registros, 0);
  assert.equal(repeticion.reversiones, 0);
  assert.equal(repeticion.omitidos, 3);
});

test("una liquidación eliminada revierte su ingreso al sincronizar el rango", async () => {
  const estado = estadoInicial();
  const adaptador = crearAdaptadorMock(estado);
  await sincronizarIngresosPorRango(adaptador, opciones);
  const original = estado.asientos.find((asiento) => asiento.origenId.startsWith("escuelas:liquidacion:"));
  assert.ok(original);

  estado.liquidaciones = [];
  const eliminacion = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(eliminacion.reversiones, 1);
  assert.equal(eliminacion.registros, 0);
  assert.deepEqual(estado.reversiones.map((reversa) => reversa.asientoId), [original.id]);

  const repeticion = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(repeticion.reversiones, 0);
  assert.equal(repeticion.registros, 0);
});

test("el evento de instalación solo contabiliza salida finalizada con cobro", async () => {
  const estado = estadoInicial();
  const adaptador = crearAdaptadorMock(estado);
  estado.salidas[0]!.estado = "pendiente_cobro";

  const pendiente = await sincronizarIngresoPorEvento(adaptador, { modulo: "instalacion", id: 33, fechaReversion: "2026-12-21" });
  assert.equal(pendiente.registros, 0);
  assert.equal(estado.registrados.length, 0);

  estado.salidas[0]!.estado = "finalizada";
  cobro(estado, 450);
  const cobrado = await sincronizarIngresoPorEvento(adaptador, { modulo: "instalacion", id: 33, fechaReversion: "2026-12-21" });
  assert.equal(cobrado.registros, 1);
  assert.equal(estado.registrados[0]!.monto, 450);
  assert.equal(estado.registrados[0]!.origenBase, baseOrigenId("instalacion", 33));

  const repeticion = await sincronizarIngresoPorEvento(adaptador, { modulo: "instalacion", id: 33, fechaReversion: "2026-12-21" });
  assert.equal(repeticion.registros, 0);
  assert.equal(repeticion.omitidos, 1);
});

function cobro(estado: EstadoMock, monto: number) {
  estado.salidas[0]!.cobrado = monto;
}

test("rechaza rangos inválidos", () => {
  assert.match(validarRango("2026-12-31", "2026-12-01") ?? "", /posterior/);
  assert.match(validarRango("20/12/2026", "2026-12-31") ?? "", /válido/);
});

test("un cambio solo de fecha o descripcion crea nueva version trazable", async () => {
  const estado = estadoInicial();
  const adaptador = crearAdaptadorMock(estado);
  await sincronizarIngresosPorRango(adaptador, opciones);

  estado.liquidaciones[0]!.fecha = "2026-12-22";
  estado.liquidaciones[0]!.descripcion = "Abono corregido";
  const cambio = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(cambio.reversiones, 1);
  assert.equal(cambio.registros, 1);

  const vigente = estado.registrados.find((ingreso) => ingreso.origenBase === baseOrigenId("escuelas", 11) && ingreso.fecha === "2026-12-22");
  assert.ok(vigente);
  assert.match(vigente.descripcion, /Abono corregido/);

  const repeticion = await sincronizarIngresosPorRango(adaptador, opciones);
  assert.equal(repeticion.registros, 0);
  assert.equal(repeticion.reversiones, 0);
});


function crearAdaptadorCostosMock(estado: EstadoMock): AdaptadorCostosInstalaciones {
  const siguienteId = () => estado.asientos.reduce((maximo, asiento) => Math.max(maximo, asiento.id), 0) + 1;
  const registradosCostos: CostoParaRegistrar[] = [];
  (estado as any).registradosCostos = registradosCostos;
  return {
    async salidas() { return [...estado.salidas]; },
    async salidaPorId(id) { return estado.salidas.find((fila) => fila.id === id) ?? null; },
    async cuentas() { return { "1.01": 101, "5.01": 501 }; },
    async asientos() { return [...estado.asientos]; },
    async registrar(costo) {
      const asiento: AsientoIngreso = {
        id: siguienteId(),
        fecha: costo.fecha,
        descripcion: costo.descripcion,
        origenModulo: costo.origenModulo,
        origenId: costo.origenId,
        estado: "contabilizado",
        reversaDeId: null,
      };
      estado.asientos.push(asiento);
      registradosCostos.push(costo);
      return asiento.id;
    },
    async publicar(asientoId) {
      estado.publicaciones.push(asientoId);
      const asiento = estado.asientos.find((item) => item.id === asientoId);
      if (!asiento) throw new Error("El asiento no existe.");
      asiento.estado = "contabilizado";
    },
    async revertir(asientoId, fecha, motivo) {
      const original = estado.asientos.find((asiento) => asiento.id === asientoId);
      if (!original || original.estado !== "contabilizado") throw new Error("Solo se revierte un asiento contabilizado.");
      const reversa: AsientoIngreso = {
        id: siguienteId(), fecha, descripcion: `Reversi?n de asiento ${asientoId}: ${motivo}`,
        origenModulo: "manual", origenId: `reversa:${asientoId}`, estado: "contabilizado", reversaDeId: asientoId,
      };
      estado.asientos.push(reversa);
      estado.reversiones.push({ asientoId, fecha, motivo });
      return reversa.id;
    },
  };
}

test("instalaci?n finalizada registra costo invertido como partida doble idempotente", async () => {
  const estado = estadoInicial();
  const adaptador = crearAdaptadorCostosMock(estado);

  const primero = await sincronizarCostoInstalacionPorEvento(adaptador, { id: 33, fechaReversion: "2026-12-21" });
  assert.equal(primero.registros, 1);
  assert.equal(primero.reversiones, 0);
  const registrados = (estado as any).registradosCostos as CostoParaRegistrar[];
  assert.equal(registrados.length, 1);
  const costo = registrados[0]!;
  assert.equal(costo.origenBase, baseOrigenCostoInstalacion(33));
  assert.equal(costo.monto, 100);
  assert.deepEqual(costo.partidas.map((p) => [p.cuentaCodigo, p.debe, p.haber]), [["5.01", 100, 0], ["1.01", 0, 100]]);
  const debe = costo.partidas.reduce((t, p) => t + p.debe, 0);
  const haber = costo.partidas.reduce((t, p) => t + p.haber, 0);
  assert.equal(debe, haber);

  const segundo = await sincronizarCostoInstalacionPorEvento(adaptador, { id: 33, fechaReversion: "2026-12-21" });
  assert.equal(segundo.registros, 0);
  assert.equal(segundo.reversiones, 0);
  assert.equal(segundo.omitidos, 1);
  assert.equal(registrados.length, 1);
});

test("cambiar invertido revierte costo anterior y registra nueva versi?n", async () => {
  const estado = estadoInicial();
  const adaptador = crearAdaptadorCostosMock(estado);
  await sincronizarCostoInstalacionPorEvento(adaptador, { id: 33, fechaReversion: "2026-12-21" });
  const original = estado.asientos.find((a) => a.origenId.startsWith("instalacion:costo-salida:33"));
  assert.ok(original);

  estado.salidas[0]!.invertido = 175.25;
  const cambio = await sincronizarCostoInstalacionPorEvento(adaptador, { id: 33, fechaReversion: "2026-12-21" });
  assert.equal(cambio.reversiones, 1);
  assert.equal(cambio.registros, 1);
  assert.deepEqual(estado.reversiones.map((r) => r.asientoId), [original.id]);

  const registrados = (estado as any).registradosCostos as CostoParaRegistrar[];
  assert.equal(registrados.length, 2);
  assert.match(registrados[0]!.origenId, /:v1:/);
  assert.match(registrados[1]!.origenId, /:v2:/);
  assert.equal(registrados[1]!.monto, 175.25);

  const repeticion = await sincronizarCostoInstalacionPorEvento(adaptador, { id: 33, fechaReversion: "2026-12-21" });
  assert.equal(repeticion.registros, 0);
  assert.equal(repeticion.reversiones, 0);
  assert.equal(repeticion.omitidos, 1);
});

test("salida finalizada conserva cobro e invertido como asientos separados", async () => {
  const estado = estadoInicial();
  const ingreso = crearAdaptadorMock(estado);
  const costo = crearAdaptadorCostosMock(estado);

  await sincronizarIngresoPorEvento(ingreso, { modulo: "instalacion", id: 33, fechaReversion: "2026-12-21" });
  await sincronizarCostoInstalacionPorEvento(costo, { id: 33, fechaReversion: "2026-12-21" });

  const ingresos = estado.registrados.filter((r) => r.origenBase === baseOrigenId("instalacion", 33));
  const costos = ((estado as any).registradosCostos as CostoParaRegistrar[]).filter((r) => r.origenBase === baseOrigenCostoInstalacion(33));
  assert.equal(ingresos.length, 1);
  assert.equal(costos.length, 1);
  assert.deepEqual(ingresos[0]!.partidas.map((p) => [p.cuentaCodigo, p.debe, p.haber]), [["1.01", 300, 0], ["4.01", 0, 300]]);
  assert.deepEqual(costos[0]!.partidas.map((p) => [p.cuentaCodigo, p.debe, p.haber]), [["5.01", 100, 0], ["1.01", 0, 100]]);
});

test("sincronizaci?n por rango de costos omite salidas sin invertido y es idempotente", async () => {
  const estado = estadoInicial();
  estado.salidas.push({ id: 34, numero: "OT-34", fecha_fin: "2026-12-20", estado: "finalizada", cobrado: 50, invertido: 0, ganancia: 50 });
  const adaptador = crearAdaptadorCostosMock(estado);

  const primero = await sincronizarCostosInstalacionesPorRango(adaptador, opciones);
  assert.equal(primero.registros, 1);
  const registrados = (estado as any).registradosCostos as CostoParaRegistrar[];
  assert.deepEqual(registrados.map((r) => r.origenBase), [baseOrigenCostoInstalacion(33)]);

  const segundo = await sincronizarCostosInstalacionesPorRango(adaptador, opciones);
  assert.equal(segundo.registros, 0);
  assert.equal(segundo.reversiones, 0);
});
test("anulacion de libreria por evento revierte el asiento contabilizado", async () => {
  const estado = estadoInicial();
  const adaptador = crearAdaptadorMock(estado);
  await sincronizarIngresoPorEvento(adaptador, { modulo: "libreria", id: 22, fechaReversion: "2026-12-21" });
  const original = estado.asientos.find((asiento) => asiento.origenId.startsWith("libreria:venta:"));
  assert.ok(original);

  estado.ventas[0]!.estado = "anulada";
  const anulacion = await sincronizarIngresoPorEvento(adaptador, { modulo: "libreria", id: 22, fechaReversion: "2026-12-21" });
  assert.equal(anulacion.reversiones, 1);
  assert.equal(anulacion.registros, 0);
  assert.deepEqual(estado.reversiones.map((reversa) => reversa.asientoId), [original.id]);

  const repeticion = await sincronizarIngresoPorEvento(adaptador, { modulo: "libreria", id: 22, fechaReversion: "2026-12-21" });
  assert.equal(repeticion.reversiones, 0);
  assert.equal(repeticion.registros, 0);
});
