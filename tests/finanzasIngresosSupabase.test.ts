import assert from "node:assert/strict";
import test from "node:test";
import { crearAdaptadorIngresosSupabase } from "../src/lib/finanzasIngresosSupabase";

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
