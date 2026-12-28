import { NextResponse } from 'next/server';
import { autorizarFinanzas } from '@/lib/finanzasAcceso';
import { esISODate, fechaActualGuatemala } from '@/lib/finanzasIngresos';
import { cargarPaginasFinanzas } from '@/lib/finanzasPaginacion';

export async function GET(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { session } = acceso;

  const { searchParams } = new URL(request.url);
  const requestedDate = searchParams.get('fecha');
  const guatemalaToday = fechaActualGuatemala();

  if (requestedDate && !esISODate(requestedDate)) {
    return NextResponse.json({ error: 'Fecha inválida' }, { status: 400 });
  }
  const fecha = requestedDate || guatemalaToday;

  try {
    // Validate date and get single row
    const registroRes = await session.from('finanzas_cierres_caja').select('fecha, estado, saldo_inicial, ingresos, egresos, saldo_esperado, saldo_contado, diferencia').eq('fecha', fecha).maybeSingle();
    if (registroRes.error) return NextResponse.json({ error: registroRes.error }, { status: 500 });
    const registro = registroRes.data;

    // Query movements using pagination

    const { data: libroMayorData, error: libroMayorError } = await cargarPaginasFinanzas((desde, hasta) => session.from('finanzas_libro_mayor').select('debe,haber').eq('cuenta_codigo','1.01').eq('fecha',fecha).order('asiento_id').order('partida_id').range(desde,hasta));
    if (libroMayorError) return NextResponse.json({ error: libroMayorError }, { status: 500 });

    // Sum totals: Number(debe) as ingresos, Number(haber) as egresos
    const totalDebe = libroMayorData.reduce((sum, row) => sum + Number(row.debe || 0), 0);
    const totalHaber = libroMayorData.reduce((sum, row) => sum + Number(row.haber || 0), 0);

    const ingresos = totalDebe;
    const egresos = totalHaber;

    const totalesVivos = {
      ingresos,
      egresos
    };

    if (registro) {
      if (registro.estado === 'cerrado') {
        return NextResponse.json({
          registro,
          totales_vivos: { ingresos: Number(registro.ingresos), egresos: Number(registro.egresos) }
        });
      } else if (registro.estado === 'abierto') {
        // Open state: return copy with totals and calculated expected balance
        const saldoEsperado = Number(registro.saldo_inicial) + ingresos - egresos;
        return NextResponse.json({
          registro: { ...registro, ingresos, egresos, saldo_esperado: saldoEsperado },
          totales_vivos: totalesVivos
        });
      }
      // Default for other states or if not explicitly handled, just return the record and totals
      return NextResponse.json({
        registro: registro,
        totales_vivos: { ingresos: Number(registro.ingresos), egresos: Number(registro.egresos) }
      });
    }

    // No row found
    return NextResponse.json({ registro: null, totales_vivos: totalesVivos });

  } catch (error) {
    console.error("Database operation error in GET:", error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const { session, admin, userId } = acceso;

  let body: {
    action: string;
    fecha: string;
    saldo_inicial?: number | null;
    saldo_contado?: number | null;
    observaciones?: string | null;
  };

  try {
    body = await request.json();
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid JSON body: must be a non-null object' }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  // Validation
  if (!body.action || !esISODate(body.fecha)) {
    return NextResponse.json({ error: 'Invalid action or date format' }, { status: 400 });
  }
  if (body.action !== 'abrir' && body.action !== 'cerrar') {
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  }
  const isValidAmount = (value: unknown): value is number =>
    typeof value === 'number' && isFinite(value) && value >= 0 && value <= 9999999999.99;

  if (body.action === 'abrir') {
    if (!isValidAmount(body.saldo_inicial)) {
      return NextResponse.json({ error: 'Invalid saldo_inicial' }, { status: 400 });
    }
  } else if (body.action === 'cerrar') {
    if (!isValidAmount(body.saldo_contado)) {
      return NextResponse.json({ error: 'Invalid saldo_contado' }, { status: 400 });
    }
  }

  // Rounding independent of each import
  const roundImport = (val: number | null | undefined) => (val === null || val === undefined) ? val : parseFloat(val.toFixed(2));
  const roundedBody = {
    ...body,
    saldo_inicial: roundImport(body.saldo_inicial),
    saldo_contado: roundImport(body.saldo_contado),
  };

  // Observation validation
  const obs = roundedBody.observaciones;
  if (obs != null && (typeof obs !== 'string' || obs.length > 500)) {
    return NextResponse.json({ error: 'Observaciones must be a string <= 500 characters' }, { status: 400 });
  }

  // Logic based on action
  if (body.action === 'abrir') {
    // Apertura
    const { fecha, saldo_inicial } = roundedBody;

    // Insert: admin.from('finanzas_cierres_caja').insert({...}).select('fecha,estado,saldo_inicial').single()
    const insertData = {
      fecha,
      saldo_inicial,
      ingresos: 0,
      egresos: 0,
      estado: 'abierto',
      abierto_por: userId
    };

    const insertRes = await admin.from('finanzas_cierres_caja').insert(insertData).select('fecha, estado, saldo_inicial').single();

    if (insertRes.error) {
      // error 23505 -> 409, others -> 500
      if (insertRes.error.code === '23505') {
        return NextResponse.json({ error: 'Entry already exists for this date' }, { status: 409 });
      }
      return NextResponse.json({ error: insertRes.error }, { status: 500 });
    }
    return NextResponse.json({ message: 'Opened successfully' }, { status: 201 });
  }
  else if (body.action === 'cerrar') {
    // Cierre
    const { fecha, saldo_contado } = roundedBody;

    // 1. Get totals like in GET
    const cierresRes = await session.from('finanzas_cierres_caja').select('fecha, estado, saldo_inicial, ingresos, egresos, saldo_esperado, saldo_contado').eq('fecha', fecha).eq('estado', 'abierto');
    if (cierresRes.error) return NextResponse.json({ error: cierresRes.error }, { status: 500 });
    const cierresData = cierresRes.data;

    if (cierresData.length === 0) {
        return NextResponse.json({ error: 'No open record found for closing' }, { status: 409 });
    }


    // 2. Get libro_mayor totals for the date
    const { data: libroMayorData, error: libroMayorError } = await cargarPaginasFinanzas((desde,hasta)=>session.from('finanzas_libro_mayor').select('debe,haber').eq('cuenta_codigo','1.01').eq('fecha',fecha).order('asiento_id').order('partida_id').range(desde,hasta));
    if (libroMayorError) return NextResponse.json({ error: libroMayorError }, { status: 500 });

    const totalDebe = libroMayorData.reduce((sum, row) => sum + Number(row.debe ?? 0), 0);
    const totalHaber = libroMayorData.reduce((sum, row) => sum + Number(row.haber ?? 0), 0);

    const ingresos = totalDebe;
    const egresos = totalHaber;

    // 3. Update record
    // admin.from('finanzas_cierres_caja').update({...}).eq('fecha',fecha).eq('estado','abierto').select('id,fecha,saldo_inicial,ingresos,egresos,saldo_esperado,saldo_contado,diferencia,estado,cerrado_por,fecha_cierre,observaciones').maybeSingle()
    const updateData = {
      ingresos,
      egresos,
      saldo_contado,
      estado: 'cerrado',
      cerrado_por: userId,
      fecha_cierre: new Date().toISOString(),
      observaciones: roundedBody.observaciones
    };

    const updateRes = await admin.from('finanzas_cierres_caja').update(updateData).eq('fecha', fecha).eq('estado', 'abierto').select('id,fecha,saldo_inicial,ingresos,egresos,saldo_esperado,saldo_contado,diferencia,estado,cerrado_por,fecha_cierre,observaciones').maybeSingle();

    if (updateRes.error) {
      return NextResponse.json({ error: updateRes.error }, { status: 500 });
    }

    // data null -> 409, success -> 200
    if (!updateRes.data) {
        return NextResponse.json({ error: 'No open record found to close' }, { status: 409 });
    }

    return NextResponse.json(updateRes.data, { status: 200 });

  }
}
