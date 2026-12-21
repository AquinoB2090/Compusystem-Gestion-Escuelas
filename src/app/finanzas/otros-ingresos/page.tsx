import { createClient } from '@/lib/supabase/server';
import { fechaActualGuatemala } from '@/lib/finanzasIngresos';
import { numero } from '@/lib/finanzasReportes';
import RegistrosManager, { type CuentaOpcion, type RegistroFila } from '../registros-manager';

type FilaIngreso = {
  id: number;
  fecha: string;
  descripcion: string;
  monto: number | string;
  asiento_id: number | null;
  finanzas_cuentas: { codigo: string; nombre: string } | null;
};

type CuentaCatalogo = { id: number; codigo: string; nombre: string };

const cuentaTexto = (valor: unknown): string => {
  const uno = (Array.isArray(valor) ? valor[0] : valor) as { codigo?: string; nombre?: string } | undefined | null;
  return uno ? `${uno.codigo ?? ''} ${uno.nombre ?? ''}`.trim() : '';
};

export default async function OtrosIngresosPage() {
  const supabase = await createClient();
  const [cuentas, ingresos] = await Promise.all([
    supabase.from('finanzas_cuentas').select('id,codigo,nombre').eq('tipo', 'ingreso').eq('activa', true).eq('permite_movimientos', true).order('codigo'),
    supabase.from('finanzas_ingresos_manuales')
      .select('id,fecha,descripcion,monto,asiento_id,finanzas_cuentas(codigo,nombre)')
      .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(300),
  ]);
  const error = cuentas.error || ingresos.error;
  if (error) return <p className="fin-aviso fin-error">No se pudo cargar la sección de otros ingresos. Inténtalo de nuevo.</p>;
  const opciones = ((cuentas.data ?? []) as unknown as CuentaCatalogo[]).map((cuenta) => ({
    id: Number(cuenta.id),
    codigo: cuenta.codigo,
    nombre: cuenta.nombre,
  })) as CuentaOpcion[];
  const filas = ((ingresos.data ?? []) as unknown as FilaIngreso[]).map((fila) => ({
    id: fila.id,
    fecha: fila.fecha,
    descripcion: fila.descripcion,
    monto: numero(fila.monto),
    asiento_id: fila.asiento_id,
    cuenta: cuentaTexto(fila.finanzas_cuentas),
  })) as RegistroFila[];
  return <RegistrosManager
    titulo="Otros ingresos"
    descripcion="Registra ingresos fuera de la operación de Escuela, Librería e Instalaciones con fecha, descripción, monto y cuenta de ingreso."
    endpoint="/api/finanzas/otros-ingresos"
    claveLista="ingresos"
    columnas={{ fecha: 'Fecha', monto: 'Monto' }}
    etiquetaCuenta="Cuenta de ingreso"
    filas={filas}
    cuentas={opciones}
    hoy={fechaActualGuatemala()}
  />;
}
