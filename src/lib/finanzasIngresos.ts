// Recolección de ingresos confirmados de Escuela, Librería e Instalaciones.
// Lógica pura: no consulta Supabase ni aplica SQL. Taller queda fuera por diseño.
import type { FinanzasOrigen } from './finanzas';


export type ModuloIngreso = Extract<FinanzasOrigen, 'escuelas' | 'libreria' | 'instalacion'>;

export const MODULOS_INGRESO = ["escuelas", "libreria", "instalacion"] as const;

export const CUENTAS_INGRESO = {
  caja: '1.01',
  cuentasPorCobrar: '1.02',
  ingresos: '4.01',
} as const;

export const CUENTA_COSTO_VENTAS = '5.01';

export interface ConsumoClienteFuente {
  id: number;
  cliente_id: number;
  fecha: string;
  descripcion?: string | null;
  cantidad: number | string;
  unidad: 'fotocopias' | 'quetzales';
}

export interface LiquidacionFuente {
  id: number;
  fecha: string;
  monto: number | string;
  descripcion?: string | null;
}

export interface VentaFuente {
  id: number;
  numero?: string | number | null;
  total: number | string;
  estado: string;
  creado_en: string;
}

export interface SalidaFuente {
  id: number;
  numero?: string | number | null;
  fecha_fin: string | null;
  estado: string;
  cobrado: number | string | null;
  invertido?: number | string | null;
  ganancia?: number | string | null;
}

export interface PartidaIngreso {
  cuentaCodigo: string;
  descripcion: string;
  debe: number;
  haber: number;
}

export interface IngresoContable {
  origenModulo: ModuloIngreso;
  origenBase: string;
  fecha: string;
  descripcion: string;
  monto: number;
  moneda: 'GTQ';
  tratamientoIva: 'no-separable';
  partidas: PartidaIngreso[];
}

export interface CostoContable {
  origenModulo: 'instalacion';
  origenBase: string;
  fecha: string;
  descripcion: string;
  monto: number;
  moneda: 'GTQ';
  partidas: PartidaIngreso[];
}

export interface CostoParaRegistrar extends CostoContable {
  origenId: string;
  version: number;
}

export interface IngresoParaRegistrar extends IngresoContable {
  origenId: string;
  version: number;
}

export interface AsientoIngreso {
  id: number;
  fecha: string;
  descripcion: string;
  origenModulo: FinanzasOrigen;
  origenId: string;
  estado: 'borrador' | 'contabilizado';
  reversaDeId: number | null;
}

export type AccionIngreso =
  | { tipo: 'registrar'; ingreso: IngresoParaRegistrar }
  | { tipo: 'publicar'; asientoId: number; origenBase: string }
  | { tipo: 'revertir'; asientoId: number; fecha: string; motivo: string; origenBase: string }
  | { tipo: 'omitir'; origenBase: string; asientoId: number };

export type AccionCosto =
  | { tipo: 'registrar'; costo: CostoParaRegistrar }
  | { tipo: 'publicar'; asientoId: number; origenBase: string }
  | { tipo: 'revertir'; asientoId: number; fecha: string; motivo: string; origenBase: string }
  | { tipo: 'omitir'; origenBase: string; asientoId: number };

export interface AdaptadorIngresos {
  consumosClientes(desde: string, hasta: string): Promise<ConsumoClienteFuente[]>;
  liquidaciones(desde: string, hasta: string): Promise<LiquidacionFuente[]>;
  ventas(desde: string, hasta: string): Promise<VentaFuente[]>;
  salidas(desde: string, hasta: string): Promise<SalidaFuente[]>;
  consumoClientePorId(id: number): Promise<ConsumoClienteFuente | null>;
  liquidacionPorId(id: number): Promise<LiquidacionFuente | null>;
  ventaPorId(id: number): Promise<VentaFuente | null>;
  salidaPorId(id: number): Promise<SalidaFuente | null>;
  cuentas(): Promise<Record<string, number>>;
  asientos(modulos: readonly FinanzasOrigen[]): Promise<AsientoIngreso[]>;
  registrar(ingreso: IngresoParaRegistrar, cuentas: Record<string, number>): Promise<number>;
  publicar(asientoId: number): Promise<void>;
  revertir(asientoId: number, fecha: string, motivo: string): Promise<number>;
}

