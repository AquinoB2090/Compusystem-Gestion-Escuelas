import { NextResponse } from 'next/server';
import {
  autorizarFinanzas, cuentaCaja, cuentaPorId, errorDe, idFin, montoFin, registrarAsientoFinanzas, textoFin,
} from '@/lib/finanzasAcceso';
import { esISODate } from '@/lib/finanzasIngresos';

// Otros ingresos: alta y listado con asiento manual trazable e inmutable.
export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_ingresos_manuales')
    .select('id,fecha,descripcion,monto,asiento_id,creado_en,finanzas_cuentas(codigo,nombre)')
    .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(300);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ingresos: data ?? [] });
}

export async function POST(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const fecha = cuerpo?.fecha;
  const descripcion = textoFin(cuerpo?.descripcion, 500);
  const monto = montoFin(cuerpo?.monto);
  const cuentaId = idFin(cuerpo?.cuenta_id);
  if (!esISODate(fecha) || !descripcion || monto === null || cuentaId === null) {
    return NextResponse.json({ error: 'Completa fecha, descripción, monto positivo y cuenta.' }, { status: 400 });
  }
  const cuenta = await cuentaPorId(acceso.session, cuentaId, 'ingreso');
  const caja = await cuentaCaja(acceso.session);
  if (!cuenta) return NextResponse.json({ error: 'Selecciona una cuenta de ingreso activa que acepte movimientos.' }, { status: 400 });
  if (caja === null) return NextResponse.json({ error: 'Falta la cuenta 1.01 del catálogo de Finanzas.' }, { status: 500 });

  const { data: fila, error: errorFila } = await acceso.admin.from('finanzas_ingresos_manuales')
    .insert({ fecha, descripcion, monto, cuenta_id: cuentaId, creado_por: acceso.userId })
    .select('id').single();
  if (errorFila || !fila) return NextResponse.json({ error: errorFila?.message ?? 'No se pudo registrar el ingreso.' }, { status: 500 });

  try {
    const asientoId = await registrarAsientoFinanzas(acceso.session, {
      fecha,
      descripcion: `Otro ingreso: ${descripcion}`,
      origenId: `otro-ingreso:${fila.id}`,
      partidas: [
        { cuenta_id: caja, descripcion: 'Ingreso recibido en caja', debe: monto, haber: 0 },
        { cuenta_id: cuentaId, descripcion: descripcion.slice(0, 200), debe: 0, haber: monto },
      ],
    });
    const { error: errorEnlace } = await acceso.admin.from('finanzas_ingresos_manuales')
      .update({ asiento_id: asientoId }).eq('id', fila.id);
    if (errorEnlace) throw new Error(errorEnlace.message);
    return NextResponse.json({ id: fila.id, asiento_id: asientoId }, { status: 201 });
  } catch (error) {
    // Sin asiento el registro queda huérfano: se retira para reintentar el alta completa.
    await acceso.admin.from('finanzas_ingresos_manuales').delete().eq('id', fila.id);
    return NextResponse.json({ error: `${errorDe(error)} Verifica que exista un periodo contable abierto para la fecha.` }, { status: 400 });
  }
}
