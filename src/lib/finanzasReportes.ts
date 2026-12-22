// Cálculos de lectura para la interfaz de Finanzas (Fase 3).
// Lógica pura: sin Supabase, sin SQL y sin datos de producción.
import type { PeriodicidadGasto, EstadoGastoEsperado } from './finanzas';

export const MENSAJE_IVA_PENDIENTE = 'El IVA queda pendiente de validación contable y fiscal: los ingresos se registran como monto total no separable, sin calcular tasa.';

export interface FilaMayorContable {
  fecha: string;
  descripcion: string;
  origen_modulo: string;
  origen_id: string;
  cuenta_codigo: string;
  cuenta_nombre: string;
  tipo: string;
  debe: number | string;
  haber: number | string;
}

export interface FilaSaldoCuenta {
  codigo: string;
  nombre: string;
  tipo: string;
  total_debe: number | string;
  total_haber: number | string;
  saldo: number | string;
}

export interface EstadoResultados {
  ingresos: number;
  costos: number;
  gastos: number;
  utilidadNeta: number;
}

export interface BalanceGeneral {
  activo: number;
  pasivo: number;
  capital: number;
  utilidadNeta: number;
  totalPasivoCapital: number;
  diferencia: number;
  cuadra: boolean;
}

export interface IngresoPorModulo {
  modulo: string;
  monto: number;
}

export interface ResumenFinanzas {
  ingresosPorModulo: IngresoPorModulo[];
  costosPorModulo: IngresoPorModulo[];
  ingresosTotales: number;
  costos: number;
  gastos: number;
  utilidadNeta: number;
  porcentajeAhorro: number;
  ahorroObligatorio: number;
  porcentajeFondoInversion: number;
  fondoInversionObligatorio: number;
  tratamientoIva: 'no-separable';
}

export const PORCENTAJE_AHORRO_OBLIGATORIO = 10;
export const PORCENTAJE_FONDO_INVERSION_OBLIGATORIO = 10;

export interface GastoFijoVencible {
  id: number;
  descripcion: string;
  periodicidad: PeriodicidadGasto | string;
  monto: number | string;
  dia_pago: number;
  activo: boolean;
  creado_en: string;
}

export interface GastoEsperadoFila {
  id: number;
  fecha_estimada: string;
  descripcion: string;
  monto: number | string;
  estado: EstadoGastoEsperado | string;
  monto_real: number | null;
}

export interface ComparacionGastoEsperado extends GastoEsperadoFila {
  real: number;
  diferencia: number;
}

export interface ComparacionGastosEsperados {
  filas: ComparacionGastoEsperado[];
  presupuesto: number;
  real: number;
  diferencia: number;
}

export const ETIQUETAS_MODULO: Record<string, string> = {
  escuelas: 'Escuela',
  libreria: 'Librería',
  instalacion: 'Instalaciones',
  manual: 'Manual',
};

export interface CandidatoAsiento {
  id: number;
  estado: string;
  reversado: boolean;
}

// Devuelve el primer asiento contabilizado sin reversión vigente del listado dado.
export function elegirAsientoVigente(candidatos: readonly CandidatoAsiento[]): number | null {
  for (const candidato of candidatos) {
    if (candidato.estado === 'contabilizado' && !candidato.reversado) return candidato.id;
  }
  return null;
}

export const origenGastoEsperado = (id: number): string => `gasto-esperado:${id}`;

/**
 * Extrae el identificador base de un `origen_id` versionado del libro contable.
 * Ej: "instalacion:salida:14:v1:e60e9e331fa9cf41" -> "instalacion:salida:14"
 */
export function extraerBaseOrigenId(origenId: string): string {
  const coincidencia = /^(.+):v\d+:[0-9a-f]{8}(?:[0-9a-f]{8})?$/.exec(origenId);
  return coincidencia ? coincidencia[1] : origenId;
}

/**
 * Determina el conjunto de claves base de origen que tienen un asiento vigente
 * (contabilizado y no revertido) en el libro contable.
 */
export function basesVigentesDesdeAsientos(
  asientos: readonly { id: number; origen_modulo: string; origen_id: string; estado: string; reversa_de_id: number | null }[],
): Map<string, number> {
  const revertidos = new Set<number>();
  for (const asiento of asientos) {
    if (asiento.reversa_de_id !== null) revertidos.add(asiento.reversa_de_id);
    if (asiento.origen_modulo === 'manual' && /^reversa:\d+$/.test(asiento.origen_id)) {
      revertidos.add(Number(asiento.origen_id.slice('reversa:'.length)));
    }
  }
  const mapa = new Map<string, number>();
  for (const asiento of asientos) {
    if (asiento.estado !== 'contabilizado' || revertidos.has(asiento.id)) continue;
    if (asiento.origen_modulo === 'manual') continue;
    mapa.set(extraerBaseOrigenId(asiento.origen_id), asiento.id);
  }
  return mapa;
}

