import test from 'node:test';
import assert from 'node:assert/strict';
import { ejecutarEventoFinanzasServidor } from '../src/lib/finanzasEventoServidor';

type Fila = Record<string, unknown>;
type Respuesta<T> = { data: T | null; error: { message: string; code?: string } | null };
const respuesta = <T,>(data: T | null, error: { message: string; code?: string } | null = null): Respuesta<T> => ({ data, error });

function crearSesion(opts: {
  userId?: string | null;
  rol?: string | null;
  fuenteExiste?: boolean;
  fuenteError?: string | null;
  venta?: Fila | null;
  asientos?: Fila[];
  rpcImpl?: (funcion: string, args: Record<string, unknown>) => Promise<Respuesta<unknown>>;
  rpcCalls?: Array<{ funcion: string; args: Record<string, unknown> }>;
}) {
  return {
    auth: { getUser: async () => ({ data: { user: opts.userId === null ? null : { id: opts.userId ?? 'u1' } } }) },
    from(tabla: string) {
      return {
        select() {
          const filtros: Record<string, unknown> = {};
          const q: any = {
            eq(col: string, val: unknown) { filtros[col] = val; return q; },
            in(col: string, vals: unknown[]) { filtros['__in_'+col] = vals; return q; },
            gte() { return q; },
            lte() { return q; },
            lt() { return q; },
            order() { return q; },
            range() { return q; },
            async maybeSingle() {
              if (tabla === 'perfiles') return { data: opts.rol ? { rol: opts.rol } : null, error: null };
              if (tabla === 'consumos_clientes' || tabla === 'liquidaciones_clientes' || tabla === 'libreria_ventas' || tabla === 'instalaciones_salidas') {
                if (opts.fuenteError) return { data: null, error: { message: opts.fuenteError } };
                if (opts.fuenteExiste === false) return { data: null, error: null };
                if (tabla === 'consumos_clientes' && opts.venta) return { data: opts.venta, error: null };
                if (tabla === 'libreria_ventas' && opts.venta) return { data: opts.venta, error: null };
                if (tabla === 'liquidaciones_clientes' && opts.venta) return { data: opts.venta, error: null };
                if (tabla === 'instalaciones_salidas' && opts.venta) return { data: opts.venta, error: null };
                return { data: { id: filtros.id ?? 1 }, error: null };
              }
              if (tabla === 'finanzas_cuentas') return { data: { id: filtros.codigo === '1.01' ? 10 : 40 }, error: null };
              if (tabla === 'finanzas_asientos') {
                const filas = (opts.asientos ?? []).filter((a) => a.origen_modulo === filtros.origen_modulo && a.origen_id === filtros.origen_id && a.estado === filtros.estado);
                return { data: filas[0] ?? null, error: null };
              }
              return { data: null, error: null };
            },
            async single() { return await q.maybeSingle(); },
            then(onf: any, onr: any) {
              // consultas de listado (cuentas/asientos por rango) devuelven {data,error}
              const resolver = async () => {
                if (tabla === 'finanzas_cuentas') {
                  const codigos = (filtros['__in_codigo'] as string[] | undefined) ?? [];
                  const mapa: Record<string, number> = { '1.01': 10, '1.02': 20, '4.01': 40, '5.01': 50 };
                  return { data: codigos.map((c) => ({ codigo: c, id: mapa[c] ?? 99 })), error: null };
                }
                if (tabla === 'finanzas_asientos') {
                  const filas = (opts.asientos ?? []).filter((a) => {
                    if (filtros.origen_modulo && a.origen_modulo !== filtros.origen_modulo) return false;
                    if (filtros.estado && a.estado !== filtros.estado) return false;
                    const pref = filtros['__like_origen_id'] as string | undefined;
                    if (pref && !String(a.origen_id).startsWith(pref)) return false;
                    const orig = filtros.origen_id as string | undefined;
                    if (orig && a.origen_id !== orig) return false;
                    return true;
                  });
                  return { data: filas, error: null };
                }
                return { data: [], error: null };
              };
              return resolver().then(onf, onr);
            },
          };
          // soporte like para listado de asientos por origen
          const originalEq = q.eq.bind(q);
          q.like = (col: string, val: string) => { filtros['__like_'+col] = String(val).replace(/%$/, ''); return q; };
          q.eq = (col: string, val: unknown) => originalEq(col, val);
          return q;
        },
      };
    },
    async rpc(funcion: string, args?: Record<string, unknown>) {
      opts.rpcCalls?.push({ funcion, args: args ?? {} });
      if (opts.rpcImpl) return await opts.rpcImpl(funcion, args ?? {});
      if (funcion === 'finanzas_registrar_asiento' || funcion === 'finanzas_registrar_asiento_evento') return respuesta(77);
      if (funcion === 'finanzas_revertir_asiento' || funcion === 'finanzas_revertir_asiento_evento') return respuesta(88);
      return respuesta(null);
    },
  };
}

