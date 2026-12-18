import { requireInstallationRole } from '../access';
import OutingsManager, { type InstallationOuting } from './salidas-manager';

export default async function SalidasPage() {
  const { supabase, profile } = await requireInstallationRole();
  const { data, error } = await supabase
    .from('instalaciones_salidas')
    .select('id,numero,nombre_cliente,lugar,descripcion_solicitud,notas,tecnico,fecha_inicio,fecha_fin,trabajo_realizado,cobrado,invertido,factura,descuento_factura,ganancia,estado,creado_en,creado_por,cotizacion_id,descuento_tipo,descuento_valor,motivo_descuento,orden_anterior_id,orden_siguiente_id')
    .order('fecha_inicio', { ascending: false })
    .order('id', { ascending: false });

  return <div className="installation-page">
    <div className="installation-page-heading"><div><span className="installation-eyebrow">CONTROL DE TRABAJOS</span><h1>Órdenes de trabajo</h1><p>Registra instalaciones, relaciónalas con cotizaciones y revisa cobros, inversión y ganancia.</p></div></div>
    {error ? <div className="installation-alert" role="alert">No se pudieron cargar las órdenes de trabajo. Aplica las migraciones `20261127_instalaciones_salidas.sql`, `20261127_instalaciones_salidas_activas_facturas.sql` y `20261212_instalaciones_cotizaciones.sql` en Supabase. Detalle: {error.message}</div> : <OutingsManager initialOutings={(data ?? []) as InstallationOuting[]} role={profile.rol} />}
  </div>;
}
