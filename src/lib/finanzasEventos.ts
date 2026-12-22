// Enganche de los puntos de escritura existentes con el servicio de ingresos de Fase 2.
// Nunca bloquea la operación originaria: si Finanzas falla, devuelve un aviso para regularizar.
import { fechaActualGuatemala, sincronizarIngresoPorEvento, type ModuloIngreso } from './finanzasIngresos';
import { crearAdaptadorIngresosSupabase, type ClienteSupabaseFinanzas } from './finanzasIngresosSupabase';

const mensajeDe = (error: unknown) => error instanceof Error ? error.message : 'error desconocido';

export async function notificarIngresoFinanzas(
  cliente: unknown,
  modulo: ModuloIngreso,
  id: number,
): Promise<string | null> {
  try {
    const adaptador = crearAdaptadorIngresosSupabase(cliente as ClienteSupabaseFinanzas);
    await sincronizarIngresoPorEvento(adaptador, {
      modulo,
      id,
      // Criterio conservador M1: no retrofechar ni alterar el asiento original.
      // La reversión se fecha hoy (Guatemala). Si no hay periodo abierto para hoy, la RPC rechaza
      // y la operación original no se bloquea: queda pendiente de regularización manual admin.
      fechaReversion: fechaActualGuatemala(),
    });
    return null;
  } catch (error) {
    const detalle = mensajeDe(error);
    const cerrado = /periodo|cerrad/i.test(detalle);
    const accion = cerrado
      ? 'Abra el periodo contable vigente y luego un administrador puede regularizar con la sincronización manual por rango.'
      : 'Un administrador puede regularizar con la sincronización manual por rango.';
    return `Aviso de Finanzas (pendiente de regularización): no se actualizó el asiento automático (${detalle}). La operación original se guardó; no se retrofechó ni se alteró el asiento original. ${accion}`;
  }
}
