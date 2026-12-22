import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { ejecutarEventoFinanzasServidor, idValido, moduloValido, type SesionLike } from '@/lib/finanzasEventoServidor';
import type { ClienteSupabaseFinanzas } from '@/lib/finanzasIngresosSupabase';

export async function POST(request: Request) {
  const session = await createClient();
  const cuerpo = await request.json().catch(() => null);
  const modulo = cuerpo?.modulo;
  const id = idValido(cuerpo?.id);
  const tipoEscuela = cuerpo?.tipo;
  if (
    !moduloValido(modulo)
    || id === null
    || (tipoEscuela !== undefined && tipoEscuela !== 'consumo' && tipoEscuela !== 'liquidacion')
    || (tipoEscuela !== undefined && modulo !== 'escuelas')
  ) {
    return NextResponse.json({ error: 'Evento de finanzas no v?lido.' }, { status: 400 });
  }

  // El monto y la fecha se derivan en servidor desde BD.
  const clienteFinanzas = createServiceRoleClient();
  const dependencias = {
    ...(clienteFinanzas ? { clienteFinanzas: clienteFinanzas as unknown as ClienteSupabaseFinanzas } : {}),
    ...(tipoEscuela ? { tipoEscuela } : {}),
  };
  const resultado = await ejecutarEventoFinanzasServidor(session as unknown as SesionLike, modulo, id, dependencias);
  if (!resultado.ok) {
    const status = resultado.status ?? 200;
    if (status >= 400) return NextResponse.json({ error: resultado.aviso }, { status });
    return NextResponse.json({ ok: false, aviso: resultado.aviso });
  }
  return NextResponse.json({ ok: true, aviso: null });
}
