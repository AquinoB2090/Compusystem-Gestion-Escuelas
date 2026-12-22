import { fechaActualGuatemala, sincronizarCostoInstalacionPorEvento, sincronizarIngresoPorEvento, type ModuloIngreso } from './finanzasIngresos';
import { crearAdaptadorCostosInstalacionesSupabase, crearAdaptadorIngresosSupabase, type ClienteSupabaseFinanzas } from './finanzasIngresosSupabase';

export type ResultadoEventoFinanzas = { ok: true; aviso: null } | { ok: false; aviso: string; status?: number };

const MODULOS: readonly ModuloIngreso[] = ['escuelas', 'libreria', 'instalacion'];

const mensajeDe = (error: unknown) => error instanceof Error ? error.message : 'error desconocido';

const aviso = (detalle: string, contexto: string): string => {
  const cerrado = /periodo|cerrad/i.test(detalle);
  const accion = cerrado
    ? 'Abra el periodo contable vigente y luego un administrador puede regularizar con la sincronización manual por rango.'
    : 'Un administrador puede regularizar con la sincronización manual por rango.';
  return `Aviso de Finanzas (pendiente de regularización): no se actualizó ${contexto} (${detalle}). La operación original se guardó; no se retrofechó ni se alteró el asiento original. ${accion}`;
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
  tipoEscuela?: 'consumo' | 'liquidacion';
};

export function moduloValido(valor: unknown): valor is ModuloIngreso {
  return typeof valor === 'string' && (MODULOS as readonly string[]).includes(valor);
}

export function idValido(valor: unknown): number | null {
  const id = Number(valor);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Ejecuta sincronización automática en servidor.
// - Autentica/autoriza por sesión (admin o ventas) y verifica acceso al registro origen por RLS.
// - No acepta importes del cliente; deriva todo desde BD usando la sesión autenticada.
// - Usa service role solo para las RPCs financieras de servidor, pasando el actor autenticado a
//   funciones restringidas a service_role. La lectura de origen siempre usa RLS de la sesión.
export async function ejecutarEventoFinanzasServidor(
  session: SesionLike,
  modulo: unknown,
  idEntrada: unknown,
  dependencias: DependenciasEventoFinanzas = {},
): Promise<ResultadoEventoFinanzas> {
  if (!moduloValido(modulo) || idValido(idEntrada) === null) return { ok: false, aviso: 'Evento de finanzas no válido.', status: 400 };
  if (dependencias.tipoEscuela === 'consumo' && modulo !== 'escuelas') {
    return { ok: false, aviso: 'El tipo de evento no corresponde al módulo de finanzas.', status: 400 };
  }
  const id = idValido(idEntrada) as number;
  const { data: { user } } = await session.auth.getUser();
  if (!user) return { ok: false, aviso: 'Inicia sesión para continuar.', status: 401 };

  const { data: perfil } = await (session as unknown as { from: (t: string) => { select: (c: string) => { eq: (c: string, v: unknown) => { eq: (c2: string, v2: unknown) => { maybeSingle: () => Promise<{ data: { rol?: string } | null; error: { message?: string } | null }> } } } } }).from('perfiles').select('rol').eq('id', user.id).eq('activo', true).maybeSingle();
  const rol = perfil?.rol;
  if (rol !== 'admin' && rol !== 'ventas') {
    return { ok: false, aviso: 'No tienes permiso para contabilizar movimientos.', status: 403 };
  }

  const tabla = modulo === 'escuelas'
    ? dependencias.tipoEscuela === 'consumo' ? 'consumos_clientes' : 'liquidaciones_clientes'
    : modulo === 'libreria' ? 'libreria_ventas' : 'instalaciones_salidas';
  const { data: fuente, error: errorFuente } = await (session as unknown as { from: (t: string) => { select: (c: string) => { eq: (c: string, v: unknown) => { maybeSingle: () => Promise<{ data: { id?: number } | null; error: { message?: string } | null }> } } } }).from(tabla).select('id').eq('id', id).maybeSingle();
  if (errorFuente) return { ok: false, aviso: errorFuente.message || 'No se pudo validar el registro origen.', status: 400 };
  // Para IDs inexistentes/no visibles solo admin puede disparar sincronización (caso de regularización/reversión huérfana).
  if (!fuente && rol !== 'admin') {
    return { ok: false, aviso: 'No se encontró el registro indicado.', status: 404 };
  }

  const db = dependencias.clienteFinanzas ?? session as unknown as ClienteSupabaseFinanzas;
  const opcionesEvento = dependencias.clienteFinanzas ? { actorId: user.id } : undefined;
  const avisos: string[] = [];
  const fechaReversion = dependencias.obtenerFechaReversion?.() ?? fechaActualGuatemala();
  try {
    await sincronizarIngresoPorEvento(crearAdaptadorIngresosSupabase(db, opcionesEvento), {
      modulo,
      id,
      fechaReversion,
      tipoEscuela: dependencias.tipoEscuela,
    });
  } catch (error) {
    avisos.push(aviso(mensajeDe(error), 'el asiento automático de ingreso'));
  }
  if (modulo === 'instalacion') {
    try {
      await sincronizarCostoInstalacionPorEvento(crearAdaptadorCostosInstalacionesSupabase(db, opcionesEvento), { id, fechaReversion });
    } catch (error) {
      avisos.push(aviso(mensajeDe(error), 'el asiento automático de costo de instalación'));
    }
  }

  return avisos.length > 0 ? { ok: false, aviso: avisos.join(' ') } : { ok: true, aviso: null };
}
