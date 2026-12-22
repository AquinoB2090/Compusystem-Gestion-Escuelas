// Enganche de los puntos de escritura existentes con el servicio de ingresos de Fase 2.
// Nunca bloquea la operaci?n originaria: si Finanzas falla, devuelve un aviso para regularizar.
import { fechaActualGuatemala, sincronizarCostoInstalacionPorEvento, sincronizarIngresoPorEvento, type ModuloIngreso } from './finanzasIngresos';
import { crearAdaptadorCostosInstalacionesSupabase, crearAdaptadorIngresosSupabase, type ClienteSupabaseFinanzas } from './finanzasIngresosSupabase';

const mensajeDe = (error: unknown) => error instanceof Error ? error.message : 'error desconocido';

const aviso = (detalle: string, contexto: string): string => {
  const cerrado = /periodo|cerrad/i.test(detalle);
  const accion = cerrado
    ? 'Abra el periodo contable vigente y luego un administrador puede regularizar con la sincronizaci?n manual por rango.'
    : 'Un administrador puede regularizar con la sincronizaci?n manual por rango.';
  return `Aviso de Finanzas (pendiente de regularizaci?n): no se actualiz? ${contexto} (${detalle}). La operaci?n original se guard?; no se retrofech? ni se alter? el asiento original. ${accion}`;
};

export async function notificarIngresoFinanzas(
  cliente: unknown,
  modulo: ModuloIngreso,
  id: number,
): Promise<string | null> {
  const avisos: string[] = [];
  const supabase = cliente as ClienteSupabaseFinanzas;
  const fechaReversion = fechaActualGuatemala();
  try {
    const adaptador = crearAdaptadorIngresosSupabase(supabase);
    await sincronizarIngresoPorEvento(adaptador, {
      modulo,
      id,
      // Criterio conservador M1: no retrofechar ni alterar el asiento original.
      // La reversi?n se fecha hoy (Guatemala). Si no hay periodo abierto para hoy, la RPC rechaza
      // y la operaci?n original no se bloquea: queda pendiente de regularizaci?n manual admin.
      fechaReversion,
    });
  } catch (error) {
    avisos.push(aviso(mensajeDe(error), 'el asiento autom?tico de ingreso'));
  }

  if (modulo === 'instalacion') {
    try {
      const adaptadorCostos = crearAdaptadorCostosInstalacionesSupabase(supabase);
      await sincronizarCostoInstalacionPorEvento(adaptadorCostos, { id, fechaReversion });
    } catch (error) {
      avisos.push(aviso(mensajeDe(error), 'el asiento autom?tico de costo de instalaci?n'));
    }
  }

  return avisos.length > 0 ? avisos.join(' ') : null;
}