export interface AdaptadorCostosInstalaciones {
  salidas(desde: string, hasta: string): Promise<SalidaFuente[]>;
  salidaPorId(id: number): Promise<SalidaFuente | null>;
  cuentas(): Promise<Record<string, number>>;
  asientos(modulos: readonly FinanzasOrigen[]): Promise<AsientoIngreso[]>;
  registrar(costo: CostoParaRegistrar, cuentas: Record<string, number>): Promise<number>;
  publicar(asientoId: number): Promise<void>;
  revertir(asientoId: number, fecha: string, motivo: string): Promise<number>;
}

export interface ResultadoIngresos {
  desde: string | null;
  hasta: string | null;
  registros: number;
  reversiones: number;
  omitidos: number;
  acciones: AccionIngreso[];
}

interface OpcionesSincronizacion {
  desde: string;
  hasta: string;
  fechaReversion: string;
}

interface OpcionesEvento {
  modulo: ModuloIngreso;
  id: number;
  fechaReversion: string;
  tipoEscuela?: 'consumo' | 'liquidacion';
}

const esEnteroPositivo = (valor: unknown): valor is number =>
  typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0;

export const esISODate = (valor: unknown): boolean =>
  typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor);

export function validarRango(desde: string, hasta: string): string | null {
  if (!esISODate(desde) || !esISODate(hasta)) return 'Selecciona un rango de fechas válido.';
  if (desde > hasta) return 'La fecha de inicio no puede ser posterior a la fecha de fin.';
  return null;
}

function fechaDesdeValor(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor) return null;
  if (esISODate(valor)) return valor;
  if (valor.length < 11) return null;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guatemala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fecha);
}

export function fechaActualGuatemala(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guatemala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function montoPositivo(valor: unknown): number | null {
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero <= 0 || numero > 9_999_999_999.99) return null;
  return Math.round((numero + Number.EPSILON) * 100) / 100;
}

function texto(valor: unknown, max = 200): string {
  return typeof valor === 'string' ? valor.trim().slice(0, max) : '';
}

export function baseOrigenId(modulo: ModuloIngreso, id: number): string {
  const prefijo = modulo === 'escuelas'
    ? 'escuelas:liquidacion'
    : modulo === 'libreria'
      ? 'libreria:venta'
      : 'instalacion:salida';
  return `${prefijo}:${id}`;
}

export function baseOrigenConsumoClienteId(id: number): string {
  return `escuelas:consumo:${id}`;
}

export function baseOrigenCostoInstalacion(id: number): string {
  return `instalacion:costo-salida:${id}`;
}

function firmaContenido(ingreso: Pick<IngresoContable, 'origenBase' | 'fecha' | 'monto' | 'descripcion' | 'partidas'>): string {
  const contenidoBase = [
    ingreso.origenBase,
    ingreso.fecha,
    Math.round(ingreso.monto * 100),
    ingreso.descripcion,
  ];
  const cuentas = ingreso.partidas.map((partida) => partida.cuentaCodigo);
  const contenido = JSON.stringify(
    cuentas.length === 2 && cuentas[0] === CUENTAS_INGRESO.caja && cuentas[1] === CUENTAS_INGRESO.ingresos
      ? contenidoBase
      : [...contenidoBase, cuentas],
  );
  // FNV-1a 64 bits (dos huellas de 32 bits) para reducir colisiones en origen_id versionado.
  let hashA = 0x811c9dc5;
  let hashB = 0x811c9dc5 ^ contenido.length;
  for (let index = 0; index < contenido.length; index += 1) {
    const codigo = contenido.charCodeAt(index);
    hashA ^= codigo;
    hashA = Math.imul(hashA, 0x01000193) >>> 0;
    hashB ^= codigo + index;
    hashB = Math.imul(hashB, 0x01000193) >>> 0;
  }
  return `${hashA.toString(16).padStart(8, '0')}${hashB.toString(16).padStart(8, '0')}`;
}

