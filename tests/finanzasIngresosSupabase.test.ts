import assert from "node:assert/strict";
import test from "node:test";
import { crearAdaptadorCostosInstalacionesSupabase, crearAdaptadorIngresosSupabase } from "../src/lib/finanzasIngresosSupabase";

type Respuesta = { data: unknown; error: { message: string } | null };

function crearConsulta(respuesta: Respuesta) {
  const llamadas: Record<string, unknown[]> = {};
  const consulta: any = {
    select(columnas: string) {
      llamadas.select = [columnas];
      return consulta;
    },
    eq(columna: string, valor: unknown) {
      llamadas.eq = [columna, valor];
      return consulta;
    },
    in(columna: string, valores: unknown[]) {
      llamadas.in = [columna, valores];
      return consulta;
    },
    gte(columna: string, valor: unknown) {
      llamadas.gte = [columna, valor];
      return consulta;
    },
    lte(columna: string, valor: unknown) {
      llamadas.lte = [columna, valor];
      return consulta;
    },
    lt(columna: string, valor: unknown) {
      llamadas.lt = [columna, valor];
      return consulta;
    },
    order(columna: string, opciones?: { ascending?: boolean }) {
      llamadas.order = [...(llamadas.order ?? []), { columna, ascendente: opciones?.ascending ?? true }];
      return consulta;
    },
    range(desde: number, hasta: number) {
      llamadas.range = [desde, hasta];
      return consulta;
    },
    maybeSingle: async () => respuesta,
    single: async () => respuesta,
    then: (resolve: (value: Respuesta) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(respuesta).then(resolve, reject),
    llamadas,
  };
  return consulta;
}

test("salidas usa ventana semiabierta en horario Guatemala e incluye el último día del rango", async () => {
  const consultas: Record<string, any> = {};
  const cliente = {
    from(tabla: string) {
      const consulta = crearConsulta({
        data: tabla === "instalaciones_salidas"
          ? [{
            id: 33,
            numero: "OT-33",
            fecha_fin: "2026-12-21T23:30:00-06:00",
            estado: "finalizada",
            cobrado: 300,
            invertido: 100,
            ganancia: 200,
          }]
          : [],
        error: null,
      });
      consultas[tabla] = consulta;
      return consulta;
    },
    async rpc() {
      return { data: null, error: null };
    },
  };

  const adaptador = crearAdaptadorIngresosSupabase(cliente as any);
  const filas = await adaptador.salidas("2026-12-01", "2026-12-21");

  assert.deepEqual(consultas.instalaciones_salidas.llamadas.gte, ["fecha_fin", "2026-12-01T00:00:00-06:00"]);
  assert.deepEqual(consultas.instalaciones_salidas.llamadas.lt, ["fecha_fin", "2026-12-22T00:00:00-06:00"]);
  assert.equal(consultas.instalaciones_salidas.llamadas.lte, undefined);
  assert.equal(filas.length, 1);
  assert.equal(filas[0]?.id, 33);
  assert.equal(filas[0]?.fecha_fin, "2026-12-21T23:30:00-06:00");
});

test("ventas mantiene ventana semiabierta por creado_en en horario Guatemala", async () => {
  const consultas: Record<string, any> = {};
  const cliente = {
    from(tabla: string) {
      const consulta = crearConsulta({ data: [], error: null });
      consultas[tabla] = consulta;
      return consulta;
    },
    async rpc() {
      return { data: null, error: null };
    },
  };

  const adaptador = crearAdaptadorIngresosSupabase(cliente as any);
  await adaptador.ventas("2026-12-01", "2026-12-21");

  assert.deepEqual(consultas.libreria_ventas.llamadas.gte, ["creado_en", "2026-12-01T00:00:00-06:00"]);
  assert.deepEqual(consultas.libreria_ventas.llamadas.lt, ["creado_en", "2026-12-22T00:00:00-06:00"]);
});

test("adaptador consulta consumos de clientes por fecha y conserva la unidad contable", async () => {
  const consultas: Record<string, any> = {};
  const cliente = {
    from(tabla: string) {
      const consulta = crearConsulta({
        data: tabla === "consumos_clientes"
          ? [{ id: 8, cliente_id: 3, fecha: "2026-12-10", descripcion: "Copias", cantidad: 12, unidad: "fotocopias" }]
          : [],
        error: null,
      });
      consultas[tabla] = consulta;
      return consulta;
    },
    async rpc() { return { data: 55, error: null }; },
  };

  const adaptador = crearAdaptadorIngresosSupabase(cliente as any);
  const consumos = await adaptador.consumosClientes("2026-12-01", "2026-12-31");

  assert.deepEqual(consultas.consumos_clientes.llamadas.gte, ["fecha", "2026-12-01"]);
  assert.deepEqual(consultas.consumos_clientes.llamadas.lte, ["fecha", "2026-12-31"]);
  assert.deepEqual(consumos, [{
    id: 8,
    cliente_id: 3,
    fecha: "2026-12-10",
    descripcion: "Copias",
    cantidad: 12,
    unidad: "fotocopias",
  }]);
});


test("liquidaciones pagina m?s de 1000 filas y conserva el rango completo", async () => {
  const rangos: Array<[number, number]> = [];
  const cliente = {
    from(tabla: string) {
      assert.equal(tabla, "liquidaciones_clientes");
      const llamadas: Record<string, unknown[]> = {};
      const consulta: any = {
        select(columnas: string) { llamadas.select = [columnas]; return consulta; },
        gte(columna: string, valor: unknown) { llamadas.gte = [columna, valor]; return consulta; },
        lte(columna: string, valor: unknown) { llamadas.lte = [columna, valor]; return consulta; },
        order(columna: string, opciones?: { ascending?: boolean }) {
          llamadas.order = [...(llamadas.order ?? []), { columna, ascendente: opciones?.ascending ?? true }];
          return consulta;
        },
        range(desde: number, hasta: number) {
          llamadas.range = [desde, hasta];
          rangos.push([desde, hasta]);
          return consulta;
        },
        then: (resolve: (value: Respuesta) => unknown, reject: (reason: unknown) => unknown) => {
          const [desde] = (llamadas.range as [number, number]) ?? [0, 999];
          const total = 1005;
          const fin = Math.min(desde + 1000, total);
          const data = Array.from({ length: Math.max(0, fin - desde) }, (_, indice) => {
            const id = desde + indice + 1;
            return { id, fecha: "2026-12-15", monto: id === 1005 ? 25.5 : 1, descripcion: `Liq ${id}` };
          });
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
        llamadas,
      };
      (cliente as any).ultimaConsulta = consulta;
      return consulta;
    },
    async rpc() { return { data: null, error: null }; },
  };

  const adaptador = crearAdaptadorIngresosSupabase(cliente as any);
  const filas = await adaptador.liquidaciones("2026-12-01", "2026-12-31");

  assert.equal(filas.length, 1005);
  assert.equal(filas[0]?.id, 1);
  assert.equal(filas[1004]?.id, 1005);
  assert.equal(filas[1004]?.monto, 25.5);
  const total = filas.reduce((suma, fila) => suma + Number(fila.monto), 0);
  assert.equal(total, 1029.5);
  assert.deepEqual(rangos, [[0, 999], [1000, 1999]]);
  const llamadas = (cliente as any).ultimaConsulta.llamadas;
  assert.deepEqual(llamadas.gte, ["fecha", "2026-12-01"]);
  assert.deepEqual(llamadas.lte, ["fecha", "2026-12-31"]);
  assert.deepEqual(llamadas.order, [{ columna: "id", ascendente: true }]);
});

test("ventas y salidas paginan m?s de 1000 filas sin perder el l?mite superior del rango", async () => {
  const rangosPorTabla: Record<string, Array<[number, number]>> = { libreria_ventas: [], instalaciones_salidas: [] };
  const cliente = {
    from(tabla: string) {
      const llamadas: Record<string, unknown[]> = {};
      const consulta: any = {
        select(columnas: string) { llamadas.select = [columnas]; return consulta; },
        gte(columna: string, valor: unknown) { llamadas.gte = [columna, valor]; return consulta; },
        lt(columna: string, valor: unknown) { llamadas.lt = [columna, valor]; return consulta; },
        order(columna: string, opciones?: { ascending?: boolean }) {
          llamadas.order = [...(llamadas.order ?? []), { columna, ascendente: opciones?.ascending ?? true }];
          return consulta;
        },
        range(desde: number, hasta: number) {
          llamadas.range = [desde, hasta];
          rangosPorTabla[tabla].push([desde, hasta]);
          return consulta;
        },
        then: (resolve: (value: Respuesta) => unknown, reject: (reason: unknown) => unknown) => {
          const [desde] = (llamadas.range as [number, number]) ?? [0, 999];
          const total = 1201;
          const fin = Math.min(desde + 1000, total);
          const data = Array.from({ length: Math.max(0, fin - desde) }, (_, indice) => {
            const id = desde + indice + 1;
            if (tabla === "libreria_ventas") {
              return { id, numero: `V-${id}`, total: 1, estado: "activa", creado_en: "2026-12-20T10:00:00-06:00" };
            }
            return { id, numero: `OT-${id}`, fecha_fin: "2026-12-20T18:00:00-06:00", estado: "finalizada", cobrado: 2, invertido: 0, ganancia: 2 };
          });
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
        llamadas,
      };
      (cliente as any)[tabla] = consulta;
      return consulta;
    },
    async rpc() { return { data: null, error: null }; },
  };

  const adaptador = crearAdaptadorIngresosSupabase(cliente as any);
  const ventas = await adaptador.ventas("2026-12-01", "2026-12-31");
  const salidas = await adaptador.salidas("2026-12-01", "2026-12-31");

  assert.equal(ventas.length, 1201);
  assert.equal(salidas.length, 1201);
  assert.deepEqual(rangosPorTabla.libreria_ventas, [[0, 999], [1000, 1999]]);
  assert.deepEqual(rangosPorTabla.instalaciones_salidas, [[0, 999], [1000, 1999]]);
  assert.deepEqual((cliente as any).libreria_ventas.llamadas.gte, ["creado_en", "2026-12-01T00:00:00-06:00"]);
  assert.deepEqual((cliente as any).libreria_ventas.llamadas.lt, ["creado_en", "2027-01-01T00:00:00-06:00"]);
  assert.deepEqual((cliente as any).instalaciones_salidas.llamadas.gte, ["fecha_fin", "2026-12-01T00:00:00-06:00"]);
  assert.deepEqual((cliente as any).instalaciones_salidas.llamadas.lt, ["fecha_fin", "2027-01-01T00:00:00-06:00"]);
  assert.deepEqual((cliente as any).libreria_ventas.llamadas.order, [
    { columna: "creado_en", ascendente: true },
    { columna: "id", ascendente: true },
  ]);
});

test("registrar trata 23505 como idempotente y reutiliza el asiento existente", async () => {
  let registrarLlamadas = 0;
  const cliente = {
    from(tabla: string) {
      if (tabla === "finanzas_asientos") {
        return crearConsulta({ data: { id: 77, estado: "contabilizado" }, error: null });
      }
      return crearConsulta({ data: [], error: null });
    },
    async rpc(funcion: string) {
      if (funcion === "finanzas_registrar_asiento") {
        registrarLlamadas += 1;
        return { data: null, error: { message: "duplicate key", code: "23505" } };
      }
      return { data: null, error: null };
    },
  };

  const adaptador = crearAdaptadorIngresosSupabase(cliente as any);
  const id = await adaptador.registrar({
    origenModulo: "escuelas",
    origenBase: "escuelas:liquidacion:1",
    origenId: "escuelas:liquidacion:1:v1:abc",
    fecha: "2026-12-21",
    descripcion: "Cobro",
    monto: 10,
    moneda: "GTQ",
    tratamientoIva: "no-separable",
    version: 1,
    partidas: [
      { cuentaCodigo: "1.01", descripcion: "Cobro recibido", debe: 10, haber: 0 },
      { cuentaCodigo: "4.01", descripcion: "Cobro", debe: 0, haber: 10 },
    ],
  }, { "1.01": 101, "4.01": 401 });

  assert.equal(id, 77);
  assert.equal(registrarLlamadas, 1);
});


test("adaptador de costos de instalaciones registra cargo 5.01 y abono 1.01", async () => {
  let rpcArgs: any = null;
  const cliente = {
    from(tabla: string) {
      return crearConsulta({ data: [], error: null });
    },
    async rpc(funcion: string, args: any) {
      rpcArgs = { funcion, args };
      return { data: 901, error: null };
    },
  };

  const adaptador = crearAdaptadorCostosInstalacionesSupabase(cliente as any);
  const id = await adaptador.registrar({
    origenModulo: "instalacion",
    origenBase: "instalacion:costo-salida:33",
    origenId: "instalacion:costo-salida:33:v1:abc",
    fecha: "2026-12-21",
    descripcion: "Costo de instalaci?n OT-33",
    monto: 100,
    moneda: "GTQ",
    version: 1,
    partidas: [
      { cuentaCodigo: "5.01", descripcion: "Costo de instalaci?n OT-33", debe: 100, haber: 0 },
      { cuentaCodigo: "1.01", descripcion: "Pago de costo de instalaci?n", debe: 0, haber: 100 },
    ],
  }, { "1.01": 101, "5.01": 501 });

  assert.equal(id, 901);
  assert.equal(rpcArgs.funcion, "finanzas_registrar_asiento");
  assert.equal(rpcArgs.args.p_origen_modulo, "instalacion");
  assert.deepEqual(rpcArgs.args.p_partidas, [
    { cuenta_id: 501, descripcion: "Costo de instalaci?n OT-33", debe: 100, haber: 0 },
    { cuenta_id: 101, descripcion: "Pago de costo de instalaci?n", debe: 0, haber: 100 },
  ]);
});
