import { NextResponse } from 'next/server';
import { autorizarFinanzas, idFin, montoFin, textoFin } from '@/lib/finanzasAcceso';
import { esISODate } from '@/lib/finanzasIngresos';
import { periodoGastoFijo } from '@/lib/finanzasGastosFijos';
import { cargarPaginasFinanzas } from '@/lib/finanzasPaginacion';

function relacion(valor: unknown): Record<string, unknown> | null {
  const fila = Array.isArray(valor) ? valor[0] : valor;
  return fila && typeof fila === 'object' ? fila as Record<string, unknown> : null;
}

export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const [recientes, pendientes] = await Promise.all([
    acceso.session.from('finanzas_gastos_fijos_registros')
      .select('id,gasto_fijo_id,fecha,periodo,monto,asiento_id,estado,fecha_pago,asiento_pago_id,pagado_a,creado_en,finanzas_gastos_fijos(descripcion,periodicidad)')
      .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(200),
    cargarPaginasFinanzas((desde, hasta) => acceso.session.from('finanzas_gastos_fijos_registros')
      .select('id,gasto_fijo_id,fecha,periodo,monto,asiento_id,estado,fecha_pago,asiento_pago_id,pagado_a,creado_en,finanzas_gastos_fijos(descripcion,periodicidad)')
      .eq('estado', 'pendiente').order('fecha').order('id').range(desde, hasta)),
  ]);
  if (recientes.error || pendientes.error) {
    return NextResponse.json({ error: recientes.error?.message ?? pendientes.error?.message }, { status: 500 });
  }
  const filasPorId = new Map<number, NonNullable<typeof recientes.data>[number]>();
  for (const fila of [...(pendientes.data ?? []), ...(recientes.data ?? [])]) filasPorId.set(Number(fila.id), fila);
  const registros = [...filasPorId.values()]
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || Number(b.id) - Number(a.id))
    .map((fila) => {
    const gasto = relacion(fila.finanzas_gastos_fijos);
    return {
      id: fila.id,
      gasto_fijo_id: fila.gasto_fijo_id,
      fecha: fila.fecha,
      periodo: fila.periodo,
      monto: fila.monto,
      asiento_id: fila.asiento_id,
      estado: fila.estado,
      fecha_pago: fila.fecha_pago,
      asiento_pago_id: fila.asiento_pago_id,
      pagado_a: fila.pagado_a,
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
  const estado = cuerpo?.estado === undefined ? 'pagado' : cuerpo.estado;
  const fechaPago = estado === 'pagado' ? (cuerpo?.fecha_pago || fecha) : null;
  const pagadoA = textoFin(cuerpo?.pagado_a, 150) || null;
  if (
    gastoFijoId === null
    || !esISODate(fecha)
    || monto === null
    || !['pendiente', 'pagado'].includes(estado)
    || (fechaPago !== null && !periodoGastoFijo('mensual', fechaPago))
    || (estado === 'pagado' && fechaPago === null)
  ) {
    return NextResponse.json({ error: 'Selecciona el gasto, fecha de factura, monto positivo y estado; si está pagado, indica la fecha de pago.' }, { status: 400 });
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

  const { data, error } = await acceso.session.rpc('finanzas_registrar_gasto_fijo_variable_estado_con_beneficiario', {
    p_gasto_fijo_id: gastoFijoId,
    p_fecha: fecha,
    p_periodo: periodo,
    p_monto: monto,
    p_estado: estado,
    p_fecha_pago: fechaPago,
    p_pagado_a: pagadoA,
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
  return NextResponse.json({ id: data, estado }, { status: 201 });
}

export async function PATCH(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const id = idFin(cuerpo?.id);
  const fechaPago = cuerpo?.fecha_pago;
  if (id === null || !periodoGastoFijo('mensual', fechaPago)) {
    return NextResponse.json({ error: 'Indica el recibo pendiente y una fecha de pago válida.' }, { status: 400 });
  }
  const { data: registro, error: errorRegistro } = await acceso.session.from('finanzas_gastos_fijos_registros')
    .select('id,estado').eq('id', id).maybeSingle();
  if (errorRegistro || !registro) {
    return NextResponse.json({ error: errorRegistro?.message ?? 'No se encontró el recibo.' }, { status: 404 });
  }
  if (registro.estado !== 'pendiente') {
    return NextResponse.json({ error: 'El recibo ya está pagado.' }, { status: 409 });
  }
  const { data, error } = await acceso.session.rpc('finanzas_pagar_gasto_fijo_variable', {
    p_registro_id: id,
    p_fecha_pago: fechaPago,
  });
  if (error) return NextResponse.json({ error: error.message || 'No se pudo registrar el pago.' }, { status: 400 });
  return NextResponse.json({ ok: true, asiento_pago_id: data });
}
