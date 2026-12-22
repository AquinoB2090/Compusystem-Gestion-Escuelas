import { NextResponse } from 'next/server';
import { autorizarFinanzas, montoFin, textoFin } from '@/lib/finanzasAcceso';
import { esISODate } from '@/lib/finanzasIngresos';

// Los depósitos de ambos fondos se documentan sin asiento contable automático.
export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_ahorros_apartados')
    .select('id,fecha,monto,descripcion,tipo_fondo,creado_en').order('fecha', { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ apartados: data ?? [] });
}

export async function POST(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const fecha = cuerpo?.fecha;
  const descripcion = textoFin(cuerpo?.descripcion, 300);
  const monto = montoFin(cuerpo?.monto);
  const tipoFondo = cuerpo?.tipo_fondo ?? 'ahorro';
  if (!esISODate(fecha) || !descripcion || monto === null || !['ahorro', 'inversion'].includes(tipoFondo)) {
    return NextResponse.json({ error: 'Completa fecha, tipo de fondo, descripción y monto positivo del depósito.' }, { status: 400 });
  }
  const { data, error } = await acceso.admin.from('finanzas_ahorros_apartados')
    .insert({ fecha, monto, descripcion, tipo_fondo: tipoFondo, creado_por: acceso.userId }).select('id').single();
  if (error || !data) return NextResponse.json({ error: error?.message ?? 'No se pudo registrar el apartado.' }, { status: 500 });
  return NextResponse.json({ id: data.id }, { status: 201 });
}
