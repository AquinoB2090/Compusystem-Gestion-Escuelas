import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { sincronizarIngresosPorRango, validarRango } from '@/lib/finanzasIngresos';
import { crearAdaptadorIngresosSupabase, type ClienteSupabaseFinanzas } from '@/lib/finanzasIngresosSupabase';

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
    const adaptador = crearAdaptadorIngresosSupabase(supabase as unknown as ClienteSupabaseFinanzas);
    // La reversión se fecha en `hasta` para mantenerse dentro del rango/periodo sincronizado.
    // Si el periodo de `hasta` está cerrado, la RPC rechaza la operación y no se modifica nada.
    const resultado = await sincronizarIngresosPorRango(adaptador, {
      desde,
      hasta,
      fechaReversion: hasta,
    });
    return NextResponse.json({ resultado });
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : 'No se pudo sincronizar los ingresos.';
    return NextResponse.json({ error: mensaje }, { status: 500 });
  }
}
