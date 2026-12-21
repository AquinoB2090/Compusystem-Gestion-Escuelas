import { createClient } from '@/lib/supabase/server';
import { fechaActualGuatemala } from '@/lib/finanzasIngresos';
import ContabilidadManager from '../contabilidad-manager';

type CuentaFila = { id: number; codigo: string; nombre: string; tipo: string; permite_movimientos: boolean; activa: boolean };
type PeriodoFila = { id: number; tipo: string; fecha_inicio: string; fecha_fin: string; estado: string };

export default async function ContabilidadPage() {
  const supabase = await createClient();
  const [cuentas, periodos] = await Promise.all([
    supabase.from('finanzas_cuentas').select('id,codigo,nombre,tipo,permite_movimientos,activa').order('codigo'),
    supabase.from('finanzas_periodos').select('id,tipo,fecha_inicio,fecha_fin,estado').order('fecha_inicio', { ascending: false }).limit(60),
  ]);
  const error = cuentas.error || periodos.error;
  if (error) return <p className="fin-aviso fin-error">No se pudo cargar la sección de contabilidad. Inténtalo de nuevo.</p>;
  const hoy = fechaActualGuatemala();
  const [anio, mes] = hoy.split('-').map(Number);
  const finMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return <ContabilidadManager
    cuentasIniciales={(cuentas.data ?? []) as CuentaFila[]}
    periodosIniciales={(periodos.data ?? []) as PeriodoFila[]}
    desdeInicial={`${anio}-${String(mes).padStart(2, '0')}-01`}
    hastaInicial={`${anio}-${String(mes).padStart(2, '0')}-${String(finMes).padStart(2, '0')}`}
    hoy={hoy}
  />;
}
