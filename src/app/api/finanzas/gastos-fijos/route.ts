import { NextResponse } from 'next/server';
import { autorizarFinanzas, cuentaPorId, idFin, montoFin, textoFin } from '@/lib/finanzasAcceso';

// Gastos fijos: alta, listado y baja lógica. No genera asiento: es compromiso periódico.
const PERIODICIDADES = ['semanal', 'quincenal', 'mensual', 'anual'];

export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_gastos_fijos')
    .select('id,descripcion,periodicidad,monto,dia_pago,activo,creado_en,finanzas_cuentas(codigo,nombre)')
    .order('creado_en', { ascending: false }).limit(300);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ gastos: data ?? [] });
}

export async function POST(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const descripcion = textoFin(cuerpo?.descripcion, 300);
  const periodicidad = textoFin(cuerpo?.periodicidad, 20);
  const monto = montoFin(cuerpo?.monto);
  const diaPago = idFin(cuerpo?.dia_pago);
  const cuentaId = idFin(cuerpo?.cuenta_id);
  if (!descripcion || !PERIODICIDADES.includes(periodicidad) || monto === null || diaPago === null || diaPago > 31 || cuentaId === null) {
    return NextResponse.json({ error: 'Completa descripción, periodicidad, monto, día de pago y cuenta de gasto.' }, { status: 400 });
  }
  const cuenta = await cuentaPorId(acceso.session, cuentaId, 'gasto');
  if (!cuenta) return NextResponse.json({ error: 'Selecciona una cuenta de gasto activa que acepte movimientos.' }, { status: 400 });
  const { data, error } = await acceso.admin.from('finanzas_gastos_fijos')
    .insert({ descripcion, periodicidad, monto, dia_pago: diaPago, cuenta_id: cuentaId, creado_por: acceso.userId })
    .select('id').single();
  if (error || !data) return NextResponse.json({ error: error?.message ?? 'No se pudo registrar el gasto fijo.' }, { status: 500 });
  return NextResponse.json({ id: data.id }, { status: 201 });
}

export async function PATCH(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const id = idFin(cuerpo?.id);
  const activo = cuerpo?.activo === true || cuerpo?.activo === 'true';
  if (id === null || cuerpo?.activo === undefined) {
    return NextResponse.json({ error: 'Indica el gasto fijo y su nuevo estado.' }, { status: 400 });
  }
  const { error } = await acceso.admin.from('finanzas_gastos_fijos').update({ activo }).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
