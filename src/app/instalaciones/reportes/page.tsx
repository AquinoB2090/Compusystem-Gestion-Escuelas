import { requireInstallationRole } from '../access';
import InstallationReports from './reports-manager';

export default async function InstallationReportsPage() {
  const { supabase } = await requireInstallationRole();
  const [orders, items, equipmentServices, devices, profiles] = await Promise.all([
    supabase.from('instalaciones_salidas').select('id,numero,nombre_cliente,tecnico,fecha_inicio,estado,descuento_tipo,descuento_valor,motivo_descuento,descuento_por').order('fecha_inicio', { ascending: false }),
    supabase.from('instalaciones_orden_items').select('id,orden_id,descripcion,cantidad,unidad,costo_unitario,moneda,asumido_por'),
    supabase.from('instalaciones_orden_equipos').select('id,orden_id,equipo_id,tipo_servicio,estado,motivo_omision,observaciones,repuestos,tecnico'),
    supabase.from('instalaciones_equipos').select('id,codigo,cliente,alias,activo,ultimo_mantenimiento,proximo_mantenimiento'),
    supabase.from('perfiles').select('id,nombre').eq('activo', true),
  ]);
  const error = orders.error || items.error || equipmentServices.error || devices.error || profiles.error;
  return <div className="installation-page"><div className="installation-page-heading"><div><span className="installation-eyebrow">ANÁLISIS OPERATIVO</span><h1>Reportes</h1><p>Revisa costos de empresa, servicios, omisiones, mantenimiento y descuentos.</p></div></div>
    {error ? <div className="installation-alert" role="alert">No se pudieron cargar los reportes. Aplica las migraciones de instalaciones.</div> : <InstallationReports orders={orders.data ?? []} items={items.data ?? []} services={equipmentServices.data ?? []} devices={devices.data ?? []} profiles={profiles.data ?? []} />}
  </div>;
}
