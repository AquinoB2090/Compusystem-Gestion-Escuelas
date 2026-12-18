'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createClient } from '@/lib/supabase/client';

type Order = { id: number; numero: string; nombre_cliente: string; lugar: string; estado: string; tecnico: string; fecha_inicio: string; fecha_fin: string | null; descripcion_solicitud: string; trabajo_realizado: string | null; notas: string; cotizacion_id?: number | null; orden_anterior_id?: number | null; orden_siguiente_id?: number | null; descuento_tipo: 'porcentaje' | 'monto' | null; descuento_valor: number; motivo_descuento: string };
type Quote = { id: number; numero: string; cliente: string; total: number; moneda: 'GTQ' | 'USD'; articulos: Array<{ descripcion: string; quantity: number; precio_final?: number; unit_price: number }> };
type Item = { id: number; cotizacion_id: number | null; descripcion: string; cantidad: number; unidad: string; costo_unitario: number; moneda: 'GTQ' | 'USD'; asumido_por: 'cliente' | 'empresa' };
type OrderEquipment = { id: number; equipo_id: number; tipo_servicio: string; estado: 'realizado' | 'omitido' | null; motivo_omision: string; observaciones: string; repuestos: string; tecnico: string; instalaciones_equipos?: { codigo: string; alias: string; marca: string; modelo: string; periodo_mantenimiento_meses: number } | null };
type EquipmentOption = { id: number; codigo: string; alias: string; marca: string; modelo: string };
type ChainEntry = { id: number; numero: string; estado: string; nombre_cliente: string; descripcion_solicitud: string; fecha_inicio: string; orden_anterior_id: number | null; orden_siguiente_id: number | null };
const money = (amount: number, currency: 'GTQ' | 'USD') => new Intl.NumberFormat('es-GT', { style: 'currency', currency }).format(amount);

