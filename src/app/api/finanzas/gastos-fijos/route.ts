import { NextResponse } from 'next/server';
import { autorizarFinanzas, cuentaPorId, idFin, montoFin, textoFin } from '@/lib/finanzasAcceso';

// Gastos fijos: alta, listado y baja lógica. No genera asiento: es compromiso periódico.
const PERIODICIDADES = ['semanal', 'quincenal', 'mensual', 'anual'];
const GASTOS_FIJOS: Record<string, 'mensual' | 'diaria'> = {
  Luz: 'mensual',
  Agua: 'mensual',
  Internet: 'mensual',
  Comida: 'diaria',
};

function relacion(valor: unknown): Record<string, unknown> | null {
  const fila = Array.isArray(valor) ? valor[0] : valor;
  return fila && typeof fila === 'object' ? fila as Record<string, unknown> : null;
}

export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_gastos_fijos')
    .select('id,descripcion,periodicidad,monto,dia_pago,activo,creado_en,finanzas_cuentas(codigo,nombre)')
    .order('creado_en', { ascending: false }).limit(300);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const gastos = (data ?? []).map((fila) => {
    const cuenta = relacion(fila.finanzas_cuentas);
    return {
      id: fila.id,
      descripcion: fila.descripcion,
      periodicidad: fila.periodicidad,
      monto: fila.monto,
      dia_pago: fila.dia_pago,
      activo: fila.activo,
      creado_en: fila.creado_en,
      cuenta: cuenta ? `${cuenta.codigo ?? ''} ${cuenta.nombre ?? ''}`.trim() : '',
    };
  });
  return NextResponse.json({ gastos });
}

export async function POST(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const categoria = textoFin(cuerpo?.categoria, 30);
  const descripcion = GASTOS_FIJOS[categoria] ? categoria : textoFin(cuerpo?.descripcion, 300);
  const periodicidad = GASTOS_FIJOS[categoria] ?? textoFin(cuerpo?.periodicidad, 20);
  const monto = montoFin(cuerpo?.monto);
  const diaPago = periodicidad === 'diaria' ? 1 : idFin(cuerpo?.dia_pago);
  const cuentaId = idFin(cuerpo?.cuenta_id);
  if (!descripcion || (!PERIODICIDADES.includes(periodicidad) && periodicidad !== 'diaria') || monto === null || diaPago === null || diaPago > 31 || cuentaId === null) {
    return NextResponse.json({ error: 'Completa categoría, monto de referencia, día de pago y cuenta de gasto.' }, { status: 400 });
  }
  if (GASTOS_FIJOS[categoria]) {
    const { data: existente, error: errorExistente } = await acceso.session.from('finanzas_gastos_fijos')
      .select('id').ilike('descripcion', categoria).limit(1);
    if (errorExistente) return NextResponse.json({ error: errorExistente.message }, { status: 500 });
    if (existente?.length) return NextResponse.json({ error: `${categoria} ya está configurado. Reactiva el registro existente si está inactivo.` }, { status: 409 });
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
