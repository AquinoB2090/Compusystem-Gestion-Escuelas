import { esISODate } from './finanzasIngresos';

export function periodoGastoFijo(periodicidad: string, fecha: string): string | null {
  if (!esISODate(fecha)) return null;
  const fechaValida = new Date(`${fecha}T00:00:00.000Z`);
  if (Number.isNaN(fechaValida.getTime()) || fechaValida.toISOString().slice(0, 10) !== fecha) return null;
  if (periodicidad === 'diaria') return fecha;
  if (periodicidad === 'mensual') return `${fecha.slice(0, 7)}-01`;
  return null;
}
