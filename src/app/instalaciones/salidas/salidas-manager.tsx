'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';
import OrderDetails from './order-details';

export type InstallationOuting = {
  id: number;
  numero: string;
  lugar: string;
  nombre_cliente: string;
  descripcion_solicitud: string;
  notas: string;
  fecha_inicio: string;
  fecha_fin: string | null;
  trabajo_realizado: string | null;
  cobrado: number | null;
  invertido: number | null;
  factura: boolean;
  descuento_factura: number | null;
  ganancia: number | null;
  estado: 'activa' | 'pendiente_cobro' | 'finalizada';
  creado_en: string;
  creado_por: string;
  cotizacion_id?: number | null;
  orden_anterior_id?: number | null;
  orden_siguiente_id?: number | null;
  descuento_tipo: 'porcentaje' | 'monto' | null;
  descuento_valor: number;
  motivo_descuento: string;
};

const outingColumns = 'id,numero,nombre_cliente,lugar,descripcion_solicitud,notas,fecha_inicio,fecha_fin,trabajo_realizado,cobrado,invertido,factura,descuento_factura,ganancia,estado,creado_en,creado_por,cotizacion_id,descuento_tipo,descuento_valor,motivo_descuento,orden_anterior_id,orden_siguiente_id';
const money = (amount: number) => `Q ${Number(amount || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const daysBetween = (start: string, end: string) => Math.max(1, Math.ceil((Date.parse(end) - Date.parse(start)) / 86400000));
const dateTimeLabel = (value: string) => new Intl.DateTimeFormat('es-GT', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
type SavedQuote = { id: number; numero: string; cliente: string; total: number; moneda: 'GTQ' | 'USD'; articulos: Array<{ descripcion: string; quantity: number; precio_final?: number; unit_price: number; line_total?: number }> };
type EquipmentChoice = { id: number; codigo: string; cliente: string; alias: string; marca: string; modelo: string; ubicacion: string };

export default function OutingsManager({ initialOutings }: { initialOutings: InstallationOuting[] }) {
  const [outings, setOutings] = useState(initialOutings);
  const [busy, setBusy] = useState<number | 'start' | false>(false);
  const [finishingId, setFinishingId] = useState<number | null>(null);
  const [endingAs, setEndingAs] = useState<'pendiente_cobro' | 'finalizada'>('pendiente_cobro');
  const [collectingId, setCollectingId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'active' | 'pending' | 'completed'>('active');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [quotes, setQuotes] = useState<SavedQuote[]>([]);
  const [equipment, setEquipment] = useState<EquipmentChoice[]>([]);
  const [selectedEquipmentIds, setSelectedEquipmentIds] = useState<number[]>([]);
  const [orderClient, setOrderClient] = useState('');
  useEffect(() => { if (new URLSearchParams(window.location.search).get('estado') === 'pendiente') setView('pending'); }, []);
  useEffect(() => { const id = Number(new URLSearchParams(window.location.search).get('orden')); const target = outings.find((outing) => outing.id === id); if (!target) return; setDetailId(id); setView(target.estado === 'finalizada' ? 'completed' : target.estado === 'pendiente_cobro' ? 'pending' : 'active'); }, [outings]);
  useEffect(() => { void createClient().from('instalaciones_cotizaciones').select('id,numero,cliente,total,moneda,articulos').order('creado_en', { ascending: false }).then(({ data }) => setQuotes((data || []) as SavedQuote[])); }, []);
  useEffect(() => { void createClient().from('instalaciones_equipos').select('id,codigo,cliente,alias,marca,modelo,ubicacion').eq('activo', true).order('codigo').then(({ data }) => setEquipment((data || []) as EquipmentChoice[])); }, []);
  const completed = useMemo(() => outings.filter(outing => outing.estado === 'finalizada'), [outings]);
  const active = useMemo(() => outings.filter(outing => outing.estado === 'activa'), [outings]);
  const pending = useMemo(() => outings.filter(outing => outing.estado === 'pendiente_cobro'), [outings]);
  const matches = (outing: InstallationOuting) => {
    const textMatches = `${outing.numero} ${outing.nombre_cliente || ''} ${outing.lugar} ${outing.trabajo_realizado || ''}`.toLocaleLowerCase('es-GT').includes(search.trim().toLocaleLowerCase('es-GT'));
    const date = outing.fecha_inicio.slice(0, 10);
    return textMatches && (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo);
  };
  const totals = useMemo(() => completed.reduce((sum, outing) => ({
    cobrado: sum.cobrado + Number(outing.cobrado || 0),
    invertido: sum.invertido + Number(outing.invertido || 0),
    descuento: sum.descuento + Number(outing.descuento_factura || 0),
    ganancia: sum.ganancia + Number(outing.ganancia || 0),
  }), { cobrado: 0, invertido: 0, descuento: 0, ganancia: 0 }), [completed]);
  function quoteBreakdown(outing: InstallationOuting) {
    const quote = quotes.find((item) => item.id === outing.cotizacion_id);
    if (!quote) return null;
    return <section className="outing-quote-breakdown"><div className="outing-quote-heading"><div><span className="installation-eyebrow">COTIZACIÓN {quote.numero}</span><strong>{quote.cliente || 'Sin cliente'}</strong></div><b>{new Intl.NumberFormat('es-GT', { style: 'currency', currency: quote.moneda }).format(Number(quote.total))}</b></div><div className="outing-quote-lines">{quote.articulos.map((item, index) => { const unit = Number(item.precio_final ?? item.unit_price); return <div className="outing-quote-line" key={`${index}-${item.descripcion}`}><span>{item.descripcion}<small>{item.quantity} × {new Intl.NumberFormat('es-GT', { style: 'currency', currency: quote.moneda }).format(unit)}</small></span><b>{new Intl.NumberFormat('es-GT', { style: 'currency', currency: quote.moneda }).format(item.quantity * unit)}</b></div>; })}</div></section>;
  }

  async function startOuting(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy('start'); setError(''); setNotice('');
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setError('Tu sesión venció. Inicia sesión de nuevo.'); setBusy(false); return; }
    const { data, error: saveError } = await supabase.from('instalaciones_salidas').insert({
      nombre_cliente: String(form.get('nombre_cliente') || '').trim(),
      lugar: String(form.get('lugar') || '').trim(),
      descripcion_solicitud: String(form.get('descripcion_solicitud') || '').trim(),
      estado: 'activa',
      creado_por: user.id,
      cotizacion_id: form.get('cotizacion_id') ? Number(form.get('cotizacion_id')) : null,
    }).select(outingColumns).single();
    if (saveError) { setError('No se pudo iniciar la salida. Revisa el lugar e intenta de nuevo.'); setBusy(false); return; }
    let equipmentAttachFailed = false;
    const initialQuoteId = form.get('cotizacion_id') ? Number(form.get('cotizacion_id')) : null;
    const initialQuote = quotes.find((quote) => quote.id === initialQuoteId);
    if (initialQuote) {
      const orderId = (data as InstallationOuting).id;
      const { error: linkError } = await supabase.from('instalaciones_orden_cotizaciones').insert({ orden_id: orderId, cotizacion_id: initialQuote.id });
      const { error: linesError } = linkError ? { error: linkError } : await supabase.from('instalaciones_orden_items').insert(initialQuote.articulos.map((item) => ({ orden_id: orderId, cotizacion_id: initialQuote.id, descripcion: item.descripcion, cantidad: item.quantity, unidad: 'unidad', costo_unitario: Number(item.precio_final ?? item.unit_price), moneda: initialQuote.moneda, asumido_por: 'cliente' })));
      if (linkError || linesError) { equipmentAttachFailed = true; setNotice('La orden se creó, pero no se copiaron los artículos de la cotización. Agrégala desde el detalle.'); }
    }
    if (selectedEquipmentIds.length) {
      const { error: equipmentError } = await supabase.from('instalaciones_orden_equipos').insert(selectedEquipmentIds.map((equipo_id) => ({ orden_id: (data as InstallationOuting).id, equipo_id })));
      if (equipmentError) { equipmentAttachFailed = true; setNotice('La orden se creó, pero no se pudieron asociar los equipos. Ábrela para completarlo.'); }
    }
    setOutings(current => [data as InstallationOuting, ...current]);
    formElement.reset(); setOrderClient(''); setSelectedEquipmentIds([]); if (!equipmentAttachFailed) setNotice('Orden iniciada. Puedes mantener varias instalaciones activas al mismo tiempo.'); setBusy(false);
  }

  async function finishOuting(event: FormEvent<HTMLFormElement>, outing: InstallationOuting) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const hasInvoice = form.get('factura') === 'on';
    const nextStatus = form.get('estado_trabajo') === 'pendiente_cobro' ? 'pendiente_cobro' as const : 'finalizada' as const;
    const payload = {
      estado: nextStatus,
      fecha_fin: new Date().toISOString(),
      trabajo_realizado: String(form.get('trabajo_realizado') || '').trim(),
      cobrado: Number(form.get('cobrado') || 0),
      invertido: Number(form.get('invertido')),
      factura: hasInvoice,
    };
    setBusy(outing.id); setError(''); setNotice('');
    const supabase = createClient();
    if (nextStatus === 'finalizada') {
      const { data: pendingEquipment, error: pendingError } = await supabase
        .from('instalaciones_orden_equipos')
        .select('id')
        .eq('orden_id', outing.id)
        .is('estado', null)
        .limit(1);
      if (pendingError) { setError(`No se pudo validar los equipos de la orden. ${pendingError.message}`); setBusy(false); return; }
      if ((pendingEquipment || []).length > 0) {
        setError('No se pudo finalizar. Hay equipos pendientes: marca cada equipo como realizado u omitido (con motivo) en "Art?culos, cotizaciones y PDF" antes de finalizar.');
        setBusy(false);
        return;
      }
    }
    const { data, error: finishError } = await supabase.from('instalaciones_salidas').update(payload)
      .eq('id', outing.id).eq('estado', 'activa').select(outingColumns).single();
    if (finishError) { setError(`No se pudo finalizar esta instalaci?n. ${finishError.message}`); setBusy(false); return; }
    setOutings(current => current.map(item => item.id === outing.id ? data as InstallationOuting : item));
    setFinishingId(null); setNotice(`Instalaci?n de ${outing.lugar} finalizada.`); setBusy(false);
  }

  async function editOuting(event: FormEvent<HTMLFormElement>, outing: InstallationOuting) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const { data, error: saveError } = await createClient().from('instalaciones_salidas').update({ nombre_cliente: String(form.get('nombre_cliente') || '').trim(), lugar: String(form.get('lugar') || '').trim(), descripcion_solicitud: String(form.get('descripcion_solicitud') || '').trim(), notas: String(form.get('notas') || '').trim() }).eq('id', outing.id).select(outingColumns).single();
    if (saveError) { setError(`No se pudo actualizar nombre y ubicaci?n. ${saveError.message}`); return; }
    setOutings(current => current.map(item => item.id === outing.id ? data as InstallationOuting : item)); setEditingId(null); setNotice('Orden de trabajo actualizada.');
  }

  async function collectPayment(event: FormEvent<HTMLFormElement>, outing: InstallationOuting) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    setBusy(outing.id); setError(''); setNotice('');
    const supabase = createClient();
    const { data: pendingEquipment, error: pendingError } = await supabase
      .from('instalaciones_orden_equipos')
      .select('id')
      .eq('orden_id', outing.id)
      .is('estado', null)
      .limit(1);
    if (pendingError) { setError(`No se pudo validar los equipos de la orden. ${pendingError.message}`); setBusy(false); return; }
    if ((pendingEquipment || []).length > 0) {
      setError('No se pudo registrar el cobro. Hay equipos pendientes: marca cada equipo como realizado u omitido (con motivo) en "Art?culos, cotizaciones y PDF" antes de finalizar.');
      setBusy(false);
      return;
    }
    const { data, error: saveError } = await supabase.from('instalaciones_salidas').update({ estado: 'finalizada', cobrado: Number(form.get('cobrado')), factura: form.get('factura') === 'on' }).eq('id', outing.id).eq('estado', 'pendiente_cobro').select(outingColumns).single();
    if (saveError) { setError(`No se pudo registrar el cobro. ${saveError.message}`); setBusy(false); return; }
    setOutings(current => current.map(item => item.id === outing.id ? data as InstallationOuting : item)); setCollectingId(null); setNotice('Cobro registrado; orden finalizada.'); setBusy(false);
  }

  function editFields(outing: InstallationOuting) {
    return outing.estado === 'finalizada' ? null : editingId === outing.id
      ? <form className="outing-form outing-edit-form" onSubmit={event => editOuting(event, outing)}><label>Nombre<input name="nombre_cliente" defaultValue={outing.nombre_cliente || outing.lugar} required /></label><label>Ubicación<input name="lugar" defaultValue={outing.lugar} required /></label><label className="outing-wide">Descripción solicitada<textarea name="descripcion_solicitud" defaultValue={outing.descripcion_solicitud} required maxLength={4000} rows={2} /></label><label className="outing-wide">Notas y observaciones<textarea name="notas" defaultValue={outing.notas} maxLength={4000} rows={2} /></label><div className="outing-form-actions"><button type="button" className="outing-cancel-button" onClick={() => setEditingId(null)}>Cancelar</button><button className="installation-primary-link">Guardar</button></div></form>
      : <button className="outing-edit-button" type="button" onClick={() => setEditingId(outing.id)}>Editar nombre y ubicación</button>;
  }

  function orderDetails(outing: InstallationOuting) {
    return <><button type="button" className="outing-edit-button" onClick={() => setDetailId(detailId === outing.id ? null : outing.id)}>{detailId === outing.id ? 'Cerrar detalle' : 'Artículos, cotizaciones y PDF'}</button>{detailId === outing.id && <OrderDetails order={outing} />}</>;
  }

  return <>
    <section className="outing-summary" aria-label="Resumen de órdenes de trabajo">
      <article className="outing-active-total"><span>Instalaciones activas</span><b>{active.length}</b></article>
      <article><span>Total cobrado</span><b>{money(totals.cobrado)}</b></article>
      <article><span>Total invertido</span><b>{money(totals.invertido)}</b></article>
      <article className={totals.ganancia < 0 ? 'outing-loss' : ''}><span>Ganancia neta</span><b>{money(totals.ganancia)}</b><small>Facturas: − {money(totals.descuento)}</small></article>
    </section>

    <section className="outing-panel">
      <div className="outing-panel-heading"><div><span className="installation-eyebrow">NUEVA INSTALACIÓN</span><h2>Iniciar orden de trabajo</h2><p>Guarda el lugar al comenzar. Agrega el trabajo, cobro e inversión al finalizar.</p></div></div>
      <form className="outing-form outing-start-form" onSubmit={startOuting}>
        <label>Nombre del cliente<input name="nombre_cliente" required maxLength={180} placeholder="Nombre de la persona o empresa" value={orderClient} onChange={(event) => { setOrderClient(event.target.value); setSelectedEquipmentIds([]); }} /></label>
        <label>Ubicación<input name="lugar" required maxLength={180} placeholder="Dirección o lugar del trabajo" /></label>
        <label className="outing-wide">Descripción de lo solicitado<textarea name="descripcion_solicitud" required maxLength={4000} rows={2} placeholder="Describe lo que pidió el cliente" /></label>
        {equipment.filter((item) => item.cliente.trim().toLocaleLowerCase('es-GT') === orderClient.trim().toLocaleLowerCase('es-GT')).length > 0 && <fieldset className="outing-wide outing-equipment-picker"><legend>Equipos activos del cliente</legend>{equipment.filter((item) => item.cliente.trim().toLocaleLowerCase('es-GT') === orderClient.trim().toLocaleLowerCase('es-GT')).map((item) => <label key={item.id}><input type="checkbox" checked={selectedEquipmentIds.includes(item.id)} onChange={(event) => setSelectedEquipmentIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /><span><b>{item.codigo} · {item.alias || `${item.marca} ${item.modelo}`}</b><small>{item.ubicacion || 'Ubicación sin indicar'}</small></span></label>)}</fieldset>}
        <label>Cotización realizada <span>Opcional</span><select name="cotizacion_id" defaultValue=""><option value="">Sin cotización</option>{quotes.map((quote) => <option key={quote.id} value={quote.id}>{quote.numero} · {quote.cliente || 'Sin cliente'} · {money(quote.total)}</option>)}</select></label>
        <div className="outing-form-actions"><button className="installation-primary-link" type="submit" disabled={busy !== false}>{busy === 'start' ? 'Iniciando…' : 'Iniciar orden de trabajo'} <span>→</span></button></div>
      </form>
    </section>

    <label className="outing-search">Buscar órdenes<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nombre, ubicación o trabajo realizado" /></label>

    <div className="outing-date-filters"><label>Desde<input type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} /></label><label>Hasta<input type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} /></label></div>
    {error && <div className="outing-form-message outing-form-error" role="alert">{error}</div>}
    {notice && <div className="outing-form-message outing-form-success" role="status">{notice}</div>}

    <nav className="outing-state-tabs" aria-label="Estado de órdenes de trabajo"><button type="button" className={view === 'active' ? 'selected' : ''} onClick={() => setView('active')}>En curso <b>{active.length}</b></button><button type="button" className={view === 'pending' ? 'selected' : ''} onClick={() => setView('pending')}>Pendiente de cobro <b>{pending.length}</b></button><button type="button" className={view === 'completed' ? 'selected' : ''} onClick={() => setView('completed')}>Terminadas <b>{completed.length}</b></button></nav>
    {view === 'active' && <section className="outing-history">
      <div className="outing-history-heading"><div><span className="installation-eyebrow">EN PROCESO</span><h2>Instalaciones activas</h2></div><span>{active.length} {active.length === 1 ? 'activa' : 'activas'}</span></div>
      {!active.filter(matches).length ? <div className="price-empty"><b>{active.length ? 'No hay órdenes activas que coincidan' : 'No hay instalaciones activas'}</b><span>Al iniciar una orden, aparecerá aquí hasta que la finalices.</span></div> : <div className="outing-list">{active.filter(matches).map(outing => <article className="outing-card outing-card-active" key={outing.id}>
        <div className="outing-card-heading"><div><span className="outing-place-icon">↗</span><div><h3>{outing.numero} · {outing.nombre_cliente || outing.lugar}</h3><small>{outing.lugar} · Iniciada {dateTimeLabel(outing.fecha_inicio)}</small></div></div><span className="outing-active-badge"><i />En curso</span></div>
        {quoteBreakdown(outing)}
        {orderDetails(outing)}
        {editFields(outing)}
        {finishingId === outing.id ? <form className="outing-form outing-finish-form" onSubmit={event => finishOuting(event, outing)}>
          <label className="outing-wide">Trabajo realizado<textarea name="trabajo_realizado" required maxLength={4000} rows={3} placeholder="Describe la instalación o el trabajo realizado" /></label>
          <label>Cuánto se cobró (Q)<input name="cobrado" type="number" min="0" step="0.01" required={endingAs === 'finalizada'} placeholder={endingAs === 'pendiente_cobro' ? 'Vacío si aún no han pagado' : '0.00'} /></label>
          <label>Cuánto se invirtió (Q)<input name="invertido" type="number" min="0" step="0.01" required placeholder="0.00" /></label>
          <label>Estado al terminar<select name="estado_trabajo" value={endingAs} onChange={(event) => setEndingAs(event.target.value as 'pendiente_cobro' | 'finalizada')}><option value="pendiente_cobro">Trabajo terminado · cobro pendiente</option><option value="finalizada">Trabajo y cobro realizados</option></select></label>
          <label className="outing-invoice-toggle"><input name="factura" type="checkbox" /> Se entregó factura (descontar 5% del cobro)</label>
          <div className="outing-form-actions"><button className="outing-cancel-button" type="button" onClick={() => setFinishingId(null)}>Cancelar</button><button className="installation-primary-link" type="submit" disabled={busy === outing.id}>{busy === outing.id ? 'Finalizando…' : 'Finalizar instalación'} <span>✓</span></button></div>
        </form> : <div className="outing-active-actions"><span>Al finalizar, registra el trabajo, el cobro, la inversión y la factura.</span><button className="installation-primary-link" type="button" onClick={() => { setError(''); setEndingAs('pendiente_cobro'); setFinishingId(outing.id); }}>Finalizar salida <span>→</span></button></div>}
      </article>)}</div>}
    </section>}

    {view === 'pending' && <section className="outing-history">
      <div className="outing-history-heading"><div><span className="installation-eyebrow">PENDIENTE DE COBRO</span><h2>Trabajo terminado · pago pendiente</h2></div><span>{pending.filter(matches).length}</span></div>
      {!pending.filter(matches).length ? <div className="price-empty"><b>No hay cobros pendientes</b><span>Los trabajos terminados sin cobrar aparecerán aquí.</span></div> : <div className="outing-list">{pending.filter(matches).map(outing => <article className="outing-card" key={outing.id}><div className="outing-card-heading"><div><span className="outing-place-icon">Q</span><div><h3>{outing.numero} · {outing.nombre_cliente || outing.lugar}</h3><small>{outing.lugar} · Trabajo terminado {outing.fecha_fin ? dateTimeLabel(outing.fecha_fin) : ''}</small></div></div><span className="outing-active-badge">Pendiente de cobro</span></div>{editFields(outing)}<p className="outing-work">{outing.descripcion_solicitud || 'Sin detalle de equipo'}{outing.trabajo_realizado ? `\n\nTrabajo realizado: ${outing.trabajo_realizado}` : ''}</p>{outing.notas && <p className="outing-work">Notas: {outing.notas}</p>}{quoteBreakdown(outing)}{orderDetails(outing)}{collectingId === outing.id ? <form className="outing-form outing-finish-form" onSubmit={event => collectPayment(event, outing)}><label>Pago recibido (Q)<input name="cobrado" type="number" min="0" step="0.01" required autoFocus /></label><label className="outing-invoice-toggle"><input name="factura" type="checkbox" defaultChecked={outing.factura} /> Se entregó factura (descontar 5%)</label><div className="outing-form-actions"><button className="outing-cancel-button" type="button" onClick={() => setCollectingId(null)}>Cancelar</button><button className="installation-primary-link">Registrar cobro y finalizar</button></div></form> : <div className="outing-active-actions"><span>Inversión registrada: {money(Number(outing.invertido))}</span><button className="installation-primary-link" type="button" onClick={() => setCollectingId(outing.id)}>Registrar cobro</button></div>}</article>)}</div>}
    </section>}

    {view === 'completed' && <section className="outing-history">
      <div className="outing-history-heading"><div><span className="installation-eyebrow">HISTORIAL</span><h2>Instalaciones finalizadas</h2></div><span>{completed.filter(matches).length} {completed.length === 1 ? 'registro' : 'registros'}</span></div>
      {!completed.filter(matches).length ? <div className="price-empty"><b>{completed.length ? 'No hay órdenes que coincidan' : 'Aún no hay instalaciones finalizadas'}</b><span>Las órdenes cobradas aparecerán aquí.</span></div> : <div className="outing-list">{completed.filter(matches).map(outing => <article className="outing-card" key={outing.id}>
        <div className="outing-card-heading"><div><span className="outing-place-icon">↗</span><div><h3>{outing.numero} · {outing.nombre_cliente || outing.lugar}</h3><small>{outing.lugar} · {dateTimeLabel(outing.fecha_inicio)} – {outing.fecha_fin ? dateTimeLabel(outing.fecha_fin) : '—'}</small></div></div><b className={`outing-profit ${Number(outing.ganancia) < 0 ? 'outing-loss' : ''}`}>{money(Number(outing.ganancia))}<small>ganancia neta</small></b></div>
        <p className="outing-work">{outing.trabajo_realizado}</p>
        {editFields(outing)}
        {quoteBreakdown(outing)}
        {orderDetails(outing)}
        <div className="outing-card-metrics"><span><small>Duración</small><b>{outing.fecha_fin ? `${daysBetween(outing.fecha_inicio, outing.fecha_fin)} ${daysBetween(outing.fecha_inicio, outing.fecha_fin) === 1 ? 'día' : 'días'}` : '—'}</b></span><span><small>Cobrado</small><b>{money(Number(outing.cobrado))}</b></span><span><small>Inversión</small><b>{money(Number(outing.invertido))}</b></span>{outing.factura && <span><small>Descuento factura (5%)</small><b>− {money(Number(outing.descuento_factura))}</b></span>}</div>
      </article>)}</div>}
    </section>}
  </>;
}
