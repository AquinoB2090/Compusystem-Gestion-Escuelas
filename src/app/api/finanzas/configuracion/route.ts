import { NextResponse } from 'next/server';
import { autorizarFinanzas, porcentajeFin } from '@/lib/finanzasAcceso';

// Configuración de Finanzas: porcentaje de ahorro sobre la utilidad neta.
export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_configuracion')
    .select('porcentaje_ahorro,marco_contable,moneda,actualizado_en')
    .eq('id', true).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ configuracion: data ?? { porcentaje_ahorro: 20, marco_contable: 'NIIF para las PYMES', moneda: 'GTQ' } });
}

export async function PATCH(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const porcentaje = porcentajeFin(cuerpo?.porcentaje_ahorro);
  if (porcentaje === null) {
    return NextResponse.json({ error: 'El porcentaje de ahorro debe estar entre 0 y 100.' }, { status: 400 });
  }
  const { error } = await acceso.admin.from('finanzas_configuracion')
    .update({ porcentaje_ahorro: porcentaje, actualizado_por: acceso.userId, actualizado_en: new Date().toISOString() })
    .eq('id', true);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ porcentaje_ahorro: porcentaje });
}
