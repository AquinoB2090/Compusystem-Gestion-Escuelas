import { NextResponse } from 'next/server';
import { autorizarFinanzas, porcentajeFin } from '@/lib/finanzasAcceso';
import { PORCENTAJE_AHORRO_OBLIGATORIO } from '@/lib/finanzasReportes';

export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_configuracion')
    .select('porcentaje_ahorro,marco_contable,moneda,actualizado_en')
    .eq('id', true).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({
    configuracion: {
      ...(data ?? { marco_contable: 'NIIF para las PYMES', moneda: 'GTQ' }),
      porcentaje_ahorro: PORCENTAJE_AHORRO_OBLIGATORIO,
    },
  });
}

export async function PATCH(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const porcentaje = porcentajeFin(cuerpo?.porcentaje_ahorro);
  if (porcentaje !== PORCENTAJE_AHORRO_OBLIGATORIO) {
    return NextResponse.json({ error: 'El porcentaje de ahorro es obligatorio y fijo en 10%.' }, { status: 400 });
  }
  const { error } = await acceso.admin.from('finanzas_configuracion')
    .update({ porcentaje_ahorro: PORCENTAJE_AHORRO_OBLIGATORIO, actualizado_por: acceso.userId, actualizado_en: new Date().toISOString() })
    .eq('id', true);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ porcentaje_ahorro: PORCENTAJE_AHORRO_OBLIGATORIO });
}
