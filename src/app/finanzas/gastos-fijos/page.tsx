import { createClient } from '@/lib/supabase/server';
import { fechaActualGuatemala } from '@/lib/finanzasIngresos';
import { cargarPaginasFinanzas } from '@/lib/finanzasPaginacion';
import { numero } from '@/lib/finanzasReportes';
import GastosFijosManager, { type GastoFijoRegistroFila } from '../gastos-fijos-manager';

type FilaRegistro = {
  id: number;
  gasto_fijo_id: number;
  fecha: string;
  periodo: string;
  monto: number | string;
  asiento_id: number;
  estado: 'pendiente' | 'pagado';
  fecha_pago: string | null;
  asiento_pago_id: number | null;
  consumo: number | null;
  ubicacion: string | null;
  finanzas_gastos_fijos: { descripcion: string; periodicidad: string } | null;
};

const COLUMNAS_REGISTRO = 'id,gasto_fijo_id,fecha,periodo,monto,asiento_id,estado,fecha_pago,asiento_pago_id,consumo,ubicacion,finanzas_gastos_fijos(descripcion,periodicidad)';

export default async function GastosFijosPage() {
  const supabase = await createClient();
  const [registros, pendientes] = await Promise.all([
    supabase.from('finanzas_gastos_fijos_registros')
      .select(COLUMNAS_REGISTRO)
      .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(200),
    cargarPaginasFinanzas((desde, hasta) => supabase.from('finanzas_gastos_fijos_registros')
      .select(COLUMNAS_REGISTRO).eq('estado', 'pendiente').order('fecha').order('id').range(desde, hasta)),
  ]);
  const error = registros.error || pendientes.error;
  if (error) return <p className="fin-aviso fin-error">No se pudo cargar la sección de gastos fijos. Inténtalo de nuevo.</p>;
  const registrosUnicos = new Map<number, FilaRegistro>();
  for (const fila of [
    ...(pendientes.data as unknown as FilaRegistro[]),
    ...((registros.data ?? []) as unknown as FilaRegistro[]),
  ]) registrosUnicos.set(Number(fila.id), fila);
  const registrosIniciales = [...registrosUnicos.values()]
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id)
    .map((fila) => ({
    id: fila.id,
    gasto_fijo_id: fila.gasto_fijo_id,
    fecha: fila.fecha,
    periodo: fila.periodo,
    monto: numero(fila.monto),
    asiento_id: fila.asiento_id,
    estado: fila.estado,
    fecha_pago: fila.fecha_pago,
    asiento_pago_id: fila.asiento_pago_id,
    consumo: fila.consumo === null ? null : numero(fila.consumo),
    ubicacion: fila.ubicacion,
    gasto_descripcion: fila.finanzas_gastos_fijos?.descripcion ?? '',
    periodicidad: fila.finanzas_gastos_fijos?.periodicidad ?? '',
    })) as GastoFijoRegistroFila[];
  return <GastosFijosManager registrosIniciales={registrosIniciales} hoy={fechaActualGuatemala()} />;
}
