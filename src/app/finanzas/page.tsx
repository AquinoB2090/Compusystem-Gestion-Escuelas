import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { esISODate, fechaActualGuatemala } from '@/lib/finanzasIngresos';
import {
  MENSAJE_IVA_PENDIENTE,
  basesVigentesDesdeAsientos,
  calcularMontoObligatorio,
  numero,
  proximoVencimiento,
  PORCENTAJE_AHORRO_OBLIGATORIO,
  PORCENTAJE_FONDO_INVERSION_OBLIGATORIO,
  quetzal,
  resumenDesdeMayor,
  resumirInstalaciones,
  type FilaDistribucionGasto,
  type FilaMayorContable,
  type GastoFijoVencible,
} from '@/lib/finanzasReportes';
import DashboardMovimientos, { type FilaMovimientoDashboard } from './dashboard-movimientos';
import DashboardGastosChart from './dashboard-gastos-chart';
import DashboardSyncBanner from './dashboard-sync-banner';
import PanelAhorro from './panel-ahorro';
import { cargarPaginasFinanzas } from '@/lib/finanzasPaginacion';

export const dynamic = 'force-dynamic';

const COLUMNAS_MAYOR = 'asiento_id,fecha,descripcion,origen_modulo,origen_id,partida_id,cuenta_codigo,cuenta_nombre,tipo,debe,haber';

type Fila = Record<string, unknown>;
type FilaReciboGasto = {
  gasto_fijo_id: number;
  periodo: string;
  monto: number | string;
  pagado_a: string | null;
  finanzas_gastos_fijos: { descripcion: string } | Array<{ descripcion: string }> | null;
};

function diaSiguiente(fecha: string): string {
  const valor = new Date(`${fecha}T00:00:00.000Z`);
  valor.setUTCDate(valor.getUTCDate() + 1);
  return valor.toISOString().slice(0, 10);
}

function inicioGuatemala(fecha: string): string {
  return `${fecha}T00:00:00-06:00`;
}

function sumar(filas: readonly Fila[], campo: string): number {
  return Math.round((filas.reduce((total, fila) => total + numero(fila[campo] as number | string | null | undefined), 0) + Number.EPSILON) * 100) / 100;
}

function texto(fila: Fila, campo: string, defecto = '—'): string {
  const valor = fila[campo];
  return typeof valor === 'string' || typeof valor === 'number' ? String(valor) : defecto;
}

function fechaISOGuatemala(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guatemala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fecha);
}

