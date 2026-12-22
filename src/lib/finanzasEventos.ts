// Enganche de cliente para eventos de Finanzas.
// Llama al endpoint de servidor (que usa clave de servicio tras validar sesi?n/RLS).
// Nunca bloquea la operaci?n originaria: si falla, devuelve aviso para regularizar.
import type { ModuloIngreso } from './finanzasIngresos';

const mensajeDe = (error: unknown) => error instanceof Error ? error.message : 'error desconocido';

export async function notificarIngresoFinanzas(
  _cliente: unknown,
  modulo: ModuloIngreso,
  id: number,
): Promise<string | null> {
  try {
    const respuesta = await fetch('/api/finanzas/evento', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modulo, id }),
    });
    const cuerpo = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      const detalle = cuerpo?.error || `HTTP ${respuesta.status}`;
      return `Aviso de Finanzas (pendiente de regularizaci?n): no se actualiz? el asiento autom?tico (${detalle}). La operaci?n original se guard?. Un administrador puede regularizar con la sincronizaci?n manual por rango.`;
    }
    return typeof cuerpo?.aviso === 'string' && cuerpo.aviso ? cuerpo.aviso : null;
  } catch (error) {
    return `Aviso de Finanzas (pendiente de regularizaci?n): no se actualiz? el asiento autom?tico (${mensajeDe(error)}). La operaci?n original se guard?. Un administrador puede regularizar con la sincronizaci?n manual por rango.`;
  }
}
