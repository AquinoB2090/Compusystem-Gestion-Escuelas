import { createClient } from '@/lib/supabase/server';
import { fechaActualGuatemala } from '@/lib/finanzasIngresos';
import { numero } from '@/lib/finanzasReportes';
import GastosEsperadosManager, { type GastoEsperadoVista } from '../gastos-esperados-manager';
import { type CuentaOpcion } from '../registros-manager';

type Bruto = Record<string, unknown>;

const objeto = (valor: unknown): Bruto | null => (Array.isArray(valor) ? ((valor[0] as Bruto) ?? null) : ((valor as Bruto) ?? null));
const lista = (valor: unknown): Bruto[] => (Array.isArray(valor) ? (valor as Bruto[]) : []);

function montoReal(fila: Bruto): number | null {
  if (fila.estado !== 'pagado' || !fila.asiento_id) return null;
  const cuentaId = Number(fila.cuenta_id);
  const asiento = objeto(fila.finanzas_asientos);
  const total = lista(asiento?.finanzas_partidas)
    .filter((partida) => Number(partida.cuenta_id) === cuentaId)
    .reduce((suma, partida) => suma + numero(partida.debe as number | string), 0);
  return total > 0 ? numero(total) : numero(fila.monto as number | string);
}

export default async function GastosEsperadosPage() {
  const supabase = await createClient();
  const [cuentas, gastos] = await Promise.all([
    supabase.from('finanzas_cuentas').select('id,codigo,nombre').eq('tipo', 'gasto').eq('activa', true).eq('permite_movimientos', true).order('codigo'),
    supabase.from('finanzas_gastos_esperados')
      .select('id,fecha_estimada,descripcion,monto,estado,asiento_id,cuenta_id,finanzas_cuentas(codigo,nombre),finanzas_asientos(finanzas_partidas(cuenta_id,debe,haber))')
      .order('fecha_estimada', { ascending: false }).limit(300),
  ]);
  const error = cuentas.error || gastos.error;
  if (error) return <p className="fin-aviso fin-error">No se pudo cargar la sección de gastos esperados. Inténtalo de nuevo.</p>;
  const opciones = lista(cuentas.data).map((cuenta) => ({
    id: Number(cuenta.id), codigo: String(cuenta.codigo ?? ''), nombre: String(cuenta.nombre ?? ''),
  })) as CuentaOpcion[];
  const filas = lista(gastos.data).map((fila) => {
    const cuenta = objeto(fila.finanzas_cuentas);
    return {
      id: Number(fila.id),
      fecha_estimada: String(fila.fecha_estimada ?? ''),
      descripcion: String(fila.descripcion ?? ''),
      monto: numero(fila.monto as number | string),
      estado: String(fila.estado ?? ''),
      asiento_id: fila.asiento_id ? Number(fila.asiento_id) : null,
      cuenta: cuenta ? `${cuenta.codigo ?? ''} ${cuenta.nombre ?? ''}`.trim() : '',
      monto_real: montoReal(fila),
    };
  }) as GastoEsperadoVista[];
  return <GastosEsperadosManager filas={filas} cuentas={opciones} hoy={fechaActualGuatemala()} />;
}
