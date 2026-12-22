import { NextResponse } from 'next/server';
import { autorizarFinanzas, rangoFin, textoFin } from '@/lib/finanzasAcceso';
import {
  balanceGeneralDesdeSaldos,
  estadoResultadosDesdeMayor,
  utilidadAcumuladaDesdeSaldos,
  type FilaMayorContable,
  type FilaSaldoCuenta,
} from '@/lib/finanzasReportes';
import { cargarPaginasFinanzas } from '@/lib/finanzasPaginacion';

// Informes contables en lectura: plan de cuentas, diario, mayor, saldos e informes.
const MAYOR_COLUMNAS = 'asiento_id,fecha,descripcion,origen_modulo,origen_id,partida_id,cuenta_codigo,cuenta_nombre,tipo,debe,haber';
const SALDOS_COLUMNAS = 'cuenta_id,codigo,nombre,tipo,total_debe,total_haber,saldo';

function aplicarRango<T extends { gte: (columna: string, valor: unknown) => T; lte: (columna: string, valor: unknown) => T }>(
  consulta: T, desde: string | null, hasta: string | null, columna: string,
): T {
  let resultado = consulta;
  if (desde) resultado = resultado.gte(columna, desde);
  if (hasta) resultado = resultado.lte(columna, hasta);
  return resultado;
}

export async function GET(request: Request) {
  const acceso = await autorizarFinanzas();
  if ('error' in acceso) return acceso.error;
  const parametros = new URL(request.url).searchParams;
  const vista = textoFin(parametros.get('vista'), 20) || 'informes';
  const rango = rangoFin(parametros.get('desde'), parametros.get('hasta'));
  if (rango.error) return NextResponse.json({ error: rango.error }, { status: 400 });

  if (vista === 'cuentas') {
    const { data, error } = await acceso.session.from('finanzas_cuentas')
      .select('id,codigo,nombre,tipo,cuenta_padre_id,permite_movimientos,activa').order('codigo');
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ cuentas: data ?? [] });
  }

  if (vista === 'periodos') {
    const { data, error } = await acceso.session.from('finanzas_periodos')
      .select('id,tipo,fecha_inicio,fecha_fin,estado,abierto_en,cerrado_en').order('fecha_inicio', { ascending: false }).limit(60);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ periodos: data ?? [] });
  }

  if (vista === 'diario') {
    const { data, error } = await cargarPaginasFinanzas((offset, limite) => {
      let consulta = acceso.session.from('finanzas_asientos')
        .select('id,fecha,descripcion,origen_modulo,origen_id,estado,reversa_de_id,creado_en,finanzas_partidas(descripcion,debe,haber,finanzas_cuentas(codigo,nombre))')
        .order('fecha', { ascending: false }).order('id', { ascending: false }).range(offset, limite);
      consulta = aplicarRango(consulta, rango.desde, rango.hasta, 'fecha');
      return consulta;
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ asientos: data });
  }

  if (vista === 'mayor') {
    const { data, error } = await cargarPaginasFinanzas((offset, limite) => {
      let consulta = acceso.session.from('finanzas_libro_mayor')
        .select(MAYOR_COLUMNAS).order('fecha').order('asiento_id').order('partida_id').range(offset, limite);
      consulta = aplicarRango(consulta, rango.desde, rango.hasta, 'fecha');
      return consulta;
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ mayor: data });
  }

  if (vista === 'saldos') {
    const { data, error } = await acceso.session.from('finanzas_balance_saldos')
      .select(SALDOS_COLUMNAS).order('codigo');
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ saldos: data ?? [] });
  }

  if (vista === 'informes') {
    const [respuestaMayor, respuestaSaldos] = await Promise.all([
      cargarPaginasFinanzas((offset, limite) => {
        let consulta = acceso.session.from('finanzas_libro_mayor')
          .select(MAYOR_COLUMNAS).order('fecha').order('asiento_id').order('partida_id').range(offset, limite);
        consulta = aplicarRango(consulta, rango.desde, rango.hasta, 'fecha');
        return consulta;
      }),
      acceso.session.from('finanzas_balance_saldos').select(SALDOS_COLUMNAS).order('codigo'),
    ]);
    if (respuestaMayor.error || respuestaSaldos.error) {
      return NextResponse.json({ error: respuestaMayor.error?.message ?? respuestaSaldos.error?.message }, { status: 500 });
    }
    const saldos = (respuestaSaldos.data ?? []) as FilaSaldoCuenta[];
    const resultados = estadoResultadosDesdeMayor(respuestaMayor.data as FilaMayorContable[]);
    const utilidadAcumulada = utilidadAcumuladaDesdeSaldos(saldos);
    const balance = balanceGeneralDesdeSaldos(saldos, utilidadAcumulada);
    return NextResponse.json({ resultados, balance, desde: rango.desde, hasta: rango.hasta });
  }

  return NextResponse.json({ error: 'Selecciona una vista contable válida.' }, { status: 400 });
}