function fechaCorta(valor: unknown): string {
  const iso = fechaISOGuatemala(valor);
  if (!iso) return '—';
  const [anio, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${anio}`;
}

function rangoMes(anio: number, mes: number): { desde: string; hasta: string } {
  const finMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return {
    desde: `${anio}-${String(mes).padStart(2, '0')}-01`,
    hasta: `${anio}-${String(mes).padStart(2, '0')}-${String(finMes).padStart(2, '0')}`,
  };
}

function restarDias(iso: string, dias: number): string {
  const fecha = new Date(`${iso}T00:00:00.000Z`);
  fecha.setUTCDate(fecha.getUTCDate() - dias);
  return fecha.toISOString().slice(0, 10);
}

function presetsPeriodo(hoy: string) {
  const [anio, mes] = hoy.split('-').map(Number);
  const mesAnteriorAnio = mes === 1 ? anio - 1 : anio;
  const mesAnteriorNum = mes === 1 ? 12 : mes - 1;
  return [
    { id: 'mes', etiqueta: 'Este mes', ...rangoMes(anio, mes) },
    { id: 'anterior', etiqueta: 'Mes anterior', ...rangoMes(mesAnteriorAnio, mesAnteriorNum) },
    { id: '90d', etiqueta: 'Últimos 90 días', desde: restarDias(hoy, 89), hasta: hoy },
    { id: 'anio', etiqueta: `Año ${anio}`, desde: `${anio}-01-01`, hasta: `${anio}-12-31` },
    { id: 'historico', etiqueta: 'Histórico', desde: '2025-01-01', hasta: hoy },
  ];
}

function periodoDesdeParametros(parametros: Record<string, string | string[] | undefined>, hoy: string): { desde: string; hasta: string } {
  const leer = (clave: string): string | null => {
    const valor = parametros[clave];
    const cadena = Array.isArray(valor) ? valor[0] : valor;
    return typeof cadena === 'string' && esISODate(cadena) ? cadena : null;
  };
  const [anio, mes] = hoy.split('-').map(Number);
  const defecto = rangoMes(anio, mes);
  const desde = leer('desde') ?? defecto.desde;
  const hasta = leer('hasta') ?? defecto.hasta;
  return desde <= hasta ? { desde, hasta } : defecto;
}

function etiquetaRangoLegible(desde: string, hasta: string): string {
  const formato = new Intl.DateTimeFormat('es-GT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Guatemala' });
  const a = formato.format(new Date(`${desde}T12:00:00-06:00`));
  const b = formato.format(new Date(`${hasta}T12:00:00-06:00`));
  return `${a} – ${b}`;
}

function rangoCubiertoPorPeriodosAbiertos(
  desde: string,
  hasta: string,
  periodos: readonly { fecha_inicio: string; fecha_fin: string; estado: string }[],
): boolean {
  const abiertos = periodos.filter((p) => p.estado === 'abierto');
  return abiertos.some((p) => p.fecha_inicio <= desde && p.fecha_fin >= hasta);
}

export default async function FinanzasResumenPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const parametros = (await searchParams) ?? {};
  const hoy = fechaActualGuatemala();
  const { desde, hasta } = periodoDesdeParametros(parametros, hoy);
  const presets = presetsPeriodo(hoy);
  const supabase = await createClient();
  const inicio = inicioGuatemala(desde);
  const fin = inicioGuatemala(diaSiguiente(hasta));

  const [
    mayorRes,
    asientosRes,
    periodosRes,
    apartadosRes,
    apartadosPeriodoRes,
    gastosFijosRes,
    gastosFijosRegistrosRes,
    consumosRes,
    liquidacionesRes,
    ventasRes,
    salidasTodasRes,
    otrosIngresosRes,
    costosManualesRes,
    tallerEntregadasRes,
  ] = await Promise.all([
    cargarPaginasFinanzas((offset, limite) => supabase.from('finanzas_libro_mayor')
      .select(COLUMNAS_MAYOR).gte('fecha', desde).lte('fecha', hasta).order('fecha').order('asiento_id').order('partida_id').range(offset, limite)),
    cargarPaginasFinanzas((offset, limite) => supabase.from('finanzas_asientos')
      .select('id,fecha,origen_modulo,origen_id,estado,reversa_de_id').order('id').range(offset, limite)),
    supabase.from('finanzas_periodos').select('id,tipo,fecha_inicio,fecha_fin,estado').order('fecha_inicio', { ascending: false }).limit(60),
    supabase.from('finanzas_ahorros_apartados').select('id,fecha,monto,descripcion,tipo_fondo').order('fecha', { ascending: false }).order('id', { ascending: false }).limit(6),
    cargarPaginasFinanzas((offset, limite) => supabase.from('finanzas_ahorros_apartados')
      .select('monto,tipo_fondo').gte('fecha', desde).lte('fecha', hasta).order('fecha').order('id').range(offset, limite)),
    supabase.from('finanzas_gastos_fijos').select('id,descripcion,periodicidad,monto,dia_pago,activo,creado_en').eq('activo', true).order('creado_en').limit(50),
    cargarPaginasFinanzas((offset, limite) => supabase.from('finanzas_gastos_fijos_registros')
      .select('gasto_fijo_id,periodo,monto,pagado_a,finanzas_gastos_fijos(descripcion)')
      .gte('fecha', desde).lte('fecha', hasta).order('fecha').order('id').range(offset, limite)),
    cargarPaginasFinanzas((offset, limite) => supabase.from('consumos')
      .select('id,fecha,catedratico,descripcion,monto,anulado').gte('fecha', desde).lte('fecha', hasta).order('id').range(offset, limite)),
    cargarPaginasFinanzas((offset, limite) => supabase.from('liquidaciones_clientes')
      .select('id,fecha,cliente_id,descripcion,monto').gte('fecha', desde).lte('fecha', hasta).order('id').range(offset, limite)),
    cargarPaginasFinanzas((offset, limite) => supabase.from('libreria_ventas')
      .select('id,numero,total,estado,creado_en,notas').gte('creado_en', inicio).lt('creado_en', fin).order('id').range(offset, limite)),
    cargarPaginasFinanzas((offset, limite) => supabase.from('instalaciones_salidas')
      .select('id,numero,nombre_cliente,lugar,descripcion_solicitud,fecha_inicio,fecha_fin,estado,cobrado,invertido,descuento_factura,ganancia').order('id', { ascending: false }).range(offset, limite)),
    cargarPaginasFinanzas((offset, limite) => supabase.from('finanzas_ingresos_manuales')
      .select('id,fecha,descripcion,monto,asiento_id').gte('fecha', desde).lte('fecha', hasta).order('id', { ascending: false }).range(offset, limite)),
    cargarPaginasFinanzas((offset, limite) => supabase.from('finanzas_costos')
      .select('id,fecha,descripcion,pagado_a,monto,asiento_id').gte('fecha', desde).lte('fecha', hasta).order('id', { ascending: false }).range(offset, limite)),
    cargarPaginasFinanzas((offset, limite) => supabase.from('taller_ordenes')
      .select('id,numero,monto_cobrado,entregado_en').eq('estado', 'entregado').gte('entregado_en', inicio).lt('entregado_en', fin).order('id').range(offset, limite)),
  ]);

  const errorCritico = mayorRes.error || asientosRes.error || periodosRes.error;
  const errorFuentes = apartadosRes.error || apartadosPeriodoRes.error || gastosFijosRegistrosRes.error || consumosRes.error || liquidacionesRes.error || ventasRes.error || salidasTodasRes.error || otrosIngresosRes.error || costosManualesRes.error;

  const filasMayor = mayorRes.data as unknown as FilaMayorContable[];
  const asientos = asientosRes.data as Array<{ id: number; fecha: string; origen_modulo: string; origen_id: string; estado: string; reversa_de_id: number | null }>;
  const basesVigentes = basesVigentesDesdeAsientos(asientos);
  const periodos = (periodosRes.data ?? []) as Array<{ id: number; tipo: string; fecha_inicio: string; fecha_fin: string; estado: string }>;
  const periodoAbierto = rangoCubiertoPorPeriodosAbiertos(desde, hasta, periodos);

  const resumenLibro = resumenDesdeMayor(filasMayor);
  const ingresoLibroPorModulo = new Map(resumenLibro.ingresosPorModulo.map((item) => [item.modulo, item.monto]));
  const costoLibroPorModulo = new Map(resumenLibro.costosPorModulo.map((item) => [item.modulo, item.monto]));

  const salidasTodas = salidasTodasRes.data;
  const salidasFinalizadasTodas = salidasTodas.filter((fila) => fila.estado === 'finalizada');
  const salidasActivasCount = salidasTodas.filter((fila) => fila.estado === 'activa').length;
  const salidasPendientesCobroCount = salidasTodas.filter((fila) => fila.estado === 'pendiente_cobro').length;
  const salidasFinalizadasPeriodo = salidasFinalizadasTodas.filter((fila) => {
    const f = fechaISOGuatemala(fila.fecha_fin);
    return Boolean(f && f >= desde && f <= hasta);
  });

  const instalacionesPeriodo = resumirInstalaciones(
    salidasFinalizadasPeriodo as Array<{ id: number; cobrado?: number | string | null; invertido?: number | string | null; descuento_factura?: number | string | null; ganancia?: number | string | null }>,
    { activas: salidasActivasCount, pendientesCobro: salidasPendientesCobroCount, totalOrdenes: salidasFinalizadasPeriodo.length + salidasActivasCount + salidasPendientesCobroCount },
    basesVigentes,
  );
  const instalacionesHistorico = resumirInstalaciones(
    salidasFinalizadasTodas as Array<{ id: number; cobrado?: number | string | null; invertido?: number | string | null; descuento_factura?: number | string | null; ganancia?: number | string | null }>,
    { activas: salidasActivasCount, pendientesCobro: salidasPendientesCobroCount, totalOrdenes: salidasTodas.length },
    basesVigentes,
  );

  // Escuelas (consumos operativos) & Clientes individuales (liquidaciones que sí son ingreso de caja)
  const consumosVigentes = consumosRes.data.filter((fila) => fila.anulado !== true);
  const consumosEscolaresTotal = sumar(consumosVigentes, 'monto');

  const liquidaciones = liquidacionesRes.data;
  const liquidacionesTotal = sumar(liquidaciones, 'monto');
  let liqPendientes = 0;
  let liqPendienteMonto = 0;
  for (const fila of liquidaciones) {
    const m = numero(fila.monto as number | string | null | undefined);
    if (m > 0 && !basesVigentes.has(`escuelas:liquidacion:${fila.id}`)) {
      liqPendientes += 1;
      liqPendienteMonto += m;
    }
  }

  // Librería
  const ventasActivas = ventasRes.data.filter((fila) => fila.estado === 'activa');
  const ventasLibreriaTotal = sumar(ventasActivas, 'total');
  let ventasPendientes = 0;
  let ventasPendienteMonto = 0;
  for (const fila of ventasActivas) {
    const m = numero(fila.total as number | string | null | undefined);
    if (m > 0 && !basesVigentes.has(`libreria:venta:${fila.id}`)) {
      ventasPendientes += 1;
      ventasPendienteMonto += m;
    }
  }

  // Manuales
  const otrosIngresosTotal = sumar(otrosIngresosRes.data, 'monto');
  const costosManualesTotal = sumar(costosManualesRes.data, 'monto');

  const recibosGasto = (gastosFijosRegistrosRes.data ?? []) as unknown as FilaReciboGasto[];
  const origenesRecibos = new Set(recibosGasto.flatMap((fila) => [
    `gasto-fijo-factura:${fila.gasto_fijo_id}:${fila.periodo}`,
    `gasto-fijo:${fila.gasto_fijo_id}:${fila.periodo}`,
  ]));
  const filasGraficaGastos: FilaDistribucionGasto[] = [
    ...recibosGasto.map((fila) => {
      const relacion = Array.isArray(fila.finanzas_gastos_fijos) ? fila.finanzas_gastos_fijos[0] : fila.finanzas_gastos_fijos;
      return {
        categoria: relacion?.descripcion ?? 'Gastos fijos',
        pagadoA: fila.pagado_a,
        monto: numero(fila.monto),
      };
    }),
    ...costosManualesRes.data.map((fila) => ({
      categoria: 'Otros costos',
      pagadoA: typeof fila.pagado_a === 'string' ? fila.pagado_a : null,
      monto: numero(fila.monto as number | string | null | undefined),
    })),
    ...filasMayor
      .filter((fila) => fila.tipo === 'gasto' && !origenesRecibos.has(fila.origen_id))
      .map((fila) => ({
        categoria: 'Otros gastos',
        pagadoA: null,
        monto: numero(fila.debe) - numero(fila.haber),
      })),
    ...filasMayor
      .filter((fila) => fila.tipo === 'costo' && !['manual', 'instalacion'].includes(fila.origen_modulo))
      .map((fila) => ({
        categoria: 'Otros costos',
        pagadoA: null,
        monto: numero(fila.debe) - numero(fila.haber),
      })),
    ...salidasFinalizadasPeriodo.map((fila) => ({
      categoria: 'Inversión · Instalaciones',
      pagadoA: null,
      monto: numero(fila.invertido as number | string | null | undefined),
    })),
  ];

  // Taller (SOLO nota informativa externa; no entra en totales ni contabilidad de Finanzas)
  const tallerPeriodoTotal = tallerEntregadasRes.error ? 0 : sumar(tallerEntregadasRes.data, 'monto_cobrado');
  const tallerPeriodoCount = tallerEntregadasRes.error ? 0 : tallerEntregadasRes.data.length;

  // Totales ejecutivos del periodo
  const totalCobradoPeriodo = Math.round((liquidacionesTotal + ventasLibreriaTotal + instalacionesPeriodo.cobrado + otrosIngresosTotal) * 100) / 100;
  const totalInvertidoYGastosPeriodo = Math.round((instalacionesPeriodo.invertido + instalacionesPeriodo.descuentoFactura + costosManualesTotal + resumenLibro.gastos) * 100) / 100;
  const utilidadEstimadaPeriodo = Math.round((totalCobradoPeriodo - totalInvertidoYGastosPeriodo) * 100) / 100;
  const ahorroObligatorioEstimado = calcularMontoObligatorio(utilidadEstimadaPeriodo, PORCENTAJE_AHORRO_OBLIGATORIO);
  const inversionObligatoriaEstimada = calcularMontoObligatorio(utilidadEstimadaPeriodo, PORCENTAJE_FONDO_INVERSION_OBLIGATORIO);

  const pendientesIngresoTotal = instalacionesPeriodo.ingresosPendientes + liqPendientes + ventasPendientes;
  const montoPendienteIngresoTotal = Math.round((instalacionesPeriodo.montoPendienteIngreso + liqPendienteMonto + ventasPendienteMonto) * 100) / 100;
  const contabilizadosPeriodoCount = new Set(filasMayor.map((fila) => `${fila.fecha}|${fila.origen_id}`)).size;

  const apartados = apartadosRes.data ?? [];
  const depositosPeriodo = apartadosPeriodoRes.data ?? [];
  const ahorroDepositadoPeriodo = depositosPeriodo
    .filter((fila) => fila.tipo_fondo === 'ahorro')
    .reduce((total, fila) => total + numero(fila.monto), 0);
  const inversionDepositadaPeriodo = depositosPeriodo
    .filter((fila) => fila.tipo_fondo === 'inversion')
    .reduce((total, fila) => total + numero(fila.monto), 0);
  const progresoAhorro = ahorroObligatorioEstimado > 0
    ? Math.min(100, Math.round((ahorroDepositadoPeriodo / ahorroObligatorioEstimado) * 100))
    : (ahorroDepositadoPeriodo > 0 ? 100 : 0);
  const progresoInversion = inversionObligatoriaEstimada > 0
    ? Math.min(100, Math.round((inversionDepositadaPeriodo / inversionObligatoriaEstimada) * 100))
    : (inversionDepositadaPeriodo > 0 ? 100 : 0);

  const vencimientos = ((gastosFijosRes.data ?? []) as GastoFijoVencible[])
    .map((gasto) => ({ gasto, fecha: proximoVencimiento(gasto, hoy) }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .slice(0, 6);

  // Filas unificadas para la tabla filtrable
  const movimientos: FilaMovimientoDashboard[] = [
    ...salidasFinalizadasPeriodo.map((fila) => {
      const id = Number(fila.id);
      const cobrado = numero(fila.cobrado as number | string | null | undefined);
      const invertido = numero(fila.invertido as number | string | null | undefined);
      const descuento = numero(fila.descuento_factura as number | string | null | undefined);
      const ganancia = numero(fila.ganancia as number | string | null | undefined);
      const asientoIngresoId = basesVigentes.get(`instalacion:salida:${id}`) ?? null;
      const asientoCostoId = basesVigentes.get(`instalacion:costo-salida:${id}`) ?? null;
      const requiereIngreso = cobrado > 0;
      const requiereCosto = invertido > 0;
      let estadoLibro: FilaMovimientoDashboard['estadoLibro'] = 'operativo';
      if (requiereIngreso || requiereCosto) {
        const ingresoOk = !requiereIngreso || asientoIngresoId !== null;
        const costoOk = !requiereCosto || asientoCostoId !== null;
        estadoLibro = ingresoOk && costoOk ? 'contabilizado' : 'pendiente';
      }
      const fechaIso = fechaISOGuatemala(fila.fecha_fin) ?? '';
      return {
        clave: `inst-${id}`,
        fechaOrden: fechaIso,
        fecha: fechaCorta(fila.fecha_fin),
        modulo: 'instalacion' as const,
        moduloEtiqueta: 'Instalaciones',
        registro: texto(fila, 'numero', `OT-${id}`),
        detalle: [texto(fila, 'nombre_cliente', ''), texto(fila, 'lugar', '')].filter((v) => v && v !== '—').join(' · ') || 'Orden finalizada',
        estadoOrigen: 'Finalizada',
        monto: cobrado,
        invertido,
        descuento,
        ganancia,
        estadoLibro,
        asientoId: asientoIngresoId,
        asientoCostoId,
      };
    }),
    ...liquidaciones.map((fila) => {
      const id = Number(fila.id);
      const monto = numero(fila.monto as number | string | null | undefined);
      const asientoId = basesVigentes.get(`escuelas:liquidacion:${id}`) ?? null;
      return {
        clave: `liq-${id}`,
        fechaOrden: fechaISOGuatemala(fila.fecha) ?? '',
        fecha: fechaCorta(fila.fecha),
        modulo: 'clientes' as const,
        moduloEtiqueta: 'Clientes',
        registro: `Liquidación #${id}`,
        detalle: [fila.cliente_id ? `Cliente #${texto(fila, 'cliente_id')}` : '', texto(fila, 'descripcion', '')].filter(Boolean).join(' · ') || 'Abono de cliente',
        estadoOrigen: 'Registrada',
        monto,
        invertido: null,
        descuento: null,
        ganancia: null,
        estadoLibro: (monto > 0 ? (asientoId !== null ? 'contabilizado' : 'pendiente') : 'operativo') as FilaMovimientoDashboard['estadoLibro'],
        asientoId,
      };
    }),
    ...consumosRes.data.map((fila) => ({
      clave: `cons-${fila.id}`,
      fechaOrden: fechaISOGuatemala(fila.fecha) ?? '',
      fecha: fechaCorta(fila.fecha),
      modulo: 'escuelas' as const,
      moduloEtiqueta: 'Escuelas',
      registro: `Consumo #${texto(fila, 'id')}`,
      detalle: [texto(fila, 'catedratico', ''), texto(fila, 'descripcion', '')].filter((v) => v && v !== '—').join(' · ') || 'Consumo escolar',
      estadoOrigen: fila.anulado === true ? 'Anulado' : 'Consumo',
      monto: numero(fila.monto as number | string | null | undefined),
      invertido: null,
      descuento: null,
      ganancia: null,
      estadoLibro: fila.anulado === true ? ('anulado' as const) : ('operativo' as const),
      asientoId: null,
    })),
    ...ventasRes.data.map((fila) => {
      const id = Number(fila.id);
      const monto = numero(fila.total as number | string | null | undefined);
      const anulada = fila.estado !== 'activa';
      const asientoId = basesVigentes.get(`libreria:venta:${id}`) ?? null;
      return {
        clave: `venta-${id}`,
        fechaOrden: fechaISOGuatemala(fila.creado_en) ?? '',
        fecha: fechaCorta(fila.creado_en),
        modulo: 'libreria' as const,
        moduloEtiqueta: 'Librería',
        registro: `Venta #${texto(fila, 'numero', String(id))}`,
        detalle: texto(fila, 'notas', 'Venta de artículos'),
        estadoOrigen: anulada ? 'Anulada' : 'Activa',
        monto,
        invertido: null,
        descuento: null,
        ganancia: null,
        estadoLibro: (anulada ? 'anulado' : (asientoId !== null ? 'contabilizado' : 'pendiente')) as FilaMovimientoDashboard['estadoLibro'],
        asientoId,
      };
    }),
    ...otrosIngresosRes.data.map((fila) => ({
      clave: `ing-manual-${fila.id}`,
      fechaOrden: fechaISOGuatemala(fila.fecha) ?? '',
      fecha: fechaCorta(fila.fecha),
      modulo: 'manual' as const,
      moduloEtiqueta: 'Otro ingreso',
      registro: `Ingreso #${texto(fila, 'id')}`,
      detalle: texto(fila, 'descripcion', 'Ingreso manual'),
      estadoOrigen: 'Registrado',
      monto: numero(fila.monto as number | string | null | undefined),
      invertido: null,
      descuento: null,
      ganancia: null,
      estadoLibro: fila.asiento_id ? ('contabilizado' as const) : ('pendiente' as const),
      asientoId: fila.asiento_id ? Number(fila.asiento_id) : null,
    })),
    ...costosManualesRes.data.map((fila) => ({
      clave: `costo-manual-${fila.id}`,
      fechaOrden: fechaISOGuatemala(fila.fecha) ?? '',
      fecha: fechaCorta(fila.fecha),
      modulo: 'manual' as const,
      moduloEtiqueta: 'Costo manual',
      registro: `Costo #${texto(fila, 'id')}`,
      detalle: texto(fila, 'descripcion', 'Costo registrado'),
      estadoOrigen: 'Registrado',
      monto: 0,
      invertido: numero(fila.monto as number | string | null | undefined),
      descuento: null,
      ganancia: null,
      estadoLibro: fila.asiento_id ? ('contabilizado' as const) : ('pendiente' as const),
      asientoId: fila.asiento_id ? Number(fila.asiento_id) : null,
    })),
  ].sort((a, b) => b.fechaOrden.localeCompare(a.fechaOrden));

  const pctCobrosSync = instalacionesPeriodo.finalizadas > 0
    ? (() => {
      const totalRequeridos = instalacionesPeriodo.ingresosContabilizados + instalacionesPeriodo.ingresosPendientes;
      return totalRequeridos > 0 ? Math.round((instalacionesPeriodo.ingresosContabilizados / totalRequeridos) * 100) : 100;
    })()
    : 100;

  return (
    <div className="fin-dashboard">
      <header className="fin-dash-header">
        <div>
          <span className="fin-eyebrow">MÓDULO FINANZAS · GTQ</span>
          <h1>Panel financiero</h1>
          <p>Mostrando <strong>{etiquetaRangoLegible(desde, hasta)}</strong>. Cobros, inversión, utilidad y sincronización real con el Libro Mayor.</p>
        </div>

        <div className="fin-dash-controls">
          <nav className="fin-presets" aria-label="Rangos rápidos">
            {presets.map((preset) => {
              const activo = preset.desde === desde && preset.hasta === hasta;
              return (
                <Link
                  key={preset.id}
                  href={`/finanzas?desde=${preset.desde}&hasta=${preset.hasta}`}
                  className={`fin-preset${activo ? ' active' : ''}`}
                >
                  {preset.etiqueta}
                </Link>
              );
            })}
          </nav>
          <form className="fin-date-bar" method="get" action="/finanzas">
            <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
            <label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
            <button className="fin-boton" type="submit">Aplicar</button>
          </form>
        </div>
      </header>

      {errorCritico ? <p className="fin-aviso fin-error">No se pudieron cargar los datos contables del periodo. Inténtalo de nuevo.</p> : null}
      {errorFuentes ? <p className="fin-aviso fin-error">Una o más fuentes operativas no pudieron cargarse por completo.</p> : null}

      <DashboardSyncBanner
        desde={desde}
        hasta={hasta}
        periodoAbierto={periodoAbierto}
        pendientesIngreso={pendientesIngresoTotal}
        montoPendienteIngreso={montoPendienteIngresoTotal}
        pendientesCosto={instalacionesPeriodo.costosPendientes}
        montoPendienteCosto={instalacionesPeriodo.montoPendienteCosto}
        contabilizadosCount={contabilizadosPeriodoCount}
      />

      <section className="fin-kpi-grid" aria-label="Indicadores principales del periodo">
        <article className="fin-kpi-card fin-kpi-ingreso">
          <span className="fin-kpi-label">Total cobrado (periodo)</span>
          <strong className="fin-kpi-value fin-mono">{quetzal(totalCobradoPeriodo)}</strong>
          <div className="fin-kpi-foot">
            <span>Libro Mayor: <b className="fin-mono">{quetzal(resumenLibro.ingresosTotales)}</b></span>
          </div>
        </article>

        <article className="fin-kpi-card fin-kpi-costo">
          <span className="fin-kpi-label">Invertido, costos y gastos</span>
          <strong className="fin-kpi-value fin-mono">{quetzal(totalInvertidoYGastosPeriodo)}</strong>
          <div className="fin-kpi-foot">
            <span>Libro Mayor: <b className="fin-mono">{quetzal(resumenLibro.costos + resumenLibro.gastos)}</b></span>
          </div>
        </article>

        <article className={`fin-kpi-card ${utilidadEstimadaPeriodo >= 0 ? 'fin-kpi-utilidad' : 'fin-kpi-alerta-card'}`}>
          <span className="fin-kpi-label">Utilidad neta del periodo</span>
          <strong className="fin-kpi-value fin-mono">{quetzal(utilidadEstimadaPeriodo)}</strong>
          <div className="fin-kpi-foot">
            <span>Contabilizada: <b className="fin-mono">{quetzal(resumenLibro.utilidadNeta)}</b></span>
          </div>
        </article>

        <article className="fin-kpi-card fin-kpi-ahorro">
          <span className="fin-kpi-label">Ahorro obligatorio ({PORCENTAJE_AHORRO_OBLIGATORIO}%)</span>
          <strong className="fin-kpi-value fin-mono">{quetzal(ahorroObligatorioEstimado)}</strong>
          <div className="fin-kpi-foot">
            <span>Depositado en el período: <b className="fin-mono">{quetzal(ahorroDepositadoPeriodo)}</b></span>
          </div>
          <div className="fin-progress" aria-label={`Progreso de ahorro: ${progresoAhorro}%`}>
            <span style={{ width: `${progresoAhorro}%` }} />
          </div>
        </article>

        <article className="fin-kpi-card fin-kpi-inversion">
          <span className="fin-kpi-label">Fondo de inversión obligatorio ({PORCENTAJE_FONDO_INVERSION_OBLIGATORIO}%)</span>
          <strong className="fin-kpi-value fin-mono">{quetzal(inversionObligatoriaEstimada)}</strong>
          <div className="fin-kpi-foot">
            <span>Depositado en el período: <b className="fin-mono">{quetzal(inversionDepositadaPeriodo)}</b></span>
          </div>
          <div className="fin-progress" aria-label={`Progreso del fondo de inversión: ${progresoInversion}%`}>
            <span style={{ width: `${progresoInversion}%` }} />
          </div>
        </article>
      </section>

      <DashboardGastosChart filas={filasGraficaGastos} />

      <section className="fin-card fin-inst-panel" aria-label="Resumen de Instalaciones en Finanzas">
        <div className="fin-inst-top">
          <div>
            <span className="fin-eyebrow">INSTALACIONES · SINCRONIZADO POR FECHA DE FINALIZACIÓN</span>
            <h2>Total cobrado e invertido</h2>
            <p className="fin-subtexto">Comparación exacta entre el rango seleccionado y el acumulado histórico de Instalaciones.</p>
          </div>
          <Link href="/instalaciones/salidas" className="fin-boton-secundario">Abrir Instalaciones ↗</Link>
        </div>

        <div className="fin-inst-cols">
          <div className="fin-inst-box fin-inst-box-primary">
            <div className="fin-inst-box-head">
              <h3>Periodo seleccionado</h3>
              <span>{instalacionesPeriodo.finalizadas} {instalacionesPeriodo.finalizadas === 1 ? 'orden finalizada' : 'órdenes finalizadas'}</span>
            </div>
            <div className="fin-inst-metrics">
              <div><small>Total cobrado</small><strong className="fin-mono">{quetzal(instalacionesPeriodo.cobrado)}</strong></div>
              <div><small>Total invertido</small><strong className="fin-mono">{quetzal(instalacionesPeriodo.invertido)}</strong></div>
              <div><small>Desc. factura (5%)</small><strong className="fin-mono">{quetzal(instalacionesPeriodo.descuentoFactura)}</strong></div>
              <div className="fin-inst-net"><small>Ganancia neta</small><strong className="fin-mono">{quetzal(instalacionesPeriodo.ganancia)}</strong></div>
            </div>
            <div className="fin-inst-sync-meta">
              <div className="fin-progress fin-progress-sm"><span style={{ width: `${pctCobrosSync}%` }} /></div>
              <small>
                Libro Mayor: <b>{instalacionesPeriodo.ingresosContabilizados}/{instalacionesPeriodo.ingresosContabilizados + instalacionesPeriodo.ingresosPendientes}</b> cobros ·{' '}
                <b>{instalacionesPeriodo.costosContabilizados}/{instalacionesPeriodo.costosContabilizados + instalacionesPeriodo.costosPendientes}</b> costos
              </small>
            </div>
          </div>

          <div className="fin-inst-box">
            <div className="fin-inst-box-head">
              <h3>Acumulado histórico</h3>
              <span>{instalacionesHistorico.finalizadas} finalizadas · {salidasActivasCount} activas · {salidasPendientesCobroCount} por cobrar</span>
            </div>
            <div className="fin-inst-metrics">
              <div><small>Total cobrado</small><strong className="fin-mono">{quetzal(instalacionesHistorico.cobrado)}</strong></div>
              <div><small>Total invertido</small><strong className="fin-mono">{quetzal(instalacionesHistorico.invertido)}</strong></div>
              <div><small>Desc. factura (5%)</small><strong className="fin-mono">{quetzal(instalacionesHistorico.descuentoFactura)}</strong></div>
              <div className="fin-inst-net"><small>Ganancia neta</small><strong className="fin-mono">{quetzal(instalacionesHistorico.ganancia)}</strong></div>
            </div>
            <div className="fin-inst-sync-meta">
              <small>
                Coincide con los totales de <b>Órdenes de trabajo</b> en Instalaciones.{' '}
                {instalacionesHistorico.ingresosPendientes > 0 ? (
                  <Link href={`/finanzas?desde=2025-01-01&hasta=${hoy}`}>Ver histórico →</Link>
                ) : null}
              </small>
            </div>
          </div>
        </div>
      </section>

      <section className="fin-modules-grid" aria-label="Resumen por módulo">
        <article className="fin-mod-card">
          <div className="fin-mod-card-head">
            <span className="fin-mod-badge fin-mod-clientes">Clientes</span>
            <small>{liquidaciones.length} {liquidaciones.length === 1 ? 'pago' : 'pagos'}</small>
          </div>
          <h3>Liquidaciones de clientes</h3>
          <strong className="fin-mod-amount fin-mono">{quetzal(liquidacionesTotal)}</strong>
          <div className="fin-mod-meta">
            <span>Libro Mayor: <b className="fin-mono">{quetzal(ingresoLibroPorModulo.get('escuelas') ?? 0)}</b></span>
            {liqPendientes > 0 ? <span className="fin-pill fin-pill-warn">{liqPendientes} pend.</span> : null}
          </div>
        </article>

        <article className="fin-mod-card">
          <div className="fin-mod-card-head">
            <span className="fin-mod-badge fin-mod-escuelas">Escuelas</span>
            <small>{consumosVigentes.length} consumos</small>
          </div>
          <h3>Consumos operativos</h3>
          <strong className="fin-mod-amount fin-mono">{quetzal(consumosEscolaresTotal)}</strong>
          <div className="fin-mod-meta">
            <span>Actividad contra presupuesto escolar</span>
          </div>
        </article>

        <article className="fin-mod-card">
          <div className="fin-mod-card-head">
            <span className="fin-mod-badge fin-mod-libreria">Librería</span>
            <small>{ventasActivas.length} ventas</small>
          </div>
          <h3>Ventas de librería</h3>
          <strong className="fin-mod-amount fin-mono">{quetzal(ventasLibreriaTotal)}</strong>
          <div className="fin-mod-meta">
            <span>Libro Mayor: <b className="fin-mono">{quetzal(ingresoLibroPorModulo.get('libreria') ?? 0)}</b></span>
            {ventasPendientes > 0 ? <span className="fin-pill fin-pill-warn">{ventasPendientes} pend.</span> : null}
          </div>
        </article>

        <article className="fin-mod-card">
          <div className="fin-mod-card-head">
            <span className="fin-mod-badge fin-mod-manual">Manual</span>
            <Link href="/finanzas/contabilidad" className="fin-inline-link">Libro Mayor ↗</Link>
          </div>
          <h3>Otros ingresos y costos</h3>
          <strong className="fin-mod-amount fin-mono">{quetzal(otrosIngresosTotal)}</strong>
          <div className="fin-mod-meta">
            <span>Costos manuales: <b className="fin-mono">{quetzal(costosManualesTotal)}</b></span>
            <span>Gastos: <b className="fin-mono">{quetzal(resumenLibro.gastos)}</b></span>
            {(costoLibroPorModulo.get('instalacion') ?? 0) > 0 ? (
              <span>Costo Inst. en mayor: <b className="fin-mono">{quetzal(costoLibroPorModulo.get('instalacion') ?? 0)}</b></span>
            ) : null}
          </div>
        </article>
      </section>

      <DashboardMovimientos filas={movimientos} />

      <section className="fin-secondary-grid" aria-label="Fondos obligatorios y vencimientos">
        <div className="fin-secondary-col">
          <PanelAhorro hoy={hoy} />
          <article className="fin-card">
            <h2>Depósitos recientes</h2>
            {apartados.length ? (
              <div className="fin-tabla-wrap">
                <table className="fin-tabla">
                  <thead><tr><th>Fecha</th><th>Fondo</th><th>Descripción</th><th className="fin-num">Monto</th></tr></thead>
                  <tbody>
                    {apartados.map((fila) => (
                      <tr key={fila.id}>
                        <td className="fin-mono">{fechaCorta(fila.fecha)}</td>
                        <td>{fila.tipo_fondo === 'inversion' ? 'Inversión' : 'Ahorro'}</td>
                        <td>{fila.descripcion}</td>
                        <td className="fin-mono fin-num">{quetzal(fila.monto)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="fin-vacio">Todavía no hay depósitos registrados.</p>}
          </article>
        </div>

        <article className="fin-card">
          <div className="fin-card-head-row">
            <h2>Próximos vencimientos</h2>
            <Link href="/finanzas/gastos-fijos" className="fin-inline-link">Gestionar ↗</Link>
          </div>
          {vencimientos.length ? (
            <div className="fin-tabla-wrap">
              <table className="fin-tabla">
                <thead><tr><th>Gasto</th><th>Frecuencia</th><th>Vence</th><th className="fin-num">Monto</th></tr></thead>
                <tbody>
                  {vencimientos.map((item) => (
                    <tr key={item.gasto.id}>
                      <td>{item.gasto.descripcion}</td>
                      <td>{item.gasto.periodicidad}</td>
                      <td className="fin-mono">{fechaCorta(item.fecha)}</td>
                      <td className="fin-mono fin-num">{quetzal(item.gasto.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="fin-vacio">No hay gastos fijos activos con vencimientos próximos.</p>}
        </article>
      </section>

      <footer className="fin-dash-footer">
        <p className="fin-aviso fin-nota">{MENSAJE_IVA_PENDIENTE}</p>
        {tallerPeriodoCount > 0 ? (
          <p className="fin-nota-pie">
            Referencia externa: Taller funciona por separado y no se incluye en la contabilidad ni en los totales de Finanzas ({tallerPeriodoCount} {tallerPeriodoCount === 1 ? 'orden entregada' : 'órdenes entregadas'} en el rango por {quetzal(tallerPeriodoTotal)}).
          </p>
        ) : null}
      </footer>
    </div>
  );
}