function versionDesdeOrigenId(origenId: string, base: string): { version: number; firma: string } | null {
  if (!origenId.startsWith(`${base}:v`)) return null;
  // Compatibilidad: versiones previas usaban firma FNV-1a de 8 hex; nuevas usan 16 hex.
  const coincidencia = origenId.slice(base.length + 2).match(/^(\d+):([0-9a-f]{8}(?:[0-9a-f]{8})?)$/);
  if (!coincidencia) return null;
  return { version: Number(coincidencia[1]), firma: coincidencia[2] };
}

function baseDesdeOrigenId(origenId: string): string | null {
  const coincidencia = origenId.match(/^(.+):v\d+:[0-9a-f]{8}(?:[0-9a-f]{8})?$/);
  const base = coincidencia ? coincidencia[1] : origenId;
  return base.length > 0 ? base : null;
}

function partidasCobro(monto: number, descripcion: string): PartidaIngreso[] {
  return [
    { cuentaCodigo: CUENTAS_INGRESO.caja, descripcion: 'Cobro recibido', debe: monto, haber: 0 },
    { cuentaCodigo: CUENTAS_INGRESO.ingresos, descripcion, debe: 0, haber: monto },
  ];
}

function partidasLiquidacionCliente(monto: number, descripcion: string): PartidaIngreso[] {
  return [
    { cuentaCodigo: CUENTAS_INGRESO.caja, descripcion: 'Cobro recibido', debe: monto, haber: 0 },
    { cuentaCodigo: CUENTAS_INGRESO.cuentasPorCobrar, descripcion, debe: 0, haber: monto },
  ];
}

function partidasConsumoCliente(monto: number, descripcion: string): PartidaIngreso[] {
  return [
    { cuentaCodigo: CUENTAS_INGRESO.cuentasPorCobrar, descripcion, debe: monto, haber: 0 },
    { cuentaCodigo: CUENTAS_INGRESO.ingresos, descripcion, debe: 0, haber: monto },
  ];
}

function partidasCostoInstalacion(monto: number, descripcion: string): PartidaIngreso[] {
  return [
    { cuentaCodigo: CUENTA_COSTO_VENTAS, descripcion, debe: monto, haber: 0 },
    { cuentaCodigo: CUENTAS_INGRESO.caja, descripcion: 'Pago de costo de instalación', debe: 0, haber: monto },
  ];
}

function ingresoBase(
  origenModulo: ModuloIngreso,
  origenBase: string,
  fecha: string,
  descripcion: string,
  monto: number,
  partidas: PartidaIngreso[] = partidasCobro(monto, descripcion),
): IngresoContable {
  return {
    origenModulo,
    origenBase,
    fecha,
    descripcion: descripcion.slice(0, 500),
    monto,
    moneda: 'GTQ',
    tratamientoIva: 'no-separable',
    partidas,
  };
}

export function ingresoDesdeLiquidacion(row: LiquidacionFuente): IngresoContable | null {
  if (!esEnteroPositivo(row.id)) return null;
  const fecha = fechaDesdeValor(row.fecha);
  const monto = montoPositivo(row.monto);
  if (!fecha || !monto) return null;
  const detalle = texto(row.descripcion) || 'Liquidación registrada';
  const descripcion = `Cobro de liquidación ${row.id}: ${detalle}`;
  return ingresoBase('escuelas', baseOrigenId('escuelas', row.id), fecha, descripcion, monto, partidasLiquidacionCliente(monto, descripcion));
}

export function ingresoDesdeConsumoCliente(row: ConsumoClienteFuente): IngresoContable | null {
  if (!esEnteroPositivo(row.id) || !esEnteroPositivo(row.cliente_id)) return null;
  const fecha = fechaDesdeValor(row.fecha);
  const cantidad = montoPositivo(row.cantidad);
  if (!fecha || !cantidad || !['fotocopias', 'quetzales'].includes(row.unidad)) return null;
  const monto = montoPositivo(row.unidad === 'quetzales' ? cantidad : cantidad / 4);
  if (!monto) return null;
  const detalle = texto(row.descripcion) || 'Consumo registrado';
  const descripcion = `Consumo de cliente ${row.cliente_id} ${row.id}: ${detalle}`;
  return ingresoBase('escuelas', baseOrigenConsumoClienteId(row.id), fecha, descripcion, monto, partidasConsumoCliente(monto, descripcion));
}

