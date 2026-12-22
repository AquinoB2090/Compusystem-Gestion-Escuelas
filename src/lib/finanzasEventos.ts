// Enganche de cliente para eventos de Finanzas.
// Llama al endpoint de servidor (que usa clave de servicio tras validar sesión/RLS).
// Nunca bloquea la operación originaria: si falla, devuelve aviso para regularizar.
import type { ModuloIngreso } from './finanzasIngresos';

const mensajeDe = (error: unknown) => error instanceof Error ? error.message : 'error desconocido';

export async function notificarIngresoFinanzas(
  _cliente: unknown,
  modulo: ModuloIngreso,
  id: number,
): Promise<string | null> {
  return notificarEventoFinanzas({ modulo, id });
}

export async function notificarConsumoClienteFinanzas(_cliente: unknown, id: number): Promise<string | null> {
  return notificarEventoFinanzas({ modulo: 'escuelas', id, tipo: 'consumo' });
}

async function notificarEventoFinanzas(evento: { modulo: ModuloIngreso; id: number; tipo?: 'consumo' }): Promise<string | null> {
  try {
    const respuesta = await fetch('/api/finanzas/evento', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(evento),
    });
    const cuerpo = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      const detalle = cuerpo?.error || `HTTP ${respuesta.status}`;
      return `Aviso de Finanzas (pendiente de regularización): no se actualizó el asiento automático (${detalle}). La operación original se guardó. Un administrador puede regularizar con la sincronización manual por rango.`;
    }
    return typeof cuerpo?.aviso === 'string' && cuerpo.aviso ? cuerpo.aviso : null;
  } catch (error) {
    return `Aviso de Finanzas (pendiente de regularización): no se actualizó el asiento automático (${mensajeDe(error)}). La operación original se guardó. Un administrador puede regularizar con la sincronización manual por rango.`;
  }
}
