import { NextResponse } from 'next/server';
import {
  autorizarFinanzas, cuentaCaja, cuentaPorId, errorDe, idFin, montoFin, registrarAsientoFinanzas, textoFin, type SesionFinanzas,
} from '@/lib/finanzasAcceso';
import { esISODate, fechaActualGuatemala } from '@/lib/finanzasIngresos';
import { elegirAsientoVigente, numero, origenGastoEsperado } from '@/lib/finanzasReportes';

// Gastos esperados: presupuesto contra real con estados y asiento solo al pagar.
// El monto real se deduce de las partidas del asiento pagado, sin columnas nuevas.
type Bruto = Record<string, unknown>;

const objeto = (valor: unknown): Bruto | null => (Array.isArray(valor) ? ((valor[0] as Bruto) ?? null) : ((valor as Bruto) ?? null));
const lista = (valor: unknown): Bruto[] => (Array.isArray(valor) ? (valor as Bruto[]) : []);

function montoReal(fila: Bruto): number | null {
  if (fila.estado !== 'pagado' || !fila.asiento_id) return null;
  const cuentaId = Number(fila.cuenta_id);
  const asiento = objeto(fila.finanzas_asientos);
  const total = lista(asiento?.finanzas_partidas)
    .filter((partida) => Number(partida.cuenta_id) === cuentaId)
    .reduce((suma, partida) => suma + numero(partida.debe as number | string), 0);
  return total > 0 ? numero(total) : numero(fila.monto as number | string);
}

// Recupera un asiento contabilizado sin reversión para el origen indicado, si existe.
async function asientoVigentePorOrigen(session: SesionFinanzas, origenId: string): Promise<number | null> {
  const { data, error } = await session.from('finanzas_asientos')
    .select('id,estado').eq('origen_modulo', 'manual').eq('origen_id', origenId)
    .order('id', { ascending: false }).limit(50);
  if (error || !Array.isArray(data) || data.length === 0) return null;
  const ids = lista(data).map((fila) => Number(fila.id));
  const { data: reversiones, error: errorReversiones } = await session.from('finanzas_asientos')
    .select('reversa_de_id').in('reversa_de_id', ids).eq('estado', 'contabilizado');
  if (errorReversiones) return null;
  const revertidos = new Set(lista(reversiones).map((fila) => Number(fila.reversa_de_id)));
  return elegirAsientoVigente(lista(data).map((fila) => ({
    id: Number(fila.id),
    estado: String(fila.estado ?? ''),
    reversado: revertidos.has(Number(fila.id)),
  })));
}

export async function GET() {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { data, error } = await acceso.session.from('finanzas_gastos_esperados')
    .select('id,fecha_estimada,descripcion,monto,estado,asiento_id,cuenta_id,creado_en,finanzas_cuentas(codigo,nombre),finanzas_asientos(finanzas_partidas(cuenta_id,debe,haber))')
    .order('fecha_estimada', { ascending: false }).limit(300);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const gastos = lista(data).map((fila) => {
    const cuenta = objeto(fila.finanzas_cuentas);
    return {
      id: Number(fila.id),
      fecha_estimada: String(fila.fecha_estimada ?? ''),
      descripcion: String(fila.descripcion ?? ''),
      monto: numero(fila.monto as number | string),
      estado: String(fila.estado ?? ''),
      asiento_id: fila.asiento_id ? Number(fila.asiento_id) : null,
      cuenta_id: Number(fila.cuenta_id),
      cuenta: cuenta ? `${cuenta.codigo ?? ''} ${cuenta.nombre ?? ''}`.trim() : '',
      monto_real: montoReal(fila),
    };
  });
  return NextResponse.json({ gastos });
}

export async function POST(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const fechaEstimada = cuerpo?.fecha_estimada;
  const descripcion = textoFin(cuerpo?.descripcion, 500);
  const monto = montoFin(cuerpo?.monto);
  const cuentaId = idFin(cuerpo?.cuenta_id);
  if (!esISODate(fechaEstimada) || !descripcion || monto === null || cuentaId === null) {
    return NextResponse.json({ error: 'Completa fecha estimada, descripción, monto positivo y cuenta de gasto.' }, { status: 400 });
  }
  const cuenta = await cuentaPorId(acceso.session, cuentaId, 'gasto');
  if (!cuenta) return NextResponse.json({ error: 'Selecciona una cuenta de gasto activa que acepte movimientos.' }, { status: 400 });
  const { data, error } = await acceso.admin.from('finanzas_gastos_esperados')
    .insert({ fecha_estimada: fechaEstimada, descripcion, monto, cuenta_id: cuentaId, creado_por: acceso.userId })
    .select('id').single();
  if (error || !data) return NextResponse.json({ error: error?.message ?? 'No se pudo registrar el gasto esperado.' }, { status: 500 });
  return NextResponse.json({ id: data.id }, { status: 201 });
}

