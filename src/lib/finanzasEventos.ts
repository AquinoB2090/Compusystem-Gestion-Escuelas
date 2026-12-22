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
      // La reversión se fecha hoy (Guatemala). Si el periodo actual está cerrado, la RPC rechaza
      // y la operación original no se bloquea: queda pendiente de regularización manual admin.
      fechaReversion: fechaActualGuatemala(),
    });
    return null;
  } catch (error) {
    return `Aviso de Finanzas (pendiente de regularización): no se actualizó el asiento automático (${mensajeDe(error)}). La operación original se guardó; un administrador puede regularizar con la sincronización manual por rango.`;
  }
}
