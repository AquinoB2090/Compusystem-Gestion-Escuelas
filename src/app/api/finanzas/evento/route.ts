import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { ejecutarEventoFinanzasServidor, idValido, moduloValido } from '@/lib/finanzasEventoServidor';

export async function POST(request: Request) {
  const session = await createClient();
  const cuerpo = await request.json().catch(() => null);
  const modulo = cuerpo?.modulo;
  const id = idValido(cuerpo?.id);
  if (!moduloValido(modulo) || id === null) {
    return NextResponse.json({ error: 'Evento de finanzas no v?lido.' }, { status: 400 });
  }

  // Solo se acepta (modulo,id). El monto/fecha se derivan en servidor desde BD.
  const resultado = await ejecutarEventoFinanzasServidor(session as any, modulo, id);
  if (!resultado.ok) {
    const status = resultado.status ?? 200;
    if (status >= 400) return NextResponse.json({ error: resultado.aviso }, { status });
    return NextResponse.json({ ok: false, aviso: resultado.aviso });
  }
  return NextResponse.json({ ok: true, aviso: null });
}
