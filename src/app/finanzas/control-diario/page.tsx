import ControlDiarioManager from './control-diario-manager';
import { fechaActualGuatemala } from '@/lib/finanzasIngresos';

export default function Page() {
  return <ControlDiarioManager hoy={fechaActualGuatemala()} />;
}