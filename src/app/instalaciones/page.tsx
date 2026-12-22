import Link from 'next/link';
import { requireInstallationRole } from './access';

export default async function InstalacionesPage() {
  const { supabase, profile } = await requireInstallationRole();
  const promocionesQuery = supabase.from('panel_precios').select('precio_id', { count: 'exact', head: true })
    .eq('tipo', 'promocion').gte('dias_restantes', 0).lte('dias_restantes', 7);
  const pendingOrdersQuery = supabase.from('instalaciones_salidas').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente_cobro');
  const adminQueries = profile.rol === 'admin' ? Promise.all([
    supabase.from('cola_revision').select('precio_id', { count: 'exact', head: true }),
    supabase.from('documentos').select('id', { count: 'exact', head: true }).eq('estado', 'error'),
  ]) : Promise.resolve(null);
  const [promotions, adminCounts, pendingOrders] = await Promise.all([promocionesQuery, adminQueries, pendingOrdersQuery]);
  const reviewCount = adminCounts?.[0].count ?? 0;
  const errorCount = adminCounts?.[1].count ?? 0;
  const hasError = Boolean(promotions.error || pendingOrders.error || adminCounts?.some((result) => result.error));

  return <div className="installation-page">
    <div className="installation-page-heading"><div><span className="installation-eyebrow">COMPUSYSTEM · ESPACIO DE TRABAJO</span><h1>Instalaciones</h1><p>Precios y cotizaciones para cámaras de seguridad y aire acondicionado.</p></div><span className="installation-date">{new Intl.DateTimeFormat('es-GT', { dateStyle: 'long' }).format(new Date())}</span></div>
    {hasError && <div className="installation-alert" role="status">No se pudieron cargar algunos indicadores. Puedes abrir las secciones para volver a intentar.</div>}
    <section className={`installation-metrics ${profile.rol === 'ventas' ? 'installation-metrics-sales' : ''}`} aria-label="Indicadores">
      {profile.rol === 'admin' && <>
        <Link className="installation-metric" href="/instalaciones/precios/revision"><span className="installation-metric-icon metric-review">✓</span><span className="installation-metric-label">Precios por revisar</span><b>{reviewCount}</b><small>A la espera de aprobación</small></Link>
        <Link className="installation-metric" href="/instalaciones/precios/documentos"><span className="installation-metric-icon metric-error">!</span><span className="installation-metric-label">Documentos con error</span><b>{errorCount}</b><small>Requieren atención</small></Link>
      </>}
      <Link className="installation-metric" href="/instalaciones/precios?promociones=1"><span className="installation-metric-icon metric-promo">%</span><span className="installation-metric-label">Promociones por vencer</span><b>{promotions.count ?? 0}</b><small>Vencen en los próximos 7 días</small></Link>
      <Link className="installation-metric" href="/instalaciones/salidas?estado=pendiente"><span className="installation-metric-icon metric-error">$</span><span className="installation-metric-label">Pendientes de cobro</span><b>{pendingOrders.count ?? 0}</b><small>Trabajos terminados por cobrar</small></Link>
    </section>
    <section className="installation-start-grid">
      <article className="installation-start-card"><div className="installation-start-icon">₲</div><div><span className="installation-eyebrow">CONSULTA DE PRECIOS</span><h2>Encuentra opciones vigentes</h2><p>Compara precios aprobados, revisa promociones y consulta condiciones del proveedor.</p><Link className="installation-primary-link" href="/instalaciones/precios">Abrir precios <span>→</span></Link></div></article>
      <article className="installation-start-card"><div className="installation-start-icon">↗</div><div><span className="installation-eyebrow">CONTROL DE TRABAJOS</span><h2>Registra tus salidas</h2><p>Anota los lugares, fechas, trabajos realizados, cobros e inversión para conocer la ganancia.</p><Link className="installation-primary-link" href="/instalaciones/salidas">Abrir salidas <span>→</span></Link></div></article>
      <article className="installation-start-card"><div className="installation-start-icon">▤</div><div><span className="installation-eyebrow">COTIZACIONES</span><h2>Historial de cotizaciones</h2><p>Consulta cotizaciones guardadas y vuelve a editar cualquiera, incluso las terminadas.</p><Link className="installation-primary-link" href="/instalaciones/cotizaciones/historial">Ver historial <span>→</span></Link></div></article>
    </section>
  </div>;
}