export function ingresoDesdeVenta(row: VentaFuente): IngresoContable | null {
  if (!esEnteroPositivo(row.id) || texto(row.estado, 20).toLowerCase() !== 'activa') return null;
  const fecha = fechaDesdeValor(row.creado_en);
  const monto = montoPositivo(row.total);
  if (!fecha || !monto) return null;
  const numero = texto(row.numero, 40) || String(row.id);
  return ingresoBase('libreria', baseOrigenId('libreria', row.id), fecha, `Venta de librería ${numero}`, monto);
}

export function ingresoDesdeSalida(row: SalidaFuente): IngresoContable | null {
  if (!esEnteroPositivo(row.id) || texto(row.estado, 20).toLowerCase() !== 'finalizada') return null;
  const fecha = fechaDesdeValor(row.fecha_fin);
  const monto = montoPositivo(row.cobrado);
  if (!fecha || !monto) return null;
  const numero = texto(row.numero, 40) || String(row.id);
  return ingresoBase('instalacion', baseOrigenId('instalacion', row.id), fecha, `Cobro de instalación ${numero}`, monto);
}

export function costoDesdeSalida(row: SalidaFuente): CostoContable | null {
  if (!esEnteroPositivo(row.id) || texto(row.estado, 20).toLowerCase() !== 'finalizada') return null;
  const fecha = fechaDesdeValor(row.fecha_fin);
  const monto = montoPositivo(row.invertido);
  if (!fecha || !monto) return null;
  const numero = texto(row.numero, 40) || String(row.id);
  const descripcion = `Costo de instalación ${numero}`;
  return {
    origenModulo: 'instalacion',
    origenBase: baseOrigenCostoInstalacion(row.id),
    fecha,
    descripcion,
    monto,
    moneda: 'GTQ',
    partidas: partidasCostoInstalacion(monto, descripcion),
  };
}

export type MovimientoPlanificable = { origenBase: string; fecha: string; monto: number; descripcion: string; origenModulo: FinanzasOrigen; moneda: 'GTQ'; partidas: PartidaIngreso[]; tratamientoIva?: 'no-separable' };

function planificarMovimientos<T extends MovimientoPlanificable>(
  deseados: readonly T[],
  asientos: readonly AsientoIngreso[],
  bases: readonly string[],
  fechaReversion: string,
  construir: (deseado: T, origenId: string, version: number) => unknown,
): Array<{ tipo: 'registrar'; movimiento: unknown } | { tipo: 'publicar'; asientoId: number; origenBase: string } | { tipo: 'revertir'; asientoId: number; fecha: string; motivo: string; origenBase: string } | { tipo: 'omitir'; origenBase: string; asientoId: number }> {
  if (!esISODate(fechaReversion)) throw new Error('La fecha de reversión no es válida.');
  const revertidos = new Set<number>();
  for (const asiento of asientos) {
    if (asiento.reversaDeId !== null) revertidos.add(asiento.reversaDeId);
    if (asiento.origenModulo === 'manual' && /^reversa:\d+$/.test(asiento.origenId)) {
      revertidos.add(Number(asiento.origenId.slice('reversa:'.length)));
    }
  }
  const acciones: Array<{ tipo: 'registrar'; movimiento: unknown } | { tipo: 'publicar'; asientoId: number; origenBase: string } | { tipo: 'revertir'; asientoId: number; fecha: string; motivo: string; origenBase: string } | { tipo: 'omitir'; origenBase: string; asientoId: number }> = [];
  for (const base of bases) {
    const relevantes = asientos.filter((asiento) =>
      asiento.origenModulo !== 'manual'
      && (asiento.origenId === base || versionDesdeOrigenId(asiento.origenId, base) !== null),
    );
    const activos = relevantes.filter((asiento) => asiento.estado === 'contabilizado' && !revertidos.has(asiento.id));
    const deseado = deseados.find((ingreso) => ingreso.origenBase === base);
    const firma = deseado ? firmaContenido(deseado as unknown as IngresoContable) : null;
    const yaContabilizado = firma ? activos.find((asiento) => versionDesdeOrigenId(asiento.origenId, base)?.firma === firma) : undefined;
    const borradorPendiente = firma ? relevantes.find((asiento) => asiento.estado === 'borrador' && versionDesdeOrigenId(asiento.origenId, base)?.firma === firma) : undefined;
    for (const asiento of activos) {
      if (asiento.id === yaContabilizado?.id) continue;
      acciones.push({ tipo: 'revertir', asientoId: asiento.id, fecha: fechaReversion, motivo: deseado ? `El origen ${base} cambió; se revierte la versión anterior antes de registrar la nueva.` : `El movimiento de origen ${base} dejó de aplicar; se revierte el ingreso contabilizado.`, origenBase: base });
    }
    if (!deseado) continue;
    if (yaContabilizado) { acciones.push({ tipo: 'omitir', origenBase: base, asientoId: yaContabilizado.id }); continue; }
    if (borradorPendiente) { acciones.push({ tipo: 'publicar', asientoId: borradorPendiente.id, origenBase: base }); continue; }
    const versionMaxima = relevantes.reduce((maxima, asiento) => Math.max(maxima, versionDesdeOrigenId(asiento.origenId, base)?.version ?? 0), 0);
    const version = versionMaxima + 1;
    acciones.push({ tipo: 'registrar', movimiento: construir(deseado, `${base}:v${version}:${firmaContenido(deseado as unknown as IngresoContable)}`, version) });
  }
  return acciones;
}

