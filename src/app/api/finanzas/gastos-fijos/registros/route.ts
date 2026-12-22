import { NextResponse } from 'next/server';
import { autorizarFinanzas, idFin, montoFin } from '@/lib/finanzasAcceso';
import { esISODate } from '@/lib/finanzasIngresos';
import { periodoGastoFijo } from '@/lib/finanzasGastosFijos';

function relacion(valor: unknown): Record<string, unknown> | null {
  const fila = Array.isArray(valor) ? valor[0] : valor;
  return fila && typeof fila === 'object' ? fila as Record<string, unknown> : null;
}

export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_gastos_fijos_registros')
    .select('id,gasto_fijo_id,fecha,periodo,monto,asiento_id,creado_en,finanzas_gastos_fijos(descripcion,periodicidad)')
    .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const registros = (data ?? []).map((fila) => {
    const gasto = relacion(fila.finanzas_gastos_fijos);
    return {
      id: fila.id,
      gasto_fijo_id: fila.gasto_fijo_id,
      fecha: fila.fecha,
      periodo: fila.periodo,
      monto: fila.monto,
      asiento_id: fila.asiento_id,
      creado_en: fila.creado_en,
      gasto_descripcion: String(gasto?.descripcion ?? ''),
      periodicidad: String(gasto?.periodicidad ?? ''),
    };
  });
  return NextResponse.json({ registros });
}

export async function POST(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const gastoFijoId = idFin(cuerpo?.gasto_fijo_id);
  const fecha = cuerpo?.fecha;
  const monto = montoFin(cuerpo?.monto);
  if (gastoFijoId === null || !esISODate(fecha) || monto === null) {
    return NextResponse.json({ error: 'Selecciona el gasto, la fecha y un monto positivo.' }, { status: 400 });
  }

  const { data: gasto, error: errorGasto } = await acceso.session.from('finanzas_gastos_fijos')
    .select('id,descripcion,periodicidad,activo').eq('id', gastoFijoId).maybeSingle();
  if (errorGasto || !gasto || !gasto.activo) {
    return NextResponse.json({ error: errorGasto?.message ?? 'El gasto fijo no existe o está inactivo.' }, { status: 404 });
  }
  const periodo = periodoGastoFijo(gasto.periodicidad, fecha);
  if (!periodo) {
    return NextResponse.json({ error: 'Solo se pueden registrar importes para gastos mensuales o diarios.' }, { status: 400 });
  }

  const { data, error } = await acceso.session.rpc('finanzas_registrar_gasto_fijo_variable', {
    p_gasto_fijo_id: gastoFijoId,
    p_fecha: fecha,
    p_periodo: periodo,
    p_monto: monto,
  });
  if (error) {
    const duplicado = error.code === '23505';
    const periodoEtiqueta = gasto.periodicidad === 'diaria' ? 'ese día' : 'ese mes';
    return NextResponse.json({
      error: duplicado
        ? `Ya hay un gasto de ${gasto.descripcion} registrado para ${periodoEtiqueta}. Los asientos contabilizados no se editan; corrige el importe mediante una reversión.`
        : error.message || 'No se pudo contabilizar el gasto.',
    }, { status: duplicado ? 409 : 400 });
  }
  return NextResponse.json({ id: data }, { status: 201 });
}
