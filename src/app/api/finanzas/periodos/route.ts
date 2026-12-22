import { NextResponse } from 'next/server';
import { autorizarFinanzas, idFin, textoFin } from '@/lib/finanzasAcceso';
import { esISODate } from '@/lib/finanzasIngresos';

// Apertura y cierre de periodos contables usando las RPC de Fase 1.
export async function POST(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const accion = textoFin(cuerpo?.accion, 20);

  if (accion === 'abrir') {
    const tipo = textoFin(cuerpo?.tipo, 20);
    const inicio = cuerpo?.fecha_inicio;
    const fin = cuerpo?.fecha_fin;
    if ((tipo !== 'mensual' && tipo !== 'anual') || !esISODate(inicio) || !esISODate(fin) || inicio > fin) {
      return NextResponse.json({ error: 'Indica tipo y rango de fechas válidos para el periodo.' }, { status: 400 });
    }
    const { data, error } = await acceso.session.rpc('finanzas_abrir_periodo', {
      p_tipo: tipo,
      p_fecha_inicio: inicio,
      p_fecha_fin: fin,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ periodo_id: idFin(data) });
  }

  if (accion === 'cerrar') {
    const periodoId = idFin(cuerpo?.periodo_id);
    if (periodoId === null) return NextResponse.json({ error: 'Selecciona el periodo a cerrar.' }, { status: 400 });
    const { error } = await acceso.session.rpc('finanzas_cerrar_periodo', { p_periodo_id: periodoId });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'Acción de periodo no reconocida.' }, { status: 400 });
}
