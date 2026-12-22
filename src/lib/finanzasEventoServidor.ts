import { fechaActualGuatemala, sincronizarCostoInstalacionPorEvento, sincronizarIngresoPorEvento, type ModuloIngreso } from './finanzasIngresos';
import { crearAdaptadorCostosInstalacionesSupabase, crearAdaptadorIngresosSupabase, type ClienteSupabaseFinanzas } from './finanzasIngresosSupabase';

export type ResultadoEventoFinanzas = { ok: true; aviso: null } | { ok: false; aviso: string; status?: number };

const MODULOS: readonly ModuloIngreso[] = ['escuelas', 'libreria', 'instalacion'];

const mensajeDe = (error: unknown) => error instanceof Error ? error.message : 'error desconocido';

const aviso = (detalle: string, contexto: string): string => {
  const cerrado = /periodo|cerrad/i.test(detalle);
  const accion = cerrado
    ? 'Abra el periodo contable vigente y luego un administrador puede regularizar con la sincronizaci?n manual por rango.'
    : 'Un administrador puede regularizar con la sincronizaci?n manual por rango.';
  return `Aviso de Finanzas (pendiente de regularizaci?n): no se actualiz? ${contexto} (${detalle}). La operaci?n original se guard?; no se retrofech? ni se alter? el asiento original. ${accion}`;
};

export type SesionLike = {
  auth: { getUser(): Promise<{ data: { user: { id: string } | null } }> };
  from(tabla: string): {
    select(cols: string): {
      eq(col: string, value: unknown): {
        eq(col2: string, value2: unknown): { maybeSingle(): Promise<{ data: unknown; error: { message?: string } | null }> };
        maybeSingle(): Promise<{ data: unknown; error: { message?: string } | null }>;
      };
    };
  };
};

export type DependenciasEventoFinanzas = {
  obtenerFechaReversion?: () => string;
  clienteFinanzas?: ClienteSupabaseFinanzas;
};

export function moduloValido(valor: unknown): valor is ModuloIngreso {
  return typeof valor === 'string' && (MODULOS as readonly string[]).includes(valor);
}

export function idValido(valor: unknown): number | null {
  const id = Number(valor);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Ejecuta sincronizaci?n autom?tica en servidor.
// - Autentica/autoriza por sesi?n (admin o ventas) y verifica acceso al registro origen por RLS.
// - No acepta importes del cliente; deriva todo desde BD usando la sesi?n autenticada.
// - Usa service role solo para las RPCs financieras de servidor, pasando el actor autenticado a
//   funciones restringidas a service_role. La lectura de origen siempre usa RLS de la sesi?n.
export async function ejecutarEventoFinanzasServidor(
  session: SesionLike,
  modulo: unknown,
  idEntrada: unknown,
  dependencias: DependenciasEventoFinanzas = {},
): Promise<ResultadoEventoFinanzas> {
  if (!moduloValido(modulo) || idValido(idEntrada) === null) return { ok: false, aviso: 'Evento de finanzas no v?lido.', status: 400 };
  const id = idValido(idEntrada) as number;
  const { data: { user } } = await session.auth.getUser();
  if (!user) return { ok: false, aviso: 'Inicia sesi?n para continuar.', status: 401 };

  const { data: perfil } = await (session as unknown as { from: (t: string) => { select: (c: string) => { eq: (c: string, v: unknown) => { eq: (c2: string, v2: unknown) => { maybeSingle: () => Promise<{ data: { rol?: string } | null; error: { message?: string } | null }> } } } } }).from('perfiles').select('rol').eq('id', user.id).eq('activo', true).maybeSingle();
  const rol = perfil?.rol;
  if (rol !== 'admin' && rol !== 'ventas') {
    return { ok: false, aviso: 'No tienes permiso para contabilizar movimientos.', status: 403 };
  }

  const tabla = modulo === 'escuelas' ? 'liquidaciones_clientes' : modulo === 'libreria' ? 'libreria_ventas' : 'instalaciones_salidas';
  const { data: fuente, error: errorFuente } = await (session as unknown as { from: (t: string) => { select: (c: string) => { eq: (c: string, v: unknown) => { maybeSingle: () => Promise<{ data: { id?: number } | null; error: { message?: string } | null }> } } } }).from(tabla).select('id').eq('id', id).maybeSingle();
  if (errorFuente) return { ok: false, aviso: errorFuente.message || 'No se pudo validar el registro origen.', status: 400 };
  // Para IDs inexistentes/no visibles solo admin puede disparar sincronizaci?n (caso de regularizaci?n/reversi?n hu?rfana).
  if (!fuente && rol !== 'admin') {
    return { ok: false, aviso: 'No se encontr? el registro indicado.', status: 404 };
  }

  const db = dependencias.clienteFinanzas ?? session as unknown as ClienteSupabaseFinanzas;
  const opcionesEvento = dependencias.clienteFinanzas ? { actorId: user.id } : undefined;
  const avisos: string[] = [];
  const fechaReversion = dependencias.obtenerFechaReversion?.() ?? fechaActualGuatemala();
  try {
    await sincronizarIngresoPorEvento(crearAdaptadorIngresosSupabase(db, opcionesEvento), { modulo, id, fechaReversion });
  } catch (error) {
    avisos.push(aviso(mensajeDe(error), 'el asiento autom?tico de ingreso'));
  }
  if (modulo === 'instalacion') {
    try {
      await sincronizarCostoInstalacionPorEvento(crearAdaptadorCostosInstalacionesSupabase(db, opcionesEvento), { id, fechaReversion });
    } catch (error) {
      avisos.push(aviso(mensajeDe(error), 'el asiento autom?tico de costo de instalaci?n'));
    }
  }

  return avisos.length > 0 ? { ok: false, aviso: avisos.join(' ') } : { ok: true, aviso: null };
}
