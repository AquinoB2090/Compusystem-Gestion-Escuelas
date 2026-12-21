'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createClient } from '@/lib/supabase/client';

type Order = { id: number; numero: string; nombre_cliente: string; lugar: string; estado: string; fecha_inicio: string; fecha_fin: string | null; descripcion_solicitud: string; trabajo_realizado: string | null; notas: string; cotizacion_id?: number | null; orden_anterior_id?: number | null; orden_siguiente_id?: number | null; descuento_tipo: 'porcentaje' | 'monto' | null; descuento_valor: number; motivo_descuento: string; cobrado?: number | null; invertido?: number | null; factura?: boolean; descuento_factura?: number | null; ganancia?: number | null };
type Quote = { id: number; numero: string; cliente: string; total: number; moneda: 'GTQ' | 'USD'; articulos: Array<{ descripcion: string; quantity: number; precio_final?: number; unit_price: number }> };
type Item = { id: number; cotizacion_id: number | null; descripcion: string; cantidad: number; unidad: string; costo_unitario: number; moneda: 'GTQ' | 'USD'; asumido_por: 'cliente' | 'empresa' };
type OrderEquipment = { id: number; equipo_id: number; tipo_servicio: string; estado: 'realizado' | 'omitido' | null; motivo_omision: string; observaciones: string; repuestos: string; instalaciones_equipos?: { codigo: string; alias: string; marca: string; modelo: string } | null };
type EquipmentOption = { id: number; codigo: string; alias: string; marca: string; modelo: string };
type ChainEntry = { id: number; numero: string; estado: string; nombre_cliente: string; descripcion_solicitud: string; fecha_inicio: string; orden_anterior_id: number | null; orden_siguiente_id: number | null };
const money = (amount: number, currency: 'GTQ' | 'USD') => new Intl.NumberFormat('es-GT', { style: 'currency', currency }).format(amount);
const currentDateInput = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}-${parts.find((part) => part.type === 'day')?.value}`;
};

export default function OrderDetails({ order }: { order: Order }) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<Item[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [linked, setLinked] = useState<number[]>([]);
  const [orderEquipment, setOrderEquipment] = useState<OrderEquipment[]>([]);
  const [previousOmitted, setPreviousOmitted] = useState<Array<{ id: number; instalaciones_equipos: { codigo: string; alias: string } | null; motivo_omision: string }>>([]);
  const [equipmentOptions, setEquipmentOptions] = useState<EquipmentOption[]>([]);
  const [equipmentToAdd, setEquipmentToAdd] = useState('');
  const [registerEquipment, setRegisterEquipment] = useState(false);
  const [newEquipment, setNewEquipment] = useState({ alias: '', marca: '', modelo: '', numero_serie: '', capacidad_btu: '', ubicacion: '', fecha_instalacion: currentDateInput() });
  const [chain, setChain] = useState<ChainEntry[]>([]);
  const [quoteToAdd, setQuoteToAdd] = useState('');
  const [form, setForm] = useState({ descripcion: '', cantidad: '1', unidad: 'unidad', costo_unitario: '', moneda: 'GTQ' as 'GTQ' | 'USD', asumido_por: 'cliente' as 'cliente' | 'empresa' });
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [hideCompanyCost, setHideCompanyCost] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const isClosed = order.estado === 'finalizada';
  const companyItems = items.filter((item) => item.asumido_por === 'empresa');
  const currencies = [...new Set(items.map((item) => item.moneda))] as Array<'GTQ' | 'USD'>;
  const sumBy = (source: Item[], currency: 'GTQ' | 'USD') => source.filter((item) => item.moneda === currency).reduce((sum, item) => sum + Number(item.cantidad) * Number(item.costo_unitario), 0);
  const totals = currencies.map((currency) => {
    const subtotal = sumBy(items, currency);
    const discountAmount = sumBy(companyItems, currency);
    return { currency, subtotal, discountAmount, total: Math.max(0, subtotal - discountAmount) };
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
      supabase.from('instalaciones_orden_equipos').select('id,equipo_id,tipo_servicio,estado,motivo_omision,observaciones,repuestos,instalaciones_equipos(codigo,alias,marca,modelo)').eq('orden_id', order.id),
      supabase.from('instalaciones_equipos').select('id,codigo,alias,marca,modelo').eq('cliente', order.nombre_cliente).eq('activo', true),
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
    const payload = { orden_id: order.id, ...form, descripcion: form.descripcion.trim() || 'Artículo', unidad: form.unidad.trim() || 'unidad', cantidad: Number(form.cantidad) || 1, costo_unitario: Number(form.costo_unitario) || 0 };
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
    const reason = String(form.get('motivo_omision') || '').trim();
    const state = String(form.get('estado') || '') as 'realizado' | 'omitido' | '';
    if (state === 'omitido' && !reason) { setError('El motivo es obligatorio al omitir un equipo.'); return; }
    const { error: updateError } = await supabase.from('instalaciones_orden_equipos').update({ tipo_servicio: form.get('tipo_servicio'), estado: state || null, motivo_omision: reason, observaciones: String(form.get('observaciones') || '').trim(), repuestos: String(form.get('repuestos') || '').trim() }).eq('id', service.id);
    if (updateError) { setError(updateError.message.includes('motivo') ? 'Si marcas un equipo como omitido, debes indicar el motivo.' : 'No se pudo actualizar el servicio del equipo.'); return; }
    await load(); setNotice('Servicio del equipo actualizado.');
  }

  async function addEquipment() {
    const equipoId = Number(equipmentToAdd); if (!equipoId) return;
    const { error: insertError } = await supabase.from('instalaciones_orden_equipos').insert({ orden_id: order.id, equipo_id: equipoId, estado: 'realizado' });
    if (insertError) { setError(insertError.code === '23505' ? 'Ese equipo ya está agregado a esta orden.' : 'No se pudo agregar el equipo.'); return; }
    setEquipmentToAdd(''); await load();
  }

  async function registerEquipmentForOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    const { data, error: insertError } = await supabase.from('instalaciones_equipos').insert({ cliente: order.nombre_cliente, ...newEquipment, capacidad_btu: newEquipment.capacidad_btu ? Number(newEquipment.capacidad_btu) : null, fecha_instalacion: newEquipment.fecha_instalacion || currentDateInput() }).select('id').single();
    if (insertError || !data) { setError(insertError?.message || 'No se pudo registrar el equipo.'); setBusy(false); return; }
    const { error: attachError } = await supabase.from('instalaciones_orden_equipos').insert({ orden_id: order.id, equipo_id: data.id, estado: 'realizado' });
    if (attachError) { setError(`Equipo creado, pero no quedó en la orden: ${attachError.message}`); setBusy(false); await load(); return; }
    setNewEquipment({ alias: '', marca: '', modelo: '', numero_serie: '', capacidad_btu: '', ubicacion: '', fecha_instalacion: currentDateInput() }); setRegisterEquipment(false); setNotice('Equipo registrado y agregado a la orden.'); await load(); setBusy(false);
  }

  async function removeEquipment(service: OrderEquipment) {
    const { error: deleteError } = await supabase.from('instalaciones_orden_equipos').delete().eq('id', service.id);
    if (deleteError) setError('No se pudo quitar el equipo de la orden.'); else await load();
  }


  function downloadPdf() {
    const pdf = new jsPDF({ format: 'letter', unit: 'mm' });
    const pageW = pdf.internal.pageSize.getWidth();
    const margin = 14;
    const contentW = pageW - margin * 2;
    const linkedQuotes = linked.map((id) => quotes.find((q) => q.id === id)).filter((q): q is Quote => Boolean(q));
    const visibleItems = items;
    const companyDiscountItems = items.filter((item) => item.asumido_por === 'empresa');

    const ensureSpace = (needed: number, currentY: number) => {
      if (currentY + needed > 265) { pdf.addPage(); return 20; }
      return currentY;
    };

    // Header
    pdf.setFillColor(35, 44, 69);
    pdf.rect(0, 0, pageW, 28, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); pdf.text('COMPUSYSTEM', margin, 12);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.text('Instalaciones y servicios técnicos', margin, 18);
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.text('ORDEN DE TRABAJO', pageW - margin, 12, { align: 'right' });
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.text(order.numero, pageW - margin, 18, { align: 'right' });
    pdf.text(new Date(order.fecha_inicio).toLocaleDateString('es-GT', { year: 'numeric', month: 'long', day: 'numeric' }), pageW - margin, 23, { align: 'right' });

    // Client / order info
    pdf.setTextColor(35, 44, 69);
    let y = 38;
    pdf.setDrawColor(220, 224, 230);
    pdf.setFillColor(248, 249, 251);
    pdf.roundedRect(margin, y - 5, contentW, 24, 2, 2, 'FD');
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8); pdf.setTextColor(100, 110, 125);
    pdf.text('CLIENTE', margin + 4, y);
    pdf.text('UBICACIÚN', margin + 90, y);
    pdf.text('ESTADO', pageW - margin - 30, y);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.setTextColor(35, 44, 69);
    pdf.text(pdf.splitTextToSize(order.nombre_cliente || '—', 80), margin + 4, y + 6);
    pdf.text(pdf.splitTextToSize(order.lugar || '—', 65), margin + 90, y + 6);
    pdf.text((order.estado || '—').replace('_', ' '), pageW - margin - 30, y + 6);
    y += 28;

    // Description
    const sectionTitle = (title: string, atY: number) => {
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.setTextColor(35, 44, 69);
      pdf.text(title, margin, atY);
      pdf.setDrawColor(35, 44, 69); pdf.setLineWidth(0.3);
      pdf.line(margin, atY + 1.5, margin + contentW, atY + 1.5);
      return atY + 7;
    };

    y += 4;

    // Equipment/services
    if (orderEquipment.length) {
      y = ensureSpace(20, y);
      y = sectionTitle('Equipos y servicios', y);
      autoTable(pdf, {
        startY: y,
        head: [['Equipo', 'Servicio', 'Estado', 'Observaciones']],
        body: orderEquipment.map((row) => [
          `${row.instalaciones_equipos?.codigo || ''} ${row.instalaciones_equipos?.alias || row.instalaciones_equipos?.marca || 'Equipo'}`.trim(),
          row.tipo_servicio || '—',
          row.estado === 'omitido' ? `Omitido: ${row.motivo_omision || '—'}` : row.estado === 'realizado' ? 'Realizado' : 'Pendiente',
          [row.observaciones, row.repuestos ? `Repuestos: ${row.repuestos}` : ''].filter(Boolean).join(' · ') || '—',
        ]),
        styles: { fontSize: 8, cellPadding: 2, textColor: [50, 55, 65] },
        headStyles: { fillColor: [35, 44, 69], textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 249, 251] },
        margin: { left: margin, right: margin },
      });
      y = ((pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 8;
    }

    // Show itemized quote lines when a quote exists; otherwise show completed work and its cost.
    y = ensureSpace(20, y);
    y = sectionTitle('Detalle del trabajo y costos', y);
    const linkedQuoteIds = new Set(linkedQuotes.map((quote) => quote.id));
    const quoteItems = visibleItems.filter((item) => item.cotizacion_id != null && linkedQuoteIds.has(item.cotizacion_id));
    const standaloneItems = visibleItems.filter((item) => item.cotizacion_id == null || !linkedQuoteIds.has(item.cotizacion_id));
    const itemRows = (sourceItems: Item[]) => sourceItems.map((item) => [
      item.descripcion + (item.asumido_por === 'empresa' ? ' (descuento empresa)' : ''),
      String(item.cantidad),
      item.unidad,
      money(Number(item.costo_unitario), item.moneda),
      money(Number(item.cantidad) * Number(item.costo_unitario), item.moneda),
    ]);
    const quoteItemRows = itemRows(quoteItems);
    const standaloneItemRows = itemRows(standaloneItems);
    const quoteRows = linkedQuotes.flatMap((quote) => (quote.articulos || []).map((article) => {
      const quantity = Number(article.quantity) || 0;
      const unitPrice = Number(article.precio_final ?? article.unit_price) || 0;
      return [article.descripcion, String(quantity), 'unidad', money(unitPrice, quote.moneda), money(quantity * unitPrice, quote.moneda)];
    }));
    const standaloneCurrencies = [...new Set(standaloneItems.map((item) => item.moneda))];
    const standaloneTotals = standaloneCurrencies.map((currency) => {
      const currencyItems = standaloneItems.filter((item) => item.moneda === currency);
      const subtotal = currencyItems.reduce((sum, item) => sum + Number(item.cantidad) * Number(item.costo_unitario), 0);
      const discountAmount = currencyItems.filter((item) => item.asumido_por === 'empresa').reduce((sum, item) => sum + Number(item.cantidad) * Number(item.costo_unitario), 0);
      return { currency, subtotal, discountAmount, total: Math.max(0, subtotal - discountAmount) };
    });
    const totalCurrencies = [...new Set([
      ...standaloneTotals.map((row) => row.currency),
      ...linkedQuotes.map((quote) => quote.moneda),
      ...(order.cobrado != null ? ['GTQ' as const] : []),
    ])];
    if (!totalCurrencies.length) totalCurrencies.push('GTQ');
    const finalTotals = totalCurrencies.map((currency) => {
      const itemTotal = standaloneTotals.find((row) => row.currency === currency)?.total || 0;
      const quoteTotal = linkedQuotes.filter((quote) => quote.moneda === currency).reduce((sum, quote) => sum + Number(quote.total || 0), 0);
      const charged = currency === 'GTQ' ? Number(order.cobrado || 0) : 0;
      return { currency, itemTotal, quoteTotal, charged, total: itemTotal + quoteTotal + charged };
    });
    const workCurrency = finalTotals.some((row) => row.currency === 'GTQ') ? 'GTQ' : finalTotals[0].currency;
    const workCost = finalTotals.find((row) => row.currency === workCurrency)?.total || 0;
    const workRow = [order.trabajo_realizado?.trim() || 'Sin trabajo realizado registrado.', '', '', '', money(workCost, workCurrency)];
    const tableRows = [
      ...(linkedQuotes.length ? (quoteItemRows.length ? quoteItemRows : quoteRows) : [workRow]),
      ...standaloneItemRows,
    ];
    autoTable(pdf, {
      startY: y,
      head: [['Trabajo / artículo', 'Cant.', 'Unidad', 'Costo unitario', 'Costo total']],
      body: tableRows,
      styles: { fontSize: 8, cellPadding: 2, textColor: [50, 55, 65] },
      headStyles: { fillColor: [35, 44, 69], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 249, 251] },
      margin: { left: margin, right: margin },
      columnStyles: { 1: { halign: 'right', cellWidth: 16 }, 2: { cellWidth: 20 }, 3: { halign: 'right', cellWidth: 33 }, 4: { halign: 'right', cellWidth: 33 } },
    });
    y = ((pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 6;

    // Final price includes items, collected amount, and linked quotes.
    y = ensureSpace(30, y);
    const totalsX = pageW - margin - 70;
    for (const row of finalTotals) {
      const itemSubtotal = standaloneTotals.find((item) => item.currency === row.currency)?.subtotal || 0;
      const itemDiscount = standaloneTotals.find((item) => item.currency === row.currency)?.discountAmount || 0;
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(50, 55, 65);
      pdf.text('Artículos', totalsX, y); pdf.text(money(itemSubtotal, row.currency), pageW - margin, y, { align: 'right' }); y += 6;
      if (itemDiscount > 0) {
        pdf.text('Descuento empresa', totalsX, y); pdf.text('- ' + money(itemDiscount, row.currency), pageW - margin, y, { align: 'right' }); y += 6;
      }
      if (row.quoteTotal > 0) {
        pdf.text('Cotizaciones', totalsX, y); pdf.text(money(row.quoteTotal, row.currency), pageW - margin, y, { align: 'right' }); y += 6;
      }
      if (row.currency === 'GTQ' && order.cobrado != null) {
        pdf.text('Cobrado', totalsX, y); pdf.text(money(row.charged, row.currency), pageW - margin, y, { align: 'right' }); y += 6;
      }
      pdf.setDrawColor(200, 205, 212); pdf.line(totalsX, y - 2, pageW - margin, y - 2);
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11); pdf.setTextColor(35, 44, 69);
      pdf.text('Precio final (' + row.currency + ')', totalsX, y + 3); pdf.text(money(row.total, row.currency), pageW - margin, y + 3, { align: 'right' });
      y += 12;
    }

    if (companyDiscountItems.length && !hideCompanyCost) {
      y = ensureSpace(10, y);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(100, 110, 125);
      const discountNote = pdf.splitTextToSize(`Descuento aplicado por artículos asumidos por la empresa: ${companyDiscountItems.map((item) => `${item.descripcion} (${money(Number(item.cantidad) * Number(item.costo_unitario), item.moneda)})`).join(' · ')}`, contentW);
      pdf.text(discountNote, margin, y);
      y += discountNote.length * 4 + 2;
    } else if (companyDiscountItems.length && hideCompanyCost) {
      y = ensureSpace(8, y);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(100, 110, 125);
      pdf.text('Se aplicó un descuento a esta orden.', margin, y);
      y += 6;
    }

    if (order.notas?.trim()) {
      y = ensureSpace(14, y);
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(35, 44, 69);
      pdf.text('Notas', margin, y); y += 5;
      pdf.setFont('helvetica', 'normal'); pdf.setTextColor(50, 55, 65);
      const notes = pdf.splitTextToSize(order.notas, contentW);
      pdf.text(notes, margin, y);
      y += notes.length * 4.5 + 4;
    }

    // Footer
    const pageCount = pdf.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      pdf.setPage(i);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7); pdf.setTextColor(150, 155, 165);
      pdf.text(`Compusystem · ${order.numero} · Página ${i} de ${pageCount}`, pageW / 2, 273, { align: 'center' });
    }

    pdf.save(`${order.numero}.pdf`);
  }

  return <section className="order-detail-panel"><div className="order-detail-heading"><div><span className="installation-eyebrow">DETALLE · {order.numero}</span><h3>{order.nombre_cliente || 'Cliente sin nombre'}</h3></div><button type="button" className="review-secondary" onClick={downloadPdf}>Descargar PDF</button></div>
    {error && <div className="outing-form-message outing-form-error" role="alert">{error}</div>}{notice && <div className="outing-form-message outing-form-success" role="status">{notice}</div>}
    {chainEntries.length > 1 && <section className="order-detail-section"><h4>Cadena de órdenes</h4><div className="order-chain">{chainEntries.map((entry) => <a className={entry.id === order.id ? 'current' : ''} key={entry.id} href={`/instalaciones/salidas?orden=${entry.id}`}><b>{entry.numero}</b><small>{new Date(entry.fecha_inicio).toLocaleDateString('es-GT')} · {entry.estado}</small><span>{entry.descripcion_solicitud || 'Sin resumen'}</span></a>)}</div></section>}
    {previousOmitted.length > 0 && <section className="previous-omitted"><b>Equipos omitidos en {chain.find((entry) => entry.id === order.orden_anterior_id)?.numero}</b>{previousOmitted.map((entry) => <span key={entry.id}>{entry.instalaciones_equipos?.codigo} · {entry.instalaciones_equipos?.alias || 'Equipo'}: {entry.motivo_omision}</span>)}</section>}
    {isClosed && !order.orden_siguiente_id && <button className="review-secondary order-create-next" type="button" disabled={busy} onClick={() => void createSuccessor()}>{busy ? 'Creando orden…' : 'Crear siguiente orden'}</button>}
    <section className="order-detail-section"><h4>Equipos y servicios</h4>{!isClosed && <div className="order-quote-add">{equipmentOptions.some((option) => !orderEquipment.some((service) => service.equipo_id === option.id)) && <><select value={equipmentToAdd} onChange={(event) => setEquipmentToAdd(event.target.value)}><option value="">Agregar equipo existente</option>{equipmentOptions.filter((option) => !orderEquipment.some((service) => service.equipo_id === option.id)).map((option) => <option key={option.id} value={option.id}>{option.codigo} · {option.alias || `${option.marca} ${option.modelo}`}</option>)}</select><button className="review-secondary" type="button" disabled={!equipmentToAdd} onClick={() => void addEquipment()}>Agregar</button></>}<button className="review-secondary" type="button" onClick={() => setRegisterEquipment((current) => !current)}>{registerEquipment ? 'Cerrar registro' : 'Registrar equipo nuevo'}</button></div>}{!isClosed && registerEquipment && <form className="order-register-equipment-form" onSubmit={(event) => void registerEquipmentForOrder(event)}><label>Nombre<input maxLength={120} value={newEquipment.alias} onChange={(event) => setNewEquipment({ ...newEquipment, alias: event.target.value })} /></label><label>Número de serie<input maxLength={120} value={newEquipment.numero_serie} onChange={(event) => setNewEquipment({ ...newEquipment, numero_serie: event.target.value })} /></label><label>Ubicación<input maxLength={180} value={newEquipment.ubicacion} onChange={(event) => setNewEquipment({ ...newEquipment, ubicacion: event.target.value })} /></label><button className="review-secondary" disabled={busy}>Crear y agregar a la orden</button></form>}{!orderEquipment.length ? <small>{order.descripcion_solicitud ? 'No hay equipos seleccionados para esta orden.' : 'Sin detalle de equipo.'}</small> : orderEquipment.map((service) => <form className="order-service-form" key={service.id} onSubmit={(event) => void saveEquipmentService(event, service)}><div><b>{service.instalaciones_equipos?.codigo} · {service.instalaciones_equipos?.alias || service.instalaciones_equipos?.marca || 'Equipo'}</b>{!isClosed && <button type="button" onClick={() => void removeEquipment(service)}>Quitar de la orden</button>}</div><label>Tipo de servicio<select name="tipo_servicio" defaultValue={service.tipo_servicio} disabled={isClosed}><option value="mantenimiento">Mantenimiento</option><option value="reparacion">Reparación</option><option value="instalacion">Instalación</option><option value="diagnostico">Diagnóstico</option></select></label><label>Estado<select name="estado" defaultValue={service.estado || ''} disabled={isClosed}><option value="">Pendiente de definir</option><option value="realizado">Realizado</option><option value="omitido">Omitido</option></select></label><label>Motivo si se omite<input name="motivo_omision" defaultValue={service.motivo_omision} disabled={isClosed} /></label><label className="order-service-wide">Observaciones<textarea name="observaciones" defaultValue={service.observaciones} disabled={isClosed} rows={2} /></label><label className="order-service-wide">Repuestos<textarea name="repuestos" defaultValue={service.repuestos} disabled={isClosed} rows={2} /></label>{!isClosed && <button className="review-secondary">Guardar servicio</button>}</form>)}</section>
    <section className="order-detail-section"><h4>Cotizaciones vinculadas</h4>{!isClosed && <div className="order-quote-add"><select value={quoteToAdd} onChange={(event) => setQuoteToAdd(event.target.value)}><option value="">Selecciona cotización</option>{quotes.filter((quote) => !linked.includes(quote.id)).map((quote) => <option key={quote.id} value={quote.id}>{quote.numero} · {quote.cliente || 'Sin cliente'} · {money(Number(quote.total), quote.moneda)}</option>)}</select><button type="button" className="review-secondary" disabled={!quoteToAdd || busy} onClick={() => void addQuote()}>Agregar cotización</button></div>}{linked.map((id) => { const quote = quotes.find((row) => row.id === id); return <div className="order-linked-quote" key={id}><b>{quote?.numero || `Cotización ${id}`}</b>{!isClosed && <button type="button" onClick={() => void unlinkQuote(id)}>Desvincular y quitar artículos</button>}</div>; })}</section>
    <section className="order-detail-section"><h4>Artículos de la orden</h4>{!items.length ? <small>No hay artículos registrados.</small> : <div className="order-items-table">{items.map((item) => <div key={item.id}><span><b>{item.descripcion}</b><small>{item.cotizacion_id ? `Cotización ${quotes.find((quote) => quote.id === item.cotizacion_id)?.numero || ''}` : 'Manual'} · {item.cantidad} {item.unidad} · {item.asumido_por === 'cliente' ? 'Cobrar al cliente' : 'Costo de empresa'}</small></span><b>{money(Number(item.cantidad) * Number(item.costo_unitario), item.moneda)}</b>{!isClosed && <><button type="button" onClick={() => editItem(item)}>Editar</button><button type="button" onClick={() => void removeItem(item)}>Quitar</button></>}</div>)}</div>}
      {!isClosed && <form className="order-manual-form" onSubmit={(event) => void addItem(event)}><label>Descripción<input maxLength={240} value={form.descripcion} onChange={(event) => setForm({ ...form, descripcion: event.target.value })} /></label><label>Cantidad<input type="number" min="0.01" step="0.01" value={form.cantidad} onChange={(event) => setForm({ ...form, cantidad: event.target.value })} /></label><label>Unidad<input maxLength={30} value={form.unidad} onChange={(event) => setForm({ ...form, unidad: event.target.value })} /></label><label>Costo unitario<input type="number" min="0" step="0.01" value={form.costo_unitario} onChange={(event) => setForm({ ...form, costo_unitario: event.target.value })} /></label><label>Moneda<select value={form.moneda} onChange={(event) => setForm({ ...form, moneda: event.target.value as 'GTQ' | 'USD' })}><option value="GTQ">GTQ</option><option value="USD">USD</option></select></label><label>Asumido por<select value={form.asumido_por} onChange={(event) => setForm({ ...form, asumido_por: event.target.value as 'cliente' | 'empresa' })}><option value="cliente">Cobrar al cliente</option><option value="empresa">Costo de la empresa</option></select></label><button className="review-secondary">{editingItemId ? 'Guardar artículo' : 'Agregar artículo'}</button>{editingItemId && <button type="button" className="outing-cancel-button" onClick={() => { setEditingItemId(null); setForm({ descripcion: '', cantidad: '1', unidad: 'unidad', costo_unitario: '', moneda: 'GTQ', asumido_por: 'cliente' }); }}>Cancelar edición</button>}</form>}
      <label className="order-pdf-toggle"><input type="checkbox" checked={hideCompanyCost} onChange={(event) => setHideCompanyCost(event.target.checked)} /> Ocultar costos de empresa en el PDF del cliente</label>
      <div className="order-total-list">{totals.map((row) => <div key={row.currency}><span>Subtotal {money(row.subtotal, row.currency)} · Descuento (empresa) {money(row.discountAmount, row.currency)}</span><b>Total {money(row.total, row.currency)}</b></div>)}<small>Costos absorbidos por la empresa (aplicados como descuento): {companyItems.map((item) => `${item.descripcion} (${money(Number(item.cantidad) * Number(item.costo_unitario), item.moneda)})`).join(' · ') || 'Ninguno'}</small>{(order.estado === 'finalizada' || order.cobrado != null) && <div className="order-payment-summary" style={{marginTop:8,display:'flex',gap:16,flexWrap:'wrap'}}><span><b>Cobrado:</b> {money(Number(order.cobrado || 0), 'GTQ')}</span>{order.factura ? <span><b>Descuento factura (5%):</b> {money(Number(order.descuento_factura || 0), 'GTQ')}</span> : null}{order.invertido != null ? <span><b>Inversión:</b> {money(Number(order.invertido || 0), 'GTQ')}</span> : null}{order.ganancia != null ? <span><b>Ganancia:</b> {money(Number(order.ganancia || 0), 'GTQ')}</span> : null}</div>}</div>
    </section>
  </section>;
}
