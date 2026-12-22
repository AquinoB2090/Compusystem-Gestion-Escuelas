import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { fechaActualGuatemala, sincronizarCostosInstalacionesPorRango, sincronizarIngresosPorRango, validarRango } from '@/lib/finanzasIngresos';
import { crearAdaptadorCostosInstalacionesSupabase, crearAdaptadorIngresosSupabase, type ClienteSupabaseFinanzas } from '@/lib/finanzasIngresosSupabase';

// Sincronización manual por rango. Sin interfaz de Fase 3 y sin SQL externo a las RPC de Fase 1.
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Inicia sesión para continuar.' }, { status: 401 });

  const { data: perfil } = await supabase
    .from('perfiles')
    .select('rol')
    .eq('id', user.id)
    .eq('activo', true)
    .maybeSingle();
  if (perfil?.rol !== 'admin') {
    return NextResponse.json({ error: 'Solo administración puede sincronizar Finanzas.' }, { status: 403 });
  }

  const cuerpo = await request.json().catch(() => null);
  const desde = cuerpo?.desde;
  const hasta = cuerpo?.hasta;
  const errorRango = validarRango(desde, hasta);
  if (errorRango) return NextResponse.json({ error: errorRango }, { status: 400 });

  try {
    const cliente = supabase as unknown as ClienteSupabaseFinanzas;
    const adaptador = crearAdaptadorIngresosSupabase(cliente);
    const adaptadorCostos = crearAdaptadorCostosInstalacionesSupabase(cliente);
    // Criterio conservador M1: no retrofechar ni alterar el asiento original.
    // La reversi?n se fecha hoy (Guatemala, periodo vigente). Si no hay periodo abierto para hoy,
    // la RPC rechaza sin mutar nada y se devuelve mensaje operativo para abrir periodo vigente.
    const fechaReversion = fechaActualGuatemala();
    const resultado = await sincronizarIngresosPorRango(adaptador, {
      desde,
      hasta,
      fechaReversion,
    });
    const costos = await sincronizarCostosInstalacionesPorRango(adaptadorCostos, {
      desde,
      hasta,
      fechaReversion,
    });
    return NextResponse.json({ resultado, costos });
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : 'No se pudo sincronizar los ingresos.';
    const cerrado = /periodo|cerrad/i.test(mensaje);
    const detalle = cerrado
      ? `${mensaje} Abra el periodo contable vigente antes de sincronizar/revertir y vuelva a ejecutar la sincronización.`
      : mensaje;
    return NextResponse.json({ error: detalle }, { status: 500 });
  }
}