test('consumo de cliente valida el origen y registra saldo por cobrar contra ingresos', async () => {
  const rpcCalls: Array<{ funcion: string; args: Record<string, unknown> }> = [];
  const consumo = {
    id: 41,
    cliente_id: 7,
    fecha: '2026-06-10',
    descripcion: 'Fotocopias',
    cantidad: 20,
    unidad: 'fotocopias',
  };
  const session = crearSesion({ rol: 'admin', fuenteExiste: true, venta: consumo, asientos: [], rpcCalls });
  const service = crearSesion({ rol: null, fuenteExiste: true, venta: consumo, asientos: [], rpcCalls });
  const resultado = await ejecutarEventoFinanzasServidor(
    session as any,
    'escuelas',
    41,
    { clienteFinanzas: service as any, tipoEscuela: 'consumo', obtenerFechaReversion: () => '2026-06-11' },
  );

  assert.deepEqual(resultado, { ok: true, aviso: null });
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].funcion, 'finanzas_registrar_asiento_evento');
  assert.equal(rpcCalls[0].args.p_origen_modulo, 'escuelas');
  assert.match(String(rpcCalls[0].args.p_origen_id), /^escuelas:consumo:41:v1:/);
  assert.deepEqual(
    (rpcCalls[0].args.p_partidas as Array<{ cuenta_id: number; debe: number; haber: number }>).map((partida) => [
      partida.cuenta_id,
      partida.debe,
      partida.haber,
    ]),
    [[20, 5, 0], [40, 0, 5]],
  );
});