export interface ResumenInstalaciones {
  totalOrdenes: number;
  activas: number;
  pendientesCobro: number;
  finalizadas: number;
  cobrado: number;
  invertido: number;
  descuentoFactura: number;
  ganancia: number;
  ingresosContabilizados: number;
  ingresosPendientes: number;
  montoPendienteIngreso: number;
  costosContabilizados: number;
  costosPendientes: number;
  montoPendienteCosto: number;
}

export function resumirInstalaciones(
  salidasFinalizadas: readonly {
    id: number;
    cobrado?: number | string | null;
    invertido?: number | string | null;
    descuento_factura?: number | string | null;
    ganancia?: number | string | null;
  }[],
  conteosEstado: { activas?: number; pendientesCobro?: number; totalOrdenes?: number },
  basesVigentes: ReadonlyMap<string, number>,
): ResumenInstalaciones {
  let cobrado = 0;
  let invertido = 0;
  let descuentoFactura = 0;
  let ganancia = 0;
  let ingresosContabilizados = 0;
  let ingresosPendientes = 0;
  let montoPendienteIngreso = 0;
  let costosContabilizados = 0;
  let costosPendientes = 0;
  let montoPendienteCosto = 0;

  for (const salida of salidasFinalizadas) {
    const c = numero(salida.cobrado);
    const inv = numero(salida.invertido);
    const desc = numero(salida.descuento_factura);
    const gan = numero(salida.ganancia);
    cobrado += c;
    invertido += inv;
    descuentoFactura += desc;
    ganancia += gan;
    if (c > 0) {
      if (basesVigentes.has(`instalacion:salida:${salida.id}`)) ingresosContabilizados += 1;
      else {
        ingresosPendientes += 1;
        montoPendienteIngreso += c;
      }
    }
    if (inv > 0) {
      if (basesVigentes.has(`instalacion:costo-salida:${salida.id}`)) costosContabilizados += 1;
      else {
        costosPendientes += 1;
        montoPendienteCosto += inv;
      }
    }
  }

  return {
    totalOrdenes: conteosEstado.totalOrdenes ?? salidasFinalizadas.length + (conteosEstado.activas ?? 0) + (conteosEstado.pendientesCobro ?? 0),
    activas: conteosEstado.activas ?? 0,
    pendientesCobro: conteosEstado.pendientesCobro ?? 0,
    finalizadas: salidasFinalizadas.length,
    cobrado: centavos(cobrado),
    invertido: centavos(invertido),
    descuentoFactura: centavos(descuentoFactura),
    ganancia: centavos(ganancia),
    ingresosContabilizados,
    ingresosPendientes,
    montoPendienteIngreso: centavos(montoPendienteIngreso),
    costosContabilizados,
    costosPendientes,
    montoPendienteCosto: centavos(montoPendienteCosto),
  };
}

/**
 * Calcula la utilidad neta acumulada a partir del balance de saldos (todas las fechas),
 * para que el Balance General cuadre aunque el Estado de Resultados esté filtrado por rango.
 */
export function utilidadAcumuladaDesdeSaldos(saldos: readonly FilaSaldoCuenta[]): number {
  let ingresos = 0;
  let costos = 0;
  let gastos = 0;
  for (const fila of saldos) {
    const saldo = numero(fila.saldo);
    if (fila.tipo === 'ingreso') ingresos += -saldo;
    else if (fila.tipo === 'costo') costos += saldo;
    else if (fila.tipo === 'gasto') gastos += saldo;
  }
  return centavos(ingresos - costos - gastos);
}

const centavos = (valor: number) => Math.round((valor + Number.EPSILON) * 100) / 100;

export const numero = (valor: number | string | null | undefined): number =>
  centavos(Number(valor ?? 0) || 0);

export function calcularMontoObligatorio(utilidadNeta: number, porcentaje: number): number {
  return utilidadNeta > 0 ? centavos(utilidadNeta * porcentaje / 100) : 0;
}

export interface FilaDistribucionGasto {
  categoria: string;
  pagadoA: string | null;
  monto: number | string;
}