export function planificarIngresos(
  deseados: readonly IngresoContable[],
  asientos: readonly AsientoIngreso[],
  bases: readonly string[],
  fechaReversion: string,
): AccionIngreso[] {
  return planificarMovimientos(deseados, asientos, bases, fechaReversion, (deseado, origenId, version) => ({ ...deseado, origenId, version })).map((accion) => {
    if (accion.tipo === 'registrar') return { tipo: 'registrar', ingreso: accion.movimiento as IngresoParaRegistrar };
    return accion;
  }) as AccionIngreso[];
}

export function planificarCostos(
  deseados: readonly CostoContable[],
  asientos: readonly AsientoIngreso[],
  bases: readonly string[],
  fechaReversion: string,
): AccionCosto[] {
  return planificarMovimientos(deseados, asientos, bases, fechaReversion, (deseado, origenId, version) => ({ ...deseado, origenId, version })).map((accion) => {
    if (accion.tipo === 'registrar') return { tipo: 'registrar', costo: accion.movimiento as CostoParaRegistrar };
    return accion;
  }) as AccionCosto[];
}

type FuentesPorRango = {
  bases: string[];
  deseados: IngresoContable[];
};

function fuentesPorRango(fuentes: {
  consumosClientes: ConsumoClienteFuente[];
  liquidaciones: LiquidacionFuente[];
  ventas: VentaFuente[];
  salidas: SalidaFuente[];
}): FuentesPorRango {
  const bases: string[] = [];
  const deseados: IngresoContable[] = [];
  const agregar = (modulo: ModuloIngreso, id: unknown, ingreso: IngresoContable | null) => {
    if (!esEnteroPositivo(id)) return;
    bases.push(baseOrigenId(modulo, id));
    if (ingreso) deseados.push(ingreso);
  };

  for (const fila of fuentes.consumosClientes) {
    if (!esEnteroPositivo(fila.id)) continue;
    bases.push(baseOrigenConsumoClienteId(fila.id));
    const ingreso = ingresoDesdeConsumoCliente(fila);
    if (ingreso) deseados.push(ingreso);
  }
  for (const fila of fuentes.liquidaciones) agregar('escuelas', fila.id, ingresoDesdeLiquidacion(fila));
  for (const fila of fuentes.ventas) agregar('libreria', fila.id, ingresoDesdeVenta(fila));
  for (const fila of fuentes.salidas) agregar('instalacion', fila.id, ingresoDesdeSalida(fila));
  return { bases: [...new Set(bases)], deseados };
}