test('rechaza usuario no autenticado', async () => {
  const r = await ejecutarEventoFinanzasServidor(crearSesion({ userId: null, rol: 'ventas' }) as any, 'libreria', 1);
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('rechaza rol no autorizado', async () => {
  const r = await ejecutarEventoFinanzasServidor(crearSesion({ rol: 'tecnico' }) as any, 'libreria', 1);
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('rechaza evento invalido sin consultar BD', async () => {
  const r = await ejecutarEventoFinanzasServidor(crearSesion({ rol: 'ventas' }) as any, 'otro' as any, 1);
  assert.equal(r.ok, false);
  assert.equal(r.status, 400);
});

test('ventas no puede disparar ID inexistente/no visible (anti abuso)', async () => {
  const r = await ejecutarEventoFinanzasServidor(crearSesion({ rol: 'ventas', fuenteExiste: false }) as any, 'libreria', 999);
  assert.equal(r.ok, false);
  assert.equal(r.status, 404);
});

test('ventas autorizado registra ingreso de librer?a usando sesion y sin monto del cliente', async () => {
  const rpcCalls: Array<{ funcion: string; args: Record<string, unknown> }> = [];
  const r = await ejecutarEventoFinanzasServidor(
    crearSesion({ rol: 'ventas', fuenteExiste: true, venta: { id: 15, numero: 8, total: 125.5, estado: 'activa', creado_en: '2026-06-10T15:00:00.000Z' }, asientos: [], rpcCalls }) as any,
    'libreria',
    15,
    { obtenerFechaReversion: () => '2026-06-11' },
  );
  assert.deepEqual(r, { ok: true, aviso: null });
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].funcion, 'finanzas_registrar_asiento');
  assert.equal(rpcCalls[0].args.p_origen_modulo, 'libreria');
  assert.match(String(rpcCalls[0].args.p_origen_id), /^libreria:venta:15:v1:/);
  const partidas = rpcCalls[0].args.p_partidas as Array<{ debe: number; haber: number }>;
  // monto derivado de BD (125.5), no aceptado del cliente
  assert.deepEqual(partidas.map((p) => [p.debe, p.haber]), [[125.5, 0], [0, 125.5]]);
});

test('el evento usa RPC de servidor restringida y conserva el actor validado por sesi?n', async () => {
  const sessionCalls: Array<{ funcion: string; args: Record<string, unknown> }> = [];
  const serviceCalls: Array<{ funcion: string; args: Record<string, unknown> }> = [];
  const session = crearSesion({ rol: 'ventas', fuenteExiste: true, venta: { id: 15, numero: 8, total: 125.5, estado: 'activa', creado_en: '2026-06-10T15:00:00.000Z' }, asientos: [], rpcCalls: sessionCalls });
  const service = crearSesion({ rol: null, fuenteExiste: true, venta: { id: 15, numero: 8, total: 125.5, estado: 'activa', creado_en: '2026-06-10T15:00:00.000Z' }, asientos: [], rpcCalls: serviceCalls });
  const r = await ejecutarEventoFinanzasServidor(session as any, 'libreria', 15, { clienteFinanzas: service as any });
  assert.deepEqual(r, { ok: true, aviso: null });
  assert.equal(sessionCalls.length, 0);
  assert.equal(serviceCalls[0].funcion, 'finanzas_registrar_asiento_evento');
  assert.equal(serviceCalls[0].args.p_actor_id, 'u1');
});

test('venta anulada dispara reversion (no registra ingreso nuevo)', async () => {
  const sessionCalls: Array<{ funcion: string; args: Record<string, unknown> }> = [];
  const rpcCalls: Array<{ funcion: string; args: Record<string, unknown> }> = [];
  const session = crearSesion({
    rol: 'ventas', fuenteExiste: true,
    venta: { id: 15, numero: 8, total: 125.5, estado: 'anulada', creado_en: '2026-06-10T15:00:00.000Z' },
    asientos: [{ id: 77, fecha: '2026-06-10', descripcion: 'Venta', origen_modulo: 'libreria', origen_id: 'libreria:venta:15', estado: 'contabilizado' }],
    rpcCalls: sessionCalls,
  });
  const service = crearSesion({
    rol: null, fuenteExiste: true,
    venta: { id: 15, numero: 8, total: 125.5, estado: 'anulada', creado_en: '2026-06-10T15:00:00.000Z' },
    asientos: [{ id: 77, fecha: '2026-06-10', descripcion: 'Venta', origen_modulo: 'libreria', origen_id: 'libreria:venta:15', estado: 'contabilizado' }],
    rpcCalls,
  });
  const r = await ejecutarEventoFinanzasServidor(
    session as any,
    'libreria',
    15,
    { obtenerFechaReversion: () => '2026-06-11', clienteFinanzas: service as any },
  );
  assert.deepEqual(r, { ok: true, aviso: null });
  assert.equal(sessionCalls.length, 0);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].funcion, 'finanzas_revertir_asiento_evento');
  assert.equal(rpcCalls[0].args.p_actor_id, 'u1');
  assert.equal(rpcCalls[0].args.p_asiento_id, 77);
});

test('si RPC falla por privilegios devuelve aviso no bloqueante para regularizacion', async () => {
  const r = await ejecutarEventoFinanzasServidor(
    crearSesion({
      rol: 'ventas', fuenteExiste: true,
      venta: { id: 15, numero: 8, total: 125.5, estado: 'activa', creado_en: '2026-06-10T15:00:00.000Z' },
      asientos: [],
      rpcImpl: async () => ({ data: null, error: { message: 'Solo administraci?n puede registrar asientos' } }),
    }) as any,
    'libreria',
    15,
  );
  assert.equal(r.ok, false);
  assert.match(r.aviso, /pendiente de regulariz/i);
  assert.match(r.aviso, /registrar asientos/i);
});