export function agruparDistribucionGastos(
  filas: readonly FilaDistribucionGasto[],
  agrupacion: 'categoria' | 'persona',
): Array<{ etiqueta: string; monto: number; porcentaje: number }> {
  const montos = new Map<string, { etiqueta: string; monto: number }>();
  for (const fila of filas) {
    const monto = Number(fila.monto);
    if (!Number.isFinite(monto) || monto <= 0) continue;
    const etiqueta = agrupacion === 'persona'
      ? fila.pagadoA?.trim() || 'Sin destinatario'
      : fila.categoria.trim() || 'Otros gastos';
    const clave = etiqueta.toLocaleLowerCase('es-GT');
    const existente = montos.get(clave);
    montos.set(clave, {
      etiqueta: existente?.etiqueta ?? etiqueta,
      monto: centavos((existente?.monto ?? 0) + monto),
    });
  }
  const positivos = [...montos.values()].filter((fila) => fila.monto > 0);
  const total = positivos.reduce((suma, fila) => suma + fila.monto, 0);
  if (total <= 0) return [];
  return positivos
    .map((fila) => ({
      ...fila,
      porcentaje: Math.round((fila.monto / total) * 1000) / 10,
    }))
    .sort((a, b) => b.monto - a.monto);
}

export function quetzal(valor: number | string | null | undefined): string {
  const monto = numero(valor);
  return `Q ${monto.toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function estadoResultadosDesdeMayor(filas: readonly FilaMayorContable[]): EstadoResultados {
  let ingresos = 0;
  let costos = 0;
  let gastos = 0;
  for (const fila of filas) {
    const debe = numero(fila.debe);
    const haber = numero(fila.haber);
    const saldo = haber - debe;
    if (fila.tipo === 'ingreso') ingresos += saldo;
    else if (fila.tipo === 'costo') costos += -saldo;
    else if (fila.tipo === 'gasto') gastos += -saldo;
  }
  const redondeado = (valor: number) => centavos(valor);
  return {
    ingresos: redondeado(ingresos),
    costos: redondeado(costos),
    gastos: redondeado(gastos),
    utilidadNeta: redondeado(ingresos - costos - gastos),
  };
}

export function balanceGeneralDesdeSaldos(
  saldos: readonly FilaSaldoCuenta[],
  utilidadNeta: number,
): BalanceGeneral {
  let activo = 0;
  let pasivo = 0;
  let capital = 0;
  for (const fila of saldos) {
    const saldo = numero(fila.saldo);
    if (fila.tipo === 'activo') activo += saldo;
    else if (fila.tipo === 'pasivo') pasivo += -saldo;
    else if (fila.tipo === 'capital') capital += -saldo;
  }
  const totalPasivoCapital = centavos(pasivo + capital + utilidadNeta);
  const diferencia = centavos(activo - totalPasivoCapital);
  return {
    activo: centavos(activo),
    pasivo: centavos(pasivo),
    capital: centavos(capital),
    utilidadNeta: centavos(utilidadNeta),
    totalPasivoCapital,
    diferencia,
    cuadra: Math.round(diferencia * 100) === 0,
  };
}

export function resumenDesdeMayor(filas: readonly FilaMayorContable[]): ResumenFinanzas {
  const resultados = estadoResultadosDesdeMayor(filas);
  const montos = new Map<string, number>();
  const costosMontos = new Map<string, number>();
  for (const fila of filas) {
    const saldo = numero(fila.haber) - numero(fila.debe);
    if (fila.tipo === 'ingreso') {
      montos.set(fila.origen_modulo, centavos((montos.get(fila.origen_modulo) ?? 0) + saldo));
    } else if (fila.tipo === 'costo') {
      // Costos tienen saldo natural deudor; se reportan como monto positivo consumido.
      costosMontos.set(fila.origen_modulo, centavos((costosMontos.get(fila.origen_modulo) ?? 0) + (-saldo)));
    }
  }
  const utilidad = resultados.utilidadNeta;
  return {
    ingresosPorModulo: [...montos.entries()].map(([modulo, monto]) => ({ modulo, monto })),
    costosPorModulo: [...costosMontos.entries()].map(([modulo, monto]) => ({ modulo, monto })),
    ingresosTotales: resultados.ingresos,
    costos: resultados.costos,
    gastos: resultados.gastos,
    utilidadNeta: utilidad,
    porcentajeAhorro: PORCENTAJE_AHORRO_OBLIGATORIO,
    ahorroObligatorio: calcularMontoObligatorio(utilidad, PORCENTAJE_AHORRO_OBLIGATORIO),
    porcentajeFondoInversion: PORCENTAJE_FONDO_INVERSION_OBLIGATORIO,
    fondoInversionObligatorio: calcularMontoObligatorio(utilidad, PORCENTAJE_FONDO_INVERSION_OBLIGATORIO),
    tratamientoIva: 'no-separable',
  };
}

const partesFecha = (fecha: string): [number, number, number] | null => {
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha);
  if (!coincidencia) return null;
  return [Number(coincidencia[1]), Number(coincidencia[2]), Number(coincidencia[3])];
};

const diasEnMes = (anio: number, mes: number): number => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

const iso = (anio: number, mes: number, dia: number): string =>
  `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

function diaSemanaIso(anio: number, mes: number, dia: number): number {
  const valor = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
  return ((valor + 6) % 7) + 1;
}

function sumarDias(anio: number, mes: number, dia: number, dias: number): string {
  const valor = new Date(Date.UTC(anio, mes - 1, dia));
  valor.setUTCDate(valor.getUTCDate() + dias);
  return iso(valor.getUTCFullYear(), valor.getUTCMonth() + 1, valor.getUTCDate());
}

function proximoMensual(dia: number, hoy: string): string {
  const [anio, mes, diaActual] = partesFecha(hoy)!;
  const diasMes = diasEnMes(anio, mes);
  const candidato = Math.min(dia, diasMes);
  if (candidato >= diaActual) return iso(anio, mes, candidato);
  const mesSiguiente = mes === 12 ? 1 : mes + 1;
  const anioSiguiente = mes === 12 ? anio + 1 : anio;
  return iso(anioSiguiente, mesSiguiente, Math.min(dia, diasEnMes(anioSiguiente, mesSiguiente)));
}

function proximoQuincenal(dia: number, hoy: string): string {
  const [anio, mes, diaActual] = partesFecha(hoy)!;
  const diasMes = diasEnMes(anio, mes);
  const candidatos = [...new Set([Math.min(dia, 15), Math.min(dia + 15, diasMes)])].sort((a, b) => a - b);
  for (const candidato of candidatos) if (candidato >= diaActual) return iso(anio, mes, candidato);
  const mesSiguiente = mes === 12 ? 1 : mes + 1;
  const anioSiguiente = mes === 12 ? anio + 1 : anio;
  return iso(anioSiguiente, mesSiguiente, Math.min(dia, 15));
}

function proximoSemanal(dia: number, hoy: string): string {
  const [anio, mes, diaActual] = partesFecha(hoy)!;
  const objetivo = ((Math.min(Math.max(dia, 1), 31) - 1) % 7) + 1;
  const actual = diaSemanaIso(anio, mes, diaActual);
  return sumarDias(anio, mes, diaActual, (objetivo - actual + 7) % 7);
}

function proximoAnual(dia: number, creadoEn: string, hoy: string): string {
  const [anio] = partesFecha(hoy)!;
  const mesCreacion = Number((partesFecha(creadoEn) ?? [anio, 1, 1])[1]) || 1;
  const candidato = (anioObjetivo: number): string =>
    iso(anioObjetivo, mesCreacion, Math.min(dia, diasEnMes(anioObjetivo, mesCreacion)));
  const deEsteAnio = candidato(anio);
  if (deEsteAnio >= hoy) return deEsteAnio;
  return candidato(anio + 1);
}

export function proximoVencimiento(gasto: GastoFijoVencible, hoy: string): string {
  const dia = Number.isSafeInteger(gasto.dia_pago) ? Math.min(31, Math.max(1, gasto.dia_pago)) : 1;
  if (!partesFecha(hoy)) return hoy;
  switch (gasto.periodicidad) {
    case 'diaria': return hoy;
    case 'semanal': return proximoSemanal(dia, hoy);
    case 'quincenal': return proximoQuincenal(dia, hoy);
    case 'anual': return proximoAnual(dia, gasto.creado_en || `${hoy.slice(0, 4)}-01-01`, hoy);
    case 'mensual':
    default: return proximoMensual(dia, hoy);
  }
}

export function compararGastosEsperados(
  filas: readonly GastoEsperadoFila[],
): ComparacionGastosEsperados {
  let presupuesto = 0;
  let real = 0;
  const comparadas = filas.map((fila) => {
    const monto = numero(fila.monto);
    const pagado = fila.estado === 'pagado';
    const montoReal = pagado ? numero(fila.monto_real ?? fila.monto) : 0;
    presupuesto += monto;
    real += montoReal;
    return { ...fila, monto, real: montoReal, diferencia: centavos(montoReal - monto) };
  });
  return {
    filas: comparadas,
    presupuesto: centavos(presupuesto),
    real: centavos(real),
    diferencia: centavos(real - presupuesto),
  };
}