export async function PATCH(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const cuerpo = await request.json().catch(() => null);
  const id = idFin(cuerpo?.id);
  const estado = textoFin(cuerpo?.estado, 20);
  if (id === null || !['pagado', 'cancelado', 'pendiente'].includes(estado)) {
    return NextResponse.json({ error: 'Indica el gasto esperado y un estado válido.' }, { status: 400 });
  }

  const { data: fila, error: errorFila } = await acceso.session.from('finanzas_gastos_esperados')
    .select('id,descripcion,monto,estado,asiento_id,cuenta_id').eq('id', id).maybeSingle();
  if (errorFila || !fila) return NextResponse.json({ error: errorFila?.message ?? 'No se encontró el gasto esperado.' }, { status: 404 });

  if (estado === 'pagado') {
    if (fila.estado === 'pagado' || fila.asiento_id) {
      return NextResponse.json({ error: 'El gasto ya está pagado; usa una reversión contable para corregirlo.' }, { status: 400 });
    }
    const montoEscrito = cuerpo?.monto_real;
    const montoReal = montoEscrito === undefined || montoEscrito === null || montoEscrito === '' ? null : montoFin(montoEscrito);
    if (montoReal === null && montoEscrito !== undefined && montoEscrito !== null && montoEscrito !== '') {
      return NextResponse.json({ error: 'El monto real pagado debe ser positivo.' }, { status: 400 });
    }
    const efectivo = montoReal ?? numero(fila.monto as number | string);
    const caja = await cuentaCaja(acceso.session);
    if (caja === null) return NextResponse.json({ error: 'Falta la cuenta 1.01 del catálogo de Finanzas.' }, { status: 500 });
    try {
      const origenId = origenGastoEsperado(id);
      const preexistente = await asientoVigentePorOrigen(acceso.session, origenId);
      let asientoId = preexistente;
      if (asientoId === null) {
        asientoId = await registrarAsientoFinanzas(acceso.session, {
          fecha: fechaActualGuatemala(),
          descripcion: `Gasto pagado: ${String(fila.descripcion).slice(0, 300)}`,
          origenId,
          partidas: [
            { cuenta_id: Number(fila.cuenta_id), descripcion: String(fila.descripcion).slice(0, 200), debe: efectivo, haber: 0 },
            { cuenta_id: caja, descripcion: 'Salida de caja por gasto', debe: 0, haber: efectivo },
          ],
        });
      }
      // El registro debe quedar pagado y vinculado al asiento; sin ese enlace un reintento duplicaría el gasto.
      const { error: errorPago } = await acceso.admin.from('finanzas_gastos_esperados')
        .update({ estado: 'pagado', asiento_id: asientoId }).eq('id', id);
      if (errorPago) {
        let mensaje = errorPago.message;
        if (preexistente !== null) {
          mensaje = `${mensaje} Ya existe el asiento ${asientoId}; reintenta el pago para vincularlo sin duplicar.`;
        } else {
          const { error: errorReversa } = await acceso.session.rpc('finanzas_revertir_asiento', {
            p_asiento_id: asientoId,
            p_fecha: fechaActualGuatemala(),
            p_motivo: 'Fallo el enlace del pago con el gasto esperado.',
          });
          mensaje = errorReversa
            ? `${mensaje} El asiento ${asientoId} quedó contabilizado sin enlace; reviértalo manualmente antes de reintentar el pago.`
            : `${mensaje} Se revirtió el asiento recién creado; el gasto sigue pendiente.`;
        }
        return NextResponse.json({ error: mensaje }, { status: 500 });
      }
      return NextResponse.json({ ok: true, asiento_id: asientoId, monto_pagado: efectivo, vinculado: preexistente !== null });
    } catch (error) {
      return NextResponse.json({ error: `${errorDe(error)} Verifica que exista un periodo contable abierto.` }, { status: 400 });
    }
  }

  if (fila.estado === 'pagado') {
    return NextResponse.json({ error: 'El gasto ya generó asiento contable; no se puede cambiar su estado aquí.' }, { status: 400 });
  }
  const { error } = await acceso.admin.from('finanzas_gastos_esperados').update({ estado }).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
