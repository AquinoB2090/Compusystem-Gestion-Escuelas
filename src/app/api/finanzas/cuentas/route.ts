import { NextResponse } from 'next/server';
import { autorizarFinanzas } from '@/lib/finanzasAcceso';

// Catálogo contable de Fase 1, solo lectura para administración activa.
export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_cuentas')
    .select('id,codigo,nombre,tipo,cuenta_padre_id,permite_movimientos,activa')
    .order('codigo');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ cuentas: data ?? [] });
}
