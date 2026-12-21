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
      fechaReversion: fechaActualGuatemala(),
    });
    return null;
  } catch (error) {
    return `Finanzas no pudo actualizar el asiento (${mensajeDe(error)}). Regulariza con la sincronización manual por rango.`;
  }
}
