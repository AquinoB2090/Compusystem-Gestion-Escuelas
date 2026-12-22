import { esISODate } from './finanzasIngresos';

export const CATEGORIAS_GASTOS_FIJOS = ['Luz', 'Agua', 'Internet', 'Comida'] as const;
export type CategoriaGastoFijo = typeof CATEGORIAS_GASTOS_FIJOS[number];

export function periodicidadCategoriaGasto(categoria: string): 'diaria' | 'mensual' | null {
  if (!CATEGORIAS_GASTOS_FIJOS.some((item) => item === categoria)) return null;
  return categoria === 'Comida' ? 'diaria' : 'mensual';
}

export function requiereConsumoCategoriaGasto(categoria: string): boolean {
  return categoria === 'Luz' || categoria === 'Agua';
}

export function requiereUbicacionCategoriaGasto(categoria: string): boolean {
  return categoria === 'Luz' || categoria === 'Agua' || categoria === 'Internet';
}

export function periodoGastoFijo(periodicidad: string, fecha: string): string | null {
  if (!esISODate(fecha)) return null;
  const fechaValida = new Date(`${fecha}T00:00:00.000Z`);
  if (Number.isNaN(fechaValida.getTime()) || fechaValida.toISOString().slice(0, 10) !== fecha) return null;
  if (periodicidad === 'diaria') return fecha;
  if (periodicidad === 'mensual') return `${fecha.slice(0, 7)}-01`;
  return null;
}