async function ejecutar(
  adaptador: AdaptadorIngresos,
  acciones: readonly AccionIngreso[],
): Promise<ResultadoIngresos> {
  let registros = 0;
  let reversiones = 0;
  let omitidos = 0;
  let cuentas: Record<string, number> | null = null;

  for (const accion of acciones) {
    if (accion.tipo === 'revertir') {
      await adaptador.revertir(accion.asientoId, accion.fecha, accion.motivo);
      reversiones += 1;
      continue;
    }
    if (accion.tipo === 'publicar') {
      await adaptador.publicar(accion.asientoId);
      registros += 1;
      continue;
    }
    if (accion.tipo === 'omitir') {
      omitidos += 1;
      continue;
    }
    cuentas ??= await adaptador.cuentas();
    await adaptador.registrar(accion.ingreso, cuentas);
    registros += 1;
  }

  return { desde: null, hasta: null, registros, reversiones, omitidos, acciones: [...acciones] };
}

interface ResultadoCostos {
  desde: string | null;
  hasta: string | null;
  registros: number;
  reversiones: number;
  omitidos: number;
  acciones: AccionCosto[];
}

async function ejecutarCostos(
  adaptador: AdaptadorCostosInstalaciones,
  acciones: readonly AccionCosto[],
): Promise<ResultadoCostos> {
  let registros = 0;
  let reversiones = 0;
  let omitidos = 0;
  let cuentas: Record<string, number> | null = null;
  for (const accion of acciones) {
    if (accion.tipo === 'revertir') {
      await adaptador.revertir(accion.asientoId, accion.fecha, accion.motivo);
      reversiones += 1;
      continue;
    }
    if (accion.tipo === 'publicar') {
      await adaptador.publicar(accion.asientoId);
      registros += 1;
      continue;
    }
    if (accion.tipo === 'omitir') { omitidos += 1; continue; }
    cuentas ??= await adaptador.cuentas();
    await adaptador.registrar(accion.costo, cuentas);
    registros += 1;
  }
  return { desde: null, hasta: null, registros, reversiones, omitidos, acciones: [...acciones] };
}

export async function sincronizarIngresosPorRango(
  adaptador: AdaptadorIngresos,
  opciones: OpcionesSincronizacion,
): Promise<ResultadoIngresos> {
  const errorRango = validarRango(opciones.desde, opciones.hasta);
  if (errorRango) throw new Error(errorRango);
  if (!esISODate(opciones.fechaReversion)) throw new Error('La fecha de reversión no es válida.');

  const [consumosClientes, liquidaciones, ventas, salidas, asientos] = await Promise.all([
    adaptador.consumosClientes(opciones.desde, opciones.hasta),
    adaptador.liquidaciones(opciones.desde, opciones.hasta),
    adaptador.ventas(opciones.desde, opciones.hasta),
    adaptador.salidas(opciones.desde, opciones.hasta),
    adaptador.asientos([...MODULOS_INGRESO, 'manual']),
  ]);
  const { bases: basesFuente, deseados } = fuentesPorRango({ consumosClientes, liquidaciones, ventas, salidas });
  const basesAsiento = asientos
    .filter((asiento) =>
      asiento.origenModulo !== 'manual'
      && asiento.fecha >= opciones.desde
      && asiento.fecha <= opciones.hasta)
    .map((asiento) => baseDesdeOrigenId(asiento.origenId))
    .filter((base): base is string => base !== null);
  const bases = [...new Set([...basesFuente, ...basesAsiento])];
  const acciones = planificarIngresos(deseados, asientos, bases, opciones.fechaReversion);
  const resultado = await ejecutar(adaptador, acciones);
  return { ...resultado, desde: opciones.desde, hasta: opciones.hasta };
}

