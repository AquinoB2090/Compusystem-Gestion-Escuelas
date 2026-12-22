export const FINANZAS_ORIGENES = ["escuelas", "libreria", "instalacion", "manual"] as const;
export type FinanzasOrigen = (typeof FINANZAS_ORIGENES)[number];
export type TipoCuenta = "activo" | "pasivo" | "capital" | "ingreso" | "costo" | "gasto";
export type EstadoPeriodo = "abierto" | "cerrado";
export type PeriodicidadGasto = "diaria" | "semanal" | "quincenal" | "mensual" | "anual";
export type EstadoGastoEsperado = "pendiente" | "pagado" | "cancelado";

export interface CuentaContable {
  id: number;
  codigo: string;
  nombre: string;
  tipo: TipoCuenta;
  cuenta_padre_id: number | null;
  permite_movimientos: boolean;
  activa: boolean;
}

export interface PeriodoContable {
  id: number;
  tipo: "mensual" | "anual";
  fecha_inicio: string;
  fecha_fin: string;
  estado: EstadoPeriodo;
}

export interface PartidaDiario {
  cuenta_id: number;
  descripcion?: string;
  debe: number;
  haber: number;
}

export interface AsientoDiario {
  id: number;
  fecha: string;
  descripcion: string;
  estado: "borrador" | "contabilizado";
  origen_modulo: FinanzasOrigen;
  origen_id: string;
  reversa_de_id: number | null;
  moneda: "GTQ";
}

export interface IngresoManual {
  fecha: string;
  descripcion: string;
  monto: number;
  cuenta_id: number;
}

export interface Costo {
  fecha: string;
  descripcion: string;
  monto: number;
  cuenta_id: number;
  origen_modulo: FinanzasOrigen;
  origen_id: string;
}

export interface GastoFijo {
  periodicidad: PeriodicidadGasto;
  monto: number;
  dia_pago: number;
}

export interface GastoEsperado {
  fecha_estimada: string;
  monto: number;
  estado: EstadoGastoEsperado;
}

export interface ConfiguracionFinanzas {
  porcentaje_ahorro: number;
  marco_contable: "NIIF para las PYMES" | string;
  moneda: "GTQ";
}

export interface AhorroApartado {
  fecha: string;
  monto: number;
  descripcion: string;
}

export function validarPartidaDoble(partidas: readonly PartidaDiario[]): void {
  if (partidas.length < 2) throw new Error("El asiento debe tener al menos dos partidas.");
  let debe = 0;
  let haber = 0;
  for (const partida of partidas) {
    if (!Number.isFinite(partida.debe) || !Number.isFinite(partida.haber)) {
      throw new Error("Los importes de las partidas deben ser números finitos.");
    }
    if (partida.debe < 0 || partida.haber < 0 || (partida.debe > 0) === (partida.haber > 0)) {
      throw new Error("Cada partida debe registrar un importe positivo en debe o haber, nunca ambos.");
    }
    debe += partida.debe;
    haber += partida.haber;
  }
  if (debe <= 0 || Math.round(debe * 100) !== Math.round(haber * 100)) {
    throw new Error("El total debe debe ser igual al total haber.");
  }
}
