import { NextResponse } from 'next/server';
import {
  autorizarFinanzas, cuentaCaja, cuentaPorId, errorDe, idFin, montoFin, registrarAsientoFinanzas, textoFin,
} from '@/lib/finanzasAcceso';
import { esISODate } from '@/lib/finanzasIngresos';

// Costos: alta y listado con asiento manual trazable e inmutable.
export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_costos')
    .select('id,fecha,descripcion,pagado_a,monto,asiento_id,creado_en,finanzas_cuentas(codigo,nombre)')
    .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(300);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ costos: data ?? [] });
}

export async function POST(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const fecha = cuerpo?.fecha;
  const descripcion = textoFin(cuerpo?.descripcion, 500);
  const pagadoA = textoFin(cuerpo?.pagado_a, 150) || null;
  const monto = montoFin(cuerpo?.monto);
  const cuentaId = idFin(cuerpo?.cuenta_id);
  if (!esISODate(fecha) || !descripcion || monto === null || cuentaId === null) {
    return NextResponse.json({ error: 'Completa fecha, descripción, monto positivo y cuenta de costo.' }, { status: 400 });
  }
  const cuenta = await cuentaPorId(acceso.session, cuentaId, 'costo');
  const caja = await cuentaCaja(acceso.session);
  if (!cuenta) return NextResponse.json({ error: 'Selecciona una cuenta de costo activa que acepte movimientos.' }, { status: 400 });
  if (caja === null) return NextResponse.json({ error: 'Falta la cuenta 1.01 del catálogo de Finanzas.' }, { status: 500 });

  const origenId = `costo:${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const { data: fila, error: errorFila } = await acceso.admin.from('finanzas_costos')
    .insert({ fecha, descripcion, pagado_a: pagadoA, monto, cuenta_id: cuentaId, origen_modulo: 'manual', origen_id: origenId, creado_por: acceso.userId })
    .select('id').single();
  if (errorFila || !fila) return NextResponse.json({ error: errorFila?.message ?? 'No se pudo registrar el costo.' }, { status: 500 });

  try {
    const asientoId = await registrarAsientoFinanzas(acceso.session, {
      fecha,
      descripcion: `Costo registrado: ${descripcion}`,
      origenId: `costo-asiento:${fila.id}`,
      partidas: [
        { cuenta_id: cuentaId, descripcion: descripcion.slice(0, 200), debe: monto, haber: 0 },
        { cuenta_id: caja, descripcion: 'Salida de caja por costo', debe: 0, haber: monto },
      ],
    });
    const { error: errorEnlace } = await acceso.admin.from('finanzas_costos')
      .update({ asiento_id: asientoId }).eq('id', fila.id);
    if (errorEnlace) throw new Error(errorEnlace.message);
    return NextResponse.json({ id: fila.id, asiento_id: asientoId }, { status: 201 });
  } catch (error) {
    await acceso.admin.from('finanzas_costos').delete().eq('id', fila.id);
    return NextResponse.json({ error: `${errorDe(error)} Verifica que exista un periodo contable abierto para la fecha.` }, { status: 400 });
  }
}