export async function sincronizarIngresoPorEvento(
  adaptador: AdaptadorIngresos,
  opciones: OpcionesEvento,
): Promise<ResultadoIngresos> {
  if (!MODULOS_INGRESO.includes(opciones.modulo) || !esEnteroPositivo(opciones.id)) {
    throw new Error('El evento de finanzas no es válido.');
  }
  if (!esISODate(opciones.fechaReversion)) throw new Error('La fecha de reversi?n no es v?lida.');

  const tipoEscuela = opciones.tipoEscuela ?? 'liquidacion';
  if (opciones.modulo !== 'escuelas' && opciones.tipoEscuela === 'consumo') {
    throw new Error('El tipo de evento no corresponde al módulo de finanzas.');
  }
  const [fila, asientos] = await Promise.all([
    opciones.modulo === 'escuelas'
      ? tipoEscuela === 'consumo'
        ? adaptador.consumoClientePorId(opciones.id)
        : adaptador.liquidacionPorId(opciones.id)
      : opciones.modulo === 'libreria'
        ? adaptador.ventaPorId(opciones.id)
        : adaptador.salidaPorId(opciones.id),
    adaptador.asientos([opciones.modulo, 'manual']),
  ]);
  const consumo = opciones.modulo === 'escuelas' && tipoEscuela === 'consumo' && fila
    ? [fila as ConsumoClienteFuente]
    : [];
  const liquidaciones = opciones.modulo === 'escuelas' && tipoEscuela === 'liquidacion' && fila
    ? [fila as LiquidacionFuente]
    : [];
  const { bases: fuentes, deseados } = fuentesPorRango({
    consumosClientes: consumo,
    liquidaciones,
    ventas: opciones.modulo === 'libreria' && fila ? [fila as VentaFuente] : [],
    salidas: opciones.modulo === 'instalacion' && fila ? [fila as SalidaFuente] : [],
  });
  const base = opciones.modulo === 'escuelas' && tipoEscuela === 'consumo'
    ? baseOrigenConsumoClienteId(opciones.id)
    : baseOrigenId(opciones.modulo, opciones.id);
  const bases = [...new Set([...fuentes, base])];
  const acciones = planificarIngresos(deseados, asientos, bases, opciones.fechaReversion);
  return ejecutar(adaptador, acciones);
}

export async function sincronizarCostoInstalacionPorEvento(
  adaptador: AdaptadorCostosInstalaciones,
  opciones: { id: number; fechaReversion: string },
): Promise<ResultadoCostos> {
  if (!esEnteroPositivo(opciones.id)) throw new Error('El evento de finanzas no es válido.');
  if (!esISODate(opciones.fechaReversion)) throw new Error('La fecha de reversi?n no es v?lida.');
  const [fila, asientos] = await Promise.all([
    adaptador.salidaPorId(opciones.id),
    adaptador.asientos(['instalacion', 'manual']),
  ]);
  const base = baseOrigenCostoInstalacion(opciones.id);
  const deseado = fila ? costoDesdeSalida(fila) : null;
  const acciones = planificarCostos(deseado ? [deseado] : [], asientos, [base], opciones.fechaReversion);
  return ejecutarCostos(adaptador, acciones);
}

export async function sincronizarCostosInstalacionesPorRango(
  adaptador: AdaptadorCostosInstalaciones,
  opciones: OpcionesSincronizacion,
): Promise<ResultadoCostos> {
  const errorRango = validarRango(opciones.desde, opciones.hasta);
  if (errorRango) throw new Error(errorRango);
  if (!esISODate(opciones.fechaReversion)) throw new Error('La fecha de reversi?n no es v?lida.');
  const [salidas, asientos] = await Promise.all([
    adaptador.salidas(opciones.desde, opciones.hasta),
    adaptador.asientos(['instalacion', 'manual']),
  ]);
  const bases: string[] = [];
  const deseados: CostoContable[] = [];
  for (const fila of salidas) {
    if (!esEnteroPositivo(fila.id)) continue;
    const base = baseOrigenCostoInstalacion(fila.id);
    bases.push(base);
    const costo = costoDesdeSalida(fila);
    if (costo) deseados.push(costo);
  }
  const basesAsiento = asientos
    .filter((asiento) => asiento.origenModulo !== 'manual' && asiento.fecha >= opciones.desde && asiento.fecha <= opciones.hasta)
    .map((asiento) => baseDesdeOrigenId(asiento.origenId))
    .filter((base): base is string => base !== null && base.startsWith('instalacion:costo-salida:'));
  const acciones = planificarCostos(deseados, asientos, [...new Set([...bases, ...basesAsiento])], opciones.fechaReversion);
  const resultado = await ejecutarCostos(adaptador, acciones);
  return { ...resultado, desde: opciones.desde, hasta: opciones.hasta };
}
