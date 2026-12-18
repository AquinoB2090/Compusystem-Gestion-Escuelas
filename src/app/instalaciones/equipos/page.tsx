import { requireInstallationRole } from '../access';
import EquipmentManager from './equipment-manager';

export default async function EquiposPage() {
  const { supabase } = await requireInstallationRole();
  const { data, error } = await supabase.from('instalaciones_equipos')
    .select('id,codigo,cliente,alias,marca,modelo,numero_serie,capacidad_btu,ubicacion,fecha_instalacion,activo')
    .order('cliente').order('codigo');
  return <div className="installation-page">
    <div className="installation-page-heading"><div><span className="installation-eyebrow">REGISTRO DE ACTIVOS</span><h1>Equipos</h1><p>Registra, actualiza y da de baja equipos asociados a cada cliente.</p></div></div>
    {error ? <div className="installation-alert" role="alert">No se pudieron cargar los equipos. Aplica la migración del módulo de instalaciones.</div> : <EquipmentManager initialEquipment={data ?? []} />}
  </div>;
}