export default function OrderDetails({ order, role }: { order: Order; role: 'admin' | 'ventas' }) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<Item[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [linked, setLinked] = useState<number[]>([]);
  const [orderEquipment, setOrderEquipment] = useState<OrderEquipment[]>([]);
  const [previousOmitted, setPreviousOmitted] = useState<Array<{ id: number; instalaciones_equipos: { codigo: string; alias: string } | null; motivo_omision: string }>>([]);
  const [equipmentOptions, setEquipmentOptions] = useState<EquipmentOption[]>([]);
  const [equipmentToAdd, setEquipmentToAdd] = useState('');
  const [registerEquipment, setRegisterEquipment] = useState(false);
  const [newEquipment, setNewEquipment] = useState({ alias: '', marca: '', modelo: '', numero_serie: '', capacidad_btu: '', ubicacion: '', fecha_instalacion: '' });
  const [historicService, setHistoricService] = useState({ equipo_id: '', tipo_servicio: 'mantenimiento', estado: 'realizado', motivo_omision: '', observaciones: '', repuestos: '', tecnico: '' });
  const [chain, setChain] = useState<ChainEntry[]>([]);
  const [quoteToAdd, setQuoteToAdd] = useState('');
  const [form, setForm] = useState({ descripcion: '', cantidad: '1', unidad: 'unidad', costo_unitario: '', moneda: 'GTQ' as 'GTQ' | 'USD', asumido_por: 'cliente' as 'cliente' | 'empresa' });
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [discount, setDiscount] = useState({ tipo: order.descuento_tipo || 'monto', valor: String(order.descuento_valor || ''), motivo: order.motivo_descuento || '' });
  const [hideCompanyCost, setHideCompanyCost] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const isClosed = order.estado === 'finalizada';
  const linkedItems = items.filter((item) => item.asumido_por === 'cliente');
  const companiesItems = items.filter((item) => item.asumido_por === 'empresa');
  const currencies = [...new Set(linkedItems.map((item) => item.moneda))];
  const subtotal = (currency: 'GTQ' | 'USD') => linkedItems.filter((item) => item.moneda === currency).reduce((sum, item) => sum + Number(item.cantidad) * Number(item.costo_unitario), 0);
  const totals = currencies.map((currency) => {
    const sub = subtotal(currency);
    const requested = Number(discount.valor) || 0;
    const discountAmount = discount.tipo === 'porcentaje' ? sub * Math.min(100, requested) / 100 : currency === currencies[0] ? Math.min(sub, requested) : 0;
    return { currency, subtotal: sub, discountAmount, total: Math.max(0, sub - discountAmount) };
  });
  const chainEntries = useMemo(() => {
    const byId = new Map(chain.map((entry) => [entry.id, entry]));
    let cursor = byId.get(order.id);
    if (!cursor) return [];
    const seen = new Set<number>();
    while (cursor.orden_anterior_id && !seen.has(cursor.id)) {
      seen.add(cursor.id); const previous = byId.get(cursor.orden_anterior_id); if (!previous) break; cursor = previous;
    }
    const result: ChainEntry[] = []; seen.clear();
    while (cursor && !seen.has(cursor.id)) {
      result.push(cursor); seen.add(cursor.id); cursor = cursor.orden_siguiente_id ? byId.get(cursor.orden_siguiente_id) : undefined;
    }
    return result;
  }, [chain, order.id]);

  async function load() {
    const [{ data: itemData }, { data: quoteData }, { data: linkData }, { data: serviceData }, { data: optionData }, { data: chainData }, { data: omittedData }] = await Promise.all([
      supabase.from('instalaciones_orden_items').select('id,cotizacion_id,descripcion,cantidad,unidad,costo_unitario,moneda,asumido_por').eq('orden_id', order.id).order('id'),
      supabase.from('instalaciones_cotizaciones').select('id,numero,cliente,total,moneda,articulos').order('creado_en', { ascending: false }),
      supabase.from('instalaciones_orden_cotizaciones').select('cotizacion_id').eq('orden_id', order.id),
      supabase.from('instalaciones_orden_equipos').select('id,equipo_id,tipo_servicio,estado,motivo_omision,observaciones,repuestos,tecnico,instalaciones_equipos(codigo,alias,marca,modelo,periodo_mantenimiento_meses)').eq('orden_id', order.id),
      isClosed && role === 'admin'
        ? supabase.from('instalaciones_equipos').select('id,codigo,alias,marca,modelo').eq('cliente', order.nombre_cliente)
        : supabase.from('instalaciones_equipos').select('id,codigo,alias,marca,modelo').eq('cliente', order.nombre_cliente).eq('activo', true),
      supabase.from('instalaciones_salidas').select('id,numero,estado,nombre_cliente,descripcion_solicitud,fecha_inicio,orden_anterior_id,orden_siguiente_id').order('fecha_inicio'),
      order.orden_anterior_id ? supabase.from('instalaciones_orden_equipos').select('id,motivo_omision,instalaciones_equipos(codigo,alias)').eq('orden_id', order.orden_anterior_id).eq('estado', 'omitido') : Promise.resolve({ data: [] }),
    ]);
    const linkedIds = (linkData || []).map((row) => row.cotizacion_id as number);
    setItems((itemData || []) as Item[]); setQuotes((quoteData || []) as Quote[]); setLinked([...new Set([...linkedIds, ...(order.cotizacion_id ? [order.cotizacion_id] : [])])]);
    setOrderEquipment((serviceData || []) as unknown as OrderEquipment[]); setEquipmentOptions((optionData || []) as EquipmentOption[]);
    setChain((chainData || []) as ChainEntry[]);
    setPreviousOmitted((omittedData || []) as unknown as typeof previousOmitted);
  }
  useEffect(() => { void load(); }, [order.id]);

  async function addQuote() {
    const id = Number(quoteToAdd); const quote = quotes.find((item) => item.id === id);
    if (!quote || linked.includes(id)) return;
    setBusy(true); setError('');
    const { error: linkError } = await supabase.from('instalaciones_orden_cotizaciones').insert({ orden_id: order.id, cotizacion_id: id });
    if (linkError) { setError(linkError.code === '23505' ? 'Esa cotización ya está vinculada a esta orden.' : 'No se pudo vincular la cotización.'); setBusy(false); return; }
    const lines = quote.articulos.map((row) => ({ orden_id: order.id, cotizacion_id: id, descripcion: row.descripcion, cantidad: Number(row.quantity), unidad: 'unidad', costo_unitario: Number(row.precio_final ?? row.unit_price), moneda: quote.moneda, asumido_por: 'cliente' }));
    const { error: itemError } = await supabase.from('instalaciones_orden_items').insert(lines);
    if (itemError) { await supabase.from('instalaciones_orden_cotizaciones').delete().eq('orden_id', order.id).eq('cotizacion_id', id); setError('No se pudieron copiar los artículos de la cotización.'); setBusy(false); return; }
    setLinked((current) => [...current, id]); setQuoteToAdd(''); setNotice(`Se agregó ${quote.numero} con sus artículos.`); await load(); setBusy(false);
  }

  async function unlinkQuote(id: number) {
    setError('');
    const [{ error: itemError }, { error: linkError }] = await Promise.all([
      supabase.from('instalaciones_orden_items').delete().eq('orden_id', order.id).eq('cotizacion_id', id),
      supabase.from('instalaciones_orden_cotizaciones').delete().eq('orden_id', order.id).eq('cotizacion_id', id),
    ]);
    if (itemError || linkError) { setError('No se pudo quitar la cotización.'); return; }
    setLinked((current) => current.filter((quoteId) => quoteId !== id)); await load();
  }

  async function createSuccessor() {
    if (!isClosed || order.orden_siguiente_id) return;
    setError(''); setBusy(true);
    const { data, error: createError } = await supabase.rpc('instalaciones_crear_orden_sucesora', { p_orden_id: order.id });
    const nextOrderId = Number(data);
    if (createError || !Number.isSafeInteger(nextOrderId) || nextOrderId < 1) {
      setError(createError?.message || 'No se pudo obtener el número de la nueva orden. Aplica la migración de sucesoras.');
      setBusy(false); return;
    }
    window.location.href = `/instalaciones/salidas?orden=${nextOrderId}`;
  }
  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    const payload = { orden_id: order.id, ...form, descripcion: form.descripcion.trim(), cantidad: Number(form.cantidad), costo_unitario: Number(form.costo_unitario) };
    const query = editingItemId === null
      ? supabase.from('instalaciones_orden_items').insert(payload)
      : supabase.from('instalaciones_orden_items').update(payload).eq('id', editingItemId);
    const { error: itemError } = await query;
    if (itemError) { setError('No se pudo guardar el artículo manual.'); return; }
    setForm({ descripcion: '', cantidad: '1', unidad: 'unidad', costo_unitario: '', moneda: 'GTQ', asumido_por: 'cliente' }); setEditingItemId(null); await load();
  }

  function editItem(item: Item) {
    setEditingItemId(item.id);
    setForm({ descripcion: item.descripcion, cantidad: String(item.cantidad), unidad: item.unidad, costo_unitario: String(item.costo_unitario), moneda: item.moneda, asumido_por: item.asumido_por });
  }

  async function removeItem(item: Item) {
    const { error: itemError } = await supabase.from('instalaciones_orden_items').delete().eq('id', item.id);
    if (itemError) setError('No se pudo eliminar el artículo.'); else await load();
  }

  async function saveEquipmentService(event: FormEvent<HTMLFormElement>, service: OrderEquipment) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const state = String(form.get('estado') || '') as 'realizado' | 'omitido' | '';
    const reason = String(form.get('motivo_omision') || '').trim();
    if (state === 'omitido' && !reason) { setError('El motivo es obligatorio al omitir un equipo.'); return; }
    const { error: updateError } = await supabase.from('instalaciones_orden_equipos').update({ tipo_servicio: form.get('tipo_servicio'), estado: state || null, motivo_omision: reason, observaciones: String(form.get('observaciones') || '').trim(), repuestos: String(form.get('repuestos') || '').trim(), tecnico: String(form.get('tecnico') || '').trim() }).eq('id', service.id);
    if (updateError) { setError('No se pudo actualizar el servicio del equipo.'); return; }
    const technicians = [...new Set(orderEquipment.map((row) => row.id === service.id ? String(form.get('tecnico') || '').trim() : row.tecnico.trim()).filter(Boolean))];
    const { error: orderUpdateError } = await supabase.from('instalaciones_salidas').update({ tecnico: technicians.join(', ') }).eq('id', order.id);
    if (orderUpdateError) { setError('El servicio se guardó, pero no se pudo actualizar el filtro de técnicos de la orden.'); }
    if (state === 'realizado' && form.get('tipo_servicio') === 'mantenimiento') {
      const today = new Date(); const next = new Date(today); next.setMonth(next.getMonth() + (service.instalaciones_equipos?.periodo_mantenimiento_meses || 6));
      await supabase.from('instalaciones_equipos').update({ ultimo_mantenimiento: today.toISOString().slice(0, 10), proximo_mantenimiento: next.toISOString().slice(0, 10) }).eq('id', service.equipo_id);
    }
    await load(); setNotice('Servicio del equipo actualizado.');
  }

  async function addEquipment() {
    const equipoId = Number(equipmentToAdd); if (!equipoId) return;
    const { error: insertError } = await supabase.from('instalaciones_orden_equipos').insert({ orden_id: order.id, equipo_id: equipoId });
    if (insertError) { setError(insertError.code === '23505' ? 'Ese equipo ya está agregado a esta orden.' : 'No se pudo agregar el equipo.'); return; }
    setEquipmentToAdd(''); await load();
  }

  async function registerEquipmentForOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    const { data, error: insertError } = await supabase.from('instalaciones_equipos').insert({ cliente: order.nombre_cliente, ...newEquipment, capacidad_btu: newEquipment.capacidad_btu ? Number(newEquipment.capacidad_btu) : null, fecha_instalacion: newEquipment.fecha_instalacion || null }).select('id').single();
    if (insertError || !data) { setError(insertError?.message || 'No se pudo registrar el equipo.'); setBusy(false); return; }
    const { error: attachError } = await supabase.from('instalaciones_orden_equipos').insert({ orden_id: order.id, equipo_id: data.id });
    if (attachError) { setError(`Equipo creado, pero no quedó en la orden: ${attachError.message}`); setBusy(false); await load(); return; }
    setNewEquipment({ alias: '', marca: '', modelo: '', numero_serie: '', capacidad_btu: '', ubicacion: '', fecha_instalacion: '' }); setRegisterEquipment(false); setNotice('Equipo registrado y agregado a la orden.'); await load(); setBusy(false);
  }

  async function removeEquipment(service: OrderEquipment) {
    const { error: deleteError } = await supabase.from('instalaciones_orden_equipos').delete().eq('id', service.id);
    if (deleteError) setError('No se pudo quitar el equipo de la orden.'); else await load();
  }

  async function completeHistoricalEquipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    if (historicService.estado === 'omitido' && !historicService.motivo_omision.trim()) { setError('Indica el motivo obligatorio de la omisión.'); return; }
    const { error: rpcError } = await supabase.rpc('instalaciones_completar_equipo_orden_historica', {
      p_orden_id: order.id,
      p_equipo_id: Number(historicService.equipo_id),
      p_tipo_servicio: historicService.tipo_servicio,
      p_estado: historicService.estado,
      p_motivo_omision: historicService.motivo_omision.trim(),
      p_observaciones: historicService.observaciones.trim(),
      p_repuestos: historicService.repuestos.trim(),
      p_tecnico: historicService.tecnico.trim(),
    });
    if (rpcError) { setError(rpcError.message); return; }
    setNotice('Detalle histórico agregado y registrado en auditoría.'); await load();
  }

  async function applyDiscount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    const max = totals[0]?.subtotal ?? 0;
    const amount = discount.tipo === 'porcentaje' ? max * Number(discount.valor) / 100 : Number(discount.valor);
    if (!discount.motivo.trim()) { setError('Escribe el motivo del descuento.'); return; }
    if (amount < 0 || amount > max) { setError('El descuento no puede superar el total de los artículos cobrados.'); return; }
    const { data: auth } = await supabase.auth.getUser();
    const { error: updateError } = await supabase.from('instalaciones_salidas').update({ descuento_tipo: discount.tipo, descuento_valor: Number(discount.valor), motivo_descuento: discount.motivo.trim(), descuento_por: auth.user?.id ?? null }).eq('id', order.id);
    if (updateError) { setError('No se pudo guardar el descuento.'); return; }
    setNotice('Descuento guardado.');
  }

  function downloadPdf() {
    const pdf = new jsPDF({ format: 'letter', unit: 'mm' });
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(17); pdf.text('ORDEN DE TRABAJO', 14, 18);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.text(`${order.numero} · ${new Date(order.fecha_inicio).toLocaleDateString('es-GT')}`, 14, 25);
    pdf.text(`Cliente: ${order.nombre_cliente || '—'}`, 14, 33); pdf.text(`Ubicación: ${order.lugar || '—'}`, 14, 39);
    pdf.text(`Técnico: ${order.tecnico || '—'}`, 14, 45); pdf.text(`Estado: ${order.estado}`, 14, 51);
    pdf.setFont('helvetica', 'bold'); pdf.text('Solicitado', 14, 61); pdf.setFont('helvetica', 'normal');
    const request = pdf.splitTextToSize(order.descripcion_solicitud || 'Sin detalle de equipo', 180); pdf.text(request, 14, 67);
    let startY = 73 + request.length * 5;
    if (order.trabajo_realizado) { startY += 3; pdf.setFont('helvetica', 'bold'); pdf.text('Trabajo realizado', 14, startY); pdf.setFont('helvetica', 'normal'); const work = pdf.splitTextToSize(order.trabajo_realizado, 180); pdf.text(work, 14, startY + 6); startY += 7 + work.length * 5; }
    if (orderEquipment.length) {
      autoTable(pdf, { startY, head: [['Equipo', 'Servicio', 'Estado', 'Técnico', 'Observaciones / repuestos']], body: orderEquipment.map((row) => [`${row.instalaciones_equipos?.codigo || ''} ${row.instalaciones_equipos?.alias || ''}`, row.tipo_servicio, row.estado === 'omitido' ? `Omitido: ${row.motivo_omision}` : row.estado || 'Pendiente', row.tecnico || order.tecnico, [row.observaciones, row.repuestos ? `Repuestos: ${row.repuestos}` : ''].filter(Boolean).join(' · ')]), styles: { fontSize: 7 }, headStyles: { fillColor: [35, 44, 69] } });
      startY = ((pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? startY) + 7;
    }
    const visibleItems = items.filter((item) => !(hideCompanyCost && item.asumido_por === 'empresa'));
    autoTable(pdf, { startY, head: [['Artículo', 'Origen', 'Cantidad', 'Unidad', 'Unitario', 'Asume']], body: visibleItems.map((item) => [item.descripcion, item.cotizacion_id ? quotes.find((quote) => quote.id === item.cotizacion_id)?.numero || 'Cotización' : 'Manual', String(item.cantidad), item.unidad, money(Number(item.costo_unitario), item.moneda), item.asumido_por === 'empresa' ? 'Empresa' : 'Cliente']), styles: { fontSize: 7 }, headStyles: { fillColor: [35, 44, 69] } });
    let y = (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80;
    for (const row of totals) { y += 7; pdf.text(`Subtotal ${money(row.subtotal, row.currency)}`, 196, y, { align: 'right' }); y += 6; pdf.text(`Descuento − ${money(row.discountAmount, row.currency)}`, 196, y, { align: 'right' }); y += 6; pdf.setFont('helvetica', 'bold'); pdf.text(`Total ${money(row.total, row.currency)}`, 196, y, { align: 'right' }); pdf.setFont('helvetica', 'normal'); }
    if (discount.motivo.trim()) { y += 7; pdf.text(pdf.splitTextToSize(`Motivo del descuento: ${discount.motivo}`, 180), 14, y); }
    if (order.notas) { y += 10; pdf.text(pdf.splitTextToSize(`Notas: ${order.notas}`, 180), 14, y); }
    pdf.save(`${order.numero}.pdf`);
  }

  async function downloadChainPdf() {
    if (!chainEntries.length) return;
    setError('');
    const { data, error: queryError } = await supabase.from('instalaciones_orden_equipos')
      .select('orden_id,tipo_servicio,estado,motivo_omision,observaciones,repuestos,tecnico,instalaciones_equipos(codigo,alias),instalaciones_salidas(numero,fecha_inicio,estado)')
      .in('orden_id', chainEntries.map((entry) => entry.id));
    if (queryError) { setError('No se pudo cargar el detalle de la cadena para exportar.'); return; }
    type ChainService = { orden_id: number; tipo_servicio: string; estado: string | null; motivo_omision: string; observaciones: string; repuestos: string; tecnico: string; instalaciones_equipos: { codigo: string; alias: string } | { codigo: string; alias: string }[] | null; instalaciones_salidas: { numero: string; fecha_inicio: string; estado: string } | { numero: string; fecha_inicio: string; estado: string }[] | null };
    const rows = (data || []) as unknown as ChainService[];
    const pdf = new jsPDF({ format: 'letter', unit: 'mm' });
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); pdf.text('HISTORIAL DE LA CADENA DE ÓRDENES', 14, 18);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.text(`${order.nombre_cliente} · ${chainEntries.length} órdenes`, 14, 25);
    autoTable(pdf, {
      startY: 32,
      head: [['Fecha', 'Orden / estado', 'Equipo', 'Servicio', 'Técnico', 'Resultado / observaciones / repuestos']],
      body: rows.map((row) => {
        const linkedOrder = Array.isArray(row.instalaciones_salidas) ? row.instalaciones_salidas[0] : row.instalaciones_salidas;
        const device = Array.isArray(row.instalaciones_equipos) ? row.instalaciones_equipos[0] : row.instalaciones_equipos;
        const result = row.estado === 'omitido' ? `Omitido: ${row.motivo_omision || 'sin motivo'}` : row.estado || 'Pendiente';
        return [linkedOrder?.fecha_inicio?.slice(0, 10) || '', `${linkedOrder?.numero || `#${row.orden_id}`} · ${linkedOrder?.estado || ''}`, `${device?.codigo || ''} ${device?.alias || ''}`, row.tipo_servicio, row.tecnico || '—', [result, row.observaciones, row.repuestos ? `Repuestos: ${row.repuestos}` : ''].filter(Boolean).join(' · ')];
      }),
      styles: { fontSize: 7, cellWidth: 'wrap' }, headStyles: { fillColor: [35, 44, 69] },
    });
    pdf.save(`${order.numero}-cadena.pdf`);
  }

  return <section className="order-detail-panel"><div className="order-detail-heading"><div><span className="installation-eyebrow">DETALLE · {order.numero}</span><h3>{order.nombre_cliente || 'Cliente sin nombre'}</h3></div><button type="button" className="review-secondary" onClick={downloadPdf}>Descargar PDF</button></div>
    {error && <div className="outing-form-message outing-form-error" role="alert">{error}</div>}{notice && <div className="outing-form-message outing-form-success" role="status">{notice}</div>}
    {chainEntries.length > 1 && <section className="order-detail-section"><div className="order-chain-heading"><h4>Cadena de órdenes</h4><button type="button" className="review-secondary" onClick={() => void downloadChainPdf()}>Descargar historial PDF</button></div><div className="order-chain">{chainEntries.map((entry) => <a className={entry.id === order.id ? 'current' : ''} key={entry.id} href={`/instalaciones/salidas?orden=${entry.id}`}><b>{entry.numero}</b><small>{new Date(entry.fecha_inicio).toLocaleDateString('es-GT')} · {entry.estado}</small><span>{entry.descripcion_solicitud || 'Sin resumen'}</span></a>)}</div></section>}
    {previousOmitted.length > 0 && <section className="previous-omitted"><b>Equipos omitidos en {chain.find((entry) => entry.id === order.orden_anterior_id)?.numero}</b>{previousOmitted.map((entry) => <span key={entry.id}>{entry.instalaciones_equipos?.codigo} · {entry.instalaciones_equipos?.alias || 'Equipo'}: {entry.motivo_omision}</span>)}</section>}
    {isClosed && !order.orden_siguiente_id && <button className="review-secondary order-create-next" type="button" disabled={busy} onClick={() => void createSuccessor()}>{busy ? 'Creando orden…' : 'Crear siguiente orden'}</button>}
    {isClosed && role === 'admin' && !orderEquipment.length && <section className="historical-equipment"><div><b>Completar detalle histórico</b><small>Esta orden no tiene equipos asociados. La corrección se guardará en auditoría.</small></div><form onSubmit={(event) => void completeHistoricalEquipment(event)}><label>Equipo<select required value={historicService.equipo_id} onChange={(event) => setHistoricService({ ...historicService, equipo_id: event.target.value })}><option value="">Selecciona equipo del cliente</option>{equipmentOptions.map((option) => <option key={option.id} value={option.id}>{option.codigo} · {option.alias || `${option.marca} ${option.modelo}`}</option>)}</select></label><label>Servicio<select value={historicService.tipo_servicio} onChange={(event) => setHistoricService({ ...historicService, tipo_servicio: event.target.value })}><option value="mantenimiento">Mantenimiento</option><option value="reparacion">Reparación</option><option value="instalacion">Instalación</option><option value="diagnostico">Diagnóstico</option></select></label><label>Resultado<select value={historicService.estado} onChange={(event) => setHistoricService({ ...historicService, estado: event.target.value })}><option value="realizado">Realizado</option><option value="omitido">Omitido</option></select></label>{historicService.estado === 'omitido' && <label>Motivo obligatorio<input required value={historicService.motivo_omision} onChange={(event) => setHistoricService({ ...historicService, motivo_omision: event.target.value })} /></label>}<label>Técnico<input value={historicService.tecnico} onChange={(event) => setHistoricService({ ...historicService, tecnico: event.target.value })} /></label><label className="historical-wide">Observaciones<textarea rows={2} value={historicService.observaciones} onChange={(event) => setHistoricService({ ...historicService, observaciones: event.target.value })} /></label><label className="historical-wide">Repuestos<textarea rows={2} value={historicService.repuestos} onChange={(event) => setHistoricService({ ...historicService, repuestos: event.target.value })} /></label><button className="review-secondary" disabled={!historicService.equipo_id}>Guardar corrección histórica</button></form></section>}
    <section className="order-detail-section"><h4>Equipos y servicios</h4>{!isClosed && <div className="order-quote-add">{equipmentOptions.some((option) => !orderEquipment.some((service) => service.equipo_id === option.id)) && <><select value={equipmentToAdd} onChange={(event) => setEquipmentToAdd(event.target.value)}><option value="">Agregar equipo existente</option>{equipmentOptions.filter((option) => !orderEquipment.some((service) => service.equipo_id === option.id)).map((option) => <option key={option.id} value={option.id}>{option.codigo} · {option.alias || `${option.marca} ${option.modelo}`}</option>)}</select><button className="review-secondary" type="button" disabled={!equipmentToAdd} onClick={() => void addEquipment()}>Agregar</button></>}<button className="review-secondary" type="button" onClick={() => setRegisterEquipment((current) => !current)}>{registerEquipment ? 'Cerrar registro' : 'Registrar equipo nuevo'}</button></div>}{!isClosed && registerEquipment && <form className="order-register-equipment-form" onSubmit={(event) => void registerEquipmentForOrder(event)}><label>Alias<input required maxLength={120} value={newEquipment.alias} onChange={(event) => setNewEquipment({ ...newEquipment, alias: event.target.value })} /></label><label>Marca<input maxLength={100} value={newEquipment.marca} onChange={(event) => setNewEquipment({ ...newEquipment, marca: event.target.value })} /></label><label>Modelo<input maxLength={100} value={newEquipment.modelo} onChange={(event) => setNewEquipment({ ...newEquipment, modelo: event.target.value })} /></label><label>Número de serie<input maxLength={120} value={newEquipment.numero_serie} onChange={(event) => setNewEquipment({ ...newEquipment, numero_serie: event.target.value })} /></label><label>Capacidad BTU<input type="number" min="1" step="1" value={newEquipment.capacidad_btu} onChange={(event) => setNewEquipment({ ...newEquipment, capacidad_btu: event.target.value })} /></label><label>Ubicación<input maxLength={180} value={newEquipment.ubicacion} onChange={(event) => setNewEquipment({ ...newEquipment, ubicacion: event.target.value })} /></label><label>Fecha de instalación<input type="date" value={newEquipment.fecha_instalacion} onChange={(event) => setNewEquipment({ ...newEquipment, fecha_instalacion: event.target.value })} /></label><button className="review-secondary" disabled={busy}>Crear y agregar a la orden</button></form>}{!orderEquipment.length ? <small>{order.descripcion_solicitud ? 'No hay equipos seleccionados para esta orden.' : 'Sin detalle de equipo.'}</small> : orderEquipment.map((service) => <form className="order-service-form" key={service.id} onSubmit={(event) => void saveEquipmentService(event, service)}><div><b>{service.instalaciones_equipos?.codigo} · {service.instalaciones_equipos?.alias || service.instalaciones_equipos?.marca || 'Equipo'}</b>{!isClosed && <button type="button" onClick={() => void removeEquipment(service)}>Quitar de la orden</button>}</div><label>Tipo de servicio<select name="tipo_servicio" defaultValue={service.tipo_servicio} disabled={isClosed}><option value="mantenimiento">Mantenimiento</option><option value="reparacion">Reparación</option><option value="instalacion">Instalación</option><option value="diagnostico">Diagnóstico</option></select></label><label>Estado<select name="estado" defaultValue={service.estado || ''} disabled={isClosed}><option value="">Pendiente de definir</option><option value="realizado">Realizado</option><option value="omitido">Omitido</option></select></label><label>Técnico<input name="tecnico" defaultValue={service.tecnico || order.tecnico} disabled={isClosed} /></label><label>Motivo si se omite<input name="motivo_omision" defaultValue={service.motivo_omision} disabled={isClosed} /></label><label className="order-service-wide">Observaciones<textarea name="observaciones" defaultValue={service.observaciones} disabled={isClosed} rows={2} /></label><label className="order-service-wide">Repuestos<textarea name="repuestos" defaultValue={service.repuestos} disabled={isClosed} rows={2} /></label>{!isClosed && <button className="review-secondary">Guardar servicio</button>}</form>)}</section>
    <section className="order-detail-section"><h4>Cotizaciones vinculadas</h4>{!isClosed && <div className="order-quote-add"><select value={quoteToAdd} onChange={(event) => setQuoteToAdd(event.target.value)}><option value="">Selecciona cotización</option>{quotes.filter((quote) => !linked.includes(quote.id)).map((quote) => <option key={quote.id} value={quote.id}>{quote.numero} · {quote.cliente || 'Sin cliente'} · {money(Number(quote.total), quote.moneda)}</option>)}</select><button type="button" className="review-secondary" disabled={!quoteToAdd || busy} onClick={() => void addQuote()}>Agregar cotización</button></div>}{linked.map((id) => { const quote = quotes.find((row) => row.id === id); return <div className="order-linked-quote" key={id}><b>{quote?.numero || `Cotización ${id}`}</b>{!isClosed && <button type="button" onClick={() => void unlinkQuote(id)}>Desvincular y quitar artículos</button>}</div>; })}</section>
    <section className="order-detail-section"><h4>Artículos de la orden</h4>{!items.length ? <small>No hay artículos registrados.</small> : <div className="order-items-table">{items.map((item) => <div key={item.id}><span><b>{item.descripcion}</b><small>{item.cotizacion_id ? `Cotización ${quotes.find((quote) => quote.id === item.cotizacion_id)?.numero || ''}` : 'Manual'} · {item.cantidad} {item.unidad} · {item.asumido_por === 'cliente' ? 'Cobrar al cliente' : 'Costo de empresa'}</small></span><b>{money(Number(item.cantidad) * Number(item.costo_unitario), item.moneda)}</b>{!isClosed && <><button type="button" onClick={() => editItem(item)}>Editar</button><button type="button" onClick={() => void removeItem(item)}>Quitar</button></>}</div>)}</div>}
      {!isClosed && <form className="order-manual-form" onSubmit={(event) => void addItem(event)}><label>Descripción<input required maxLength={240} value={form.descripcion} onChange={(event) => setForm({ ...form, descripcion: event.target.value })} /></label><label>Cantidad<input type="number" min="0.01" step="0.01" required value={form.cantidad} onChange={(event) => setForm({ ...form, cantidad: event.target.value })} /></label><label>Unidad<input required maxLength={30} value={form.unidad} onChange={(event) => setForm({ ...form, unidad: event.target.value })} /></label><label>Costo unitario<input type="number" min="0" step="0.01" required value={form.costo_unitario} onChange={(event) => setForm({ ...form, costo_unitario: event.target.value })} /></label><label>Moneda<select value={form.moneda} onChange={(event) => setForm({ ...form, moneda: event.target.value as 'GTQ' | 'USD' })}><option value="GTQ">GTQ</option><option value="USD">USD</option></select></label><label>Asumido por<select value={form.asumido_por} onChange={(event) => setForm({ ...form, asumido_por: event.target.value as 'cliente' | 'empresa' })}><option value="cliente">Cobrar al cliente</option><option value="empresa">Costo de la empresa</option></select></label><button className="review-secondary">{editingItemId ? 'Guardar artículo' : 'Agregar artículo'}</button>{editingItemId && <button type="button" className="outing-cancel-button" onClick={() => { setEditingItemId(null); setForm({ descripcion: '', cantidad: '1', unidad: 'unidad', costo_unitario: '', moneda: 'GTQ', asumido_por: 'cliente' }); }}>Cancelar edición</button>}</form>}
      <label className="order-pdf-toggle"><input type="checkbox" checked={hideCompanyCost} onChange={(event) => setHideCompanyCost(event.target.checked)} /> Ocultar costos de empresa en el PDF del cliente</label>
      <div className="order-total-list">{totals.map((row) => <div key={row.currency}><span>Subtotal {money(row.subtotal, row.currency)} · Descuento {money(row.discountAmount, row.currency)}</span><b>Total {money(row.total, row.currency)}</b></div>)}<small>Costos absorbidos por la empresa: {companiesItems.map((item) => `${item.descripcion} (${money(Number(item.cantidad) * Number(item.costo_unitario), item.moneda)})`).join(' · ') || 'Ninguno'}</small></div>
    </section>
    {!isClosed && <form className="order-discount-form" onSubmit={(event) => void applyDiscount(event)}><h4>Descuento</h4><label>Tipo<select value={discount.tipo} onChange={(event) => setDiscount({ ...discount, tipo: event.target.value as 'porcentaje' | 'monto' })}><option value="monto">Monto</option><option value="porcentaje">Porcentaje</option></select></label><label>{discount.tipo === 'porcentaje' ? 'Porcentaje' : 'Monto'}<input type="number" min="0" max={discount.tipo === 'porcentaje' ? 100 : undefined} step="0.01" value={discount.valor} onChange={(event) => setDiscount({ ...discount, valor: event.target.value })} /></label><label className="order-discount-reason">Motivo<input required maxLength={400} value={discount.motivo} onChange={(event) => setDiscount({ ...discount, motivo: event.target.value })} /></label><button className="review-secondary">Guardar descuento</button></form>}
  </section>;
}
