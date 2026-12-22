import { createClient } from '@/lib/supabase/server';
import { fechaActualGuatemala } from '@/lib/finanzasIngresos';
import { numero } from '@/lib/finanzasReportes';
import GastosFijosManager, { type GastoFijoFila, type GastoFijoRegistroFila } from '../gastos-fijos-manager';
import { type CuentaOpcion } from '../registros-manager';

type CuentaCatalogo = { id: number; codigo: string; nombre: string };

const cuentaTexto = (valor: unknown): string => {
  const uno = (Array.isArray(valor) ? valor[0] : valor) as { codigo?: string; nombre?: string } | undefined | null;
  return uno ? `${uno.codigo ?? ''} ${uno.nombre ?? ''}`.trim() : '';
};
type FilaGastoFijo = {
  id: number;
  descripcion: string;
  periodicidad: string;
  monto: number | string;
  dia_pago: number;
  activo: boolean;
  creado_en: string;
  finanzas_cuentas: { codigo: string; nombre: string } | null;
};
type FilaRegistro = {
  id: number;
  gasto_fijo_id: number;
  fecha: string;
  periodo: string;
  monto: number | string;
  asiento_id: number;
  finanzas_gastos_fijos: { descripcion: string; periodicidad: string } | null;
};

export default async function GastosFijosPage() {
  const supabase = await createClient();
  const [cuentas, gastos, registros] = await Promise.all([
    supabase.from('finanzas_cuentas').select('id,codigo,nombre').eq('tipo', 'gasto').eq('activa', true).eq('permite_movimientos', true).order('codigo'),
    supabase.from('finanzas_gastos_fijos')
      .select('id,descripcion,periodicidad,monto,dia_pago,activo,creado_en,finanzas_cuentas(codigo,nombre)')
      .order('creado_en', { ascending: false }).limit(300),
    supabase.from('finanzas_gastos_fijos_registros')
      .select('id,gasto_fijo_id,fecha,periodo,monto,asiento_id,finanzas_gastos_fijos(descripcion,periodicidad)')
      .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(200),
  ]);
  const error = cuentas.error || gastos.error || registros.error;
  if (error) return <p className="fin-aviso fin-error">No se pudo cargar la sección de gastos fijos. Inténtalo de nuevo.</p>;
  const opciones = ((cuentas.data ?? []) as unknown as CuentaCatalogo[]).map((cuenta) => ({
    id: Number(cuenta.id), codigo: cuenta.codigo, nombre: cuenta.nombre,
  })) as CuentaOpcion[];
  const filas = ((gastos.data ?? []) as unknown as FilaGastoFijo[]).map((fila) => ({
    id: fila.id,
    descripcion: fila.descripcion,
    periodicidad: fila.periodicidad,
    monto: numero(fila.monto),
    dia_pago: fila.dia_pago,
    activo: fila.activo,
    creado_en: fila.creado_en,
    cuenta: cuentaTexto(fila.finanzas_cuentas),
  })) as GastoFijoFila[];
  const registrosIniciales = ((registros.data ?? []) as unknown as FilaRegistro[]).map((fila) => ({
    id: fila.id,
    gasto_fijo_id: fila.gasto_fijo_id,
    fecha: fila.fecha,
    periodo: fila.periodo,
    monto: numero(fila.monto),
    asiento_id: fila.asiento_id,
    gasto_descripcion: fila.finanzas_gastos_fijos?.descripcion ?? '',
    periodicidad: fila.finanzas_gastos_fijos?.periodicidad ?? '',
  })) as GastoFijoRegistroFila[];
  return <GastosFijosManager filas={filas} registrosIniciales={registrosIniciales} cuentas={opciones} hoy={fechaActualGuatemala()} />;
}
