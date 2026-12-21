'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlignmentType, BorderStyle, Document, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createClient } from '@/lib/supabase/client';
import { clearQuoteDraft, mergeQuoteItem, readQuoteDraft, saveQuoteDraft, subscribeQuoteDraft, type QuoteItem } from '@/lib/quoteDraft';

type ChatMessage = { role: 'user' | 'assistant'; content: string };
type QuoteSuggestion = { precio_id: number; producto_id: number; categoria: string; descripcion: string; proveedor: string | null; precio: number; costo_compra?: number | null; moneda: 'GTQ' | 'USD'; condiciones: string | null };
type QuoteResult = { message: string; questions: string[]; ready: boolean; items: QuoteItem[]; suggestions: QuoteSuggestion[] };
type SavedQuote = { id: number; numero: string; cliente: string; nit: string; articulos: QuoteItem[]; estado: 'guardada' | 'finalizada'; creado_en: string; descuento_tipo?: 'porcentaje' | 'monto' | null; descuento_valor?: number; impuesto_porcentaje?: number };

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date());
const money = (amount: number, currency: 'GTQ' | 'USD') => new Intl.NumberFormat('es-GT', { style: 'currency', currency }).format(amount);

export default function QuoteAssistant({ salesperson, role }: { salesperson: string; role: 'admin' | 'ventas' }) {
  const supabase = useMemo(() => createClient(), []);
  const [messages, setMessages] = useState<ChatMessage[]>([{ role: 'assistant', content: 'Cuéntame qué productos necesitas y en qué cantidades. Si faltan detalles para elegirlos del catálogo, te haré preguntas.' }]);
  const [items, setItems] = useState<QuoteItem[]>([]);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [notice, setNotice] = useState('');
  const [suggestions, setSuggestions] = useState<QuoteSuggestion[]>([]);
  const [questions, setQuestions] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [customer, setCustomer] = useState('');
  const [nit, setNit] = useState('');
  const [quoteDiscountType, setQuoteDiscountType] = useState<'porcentaje' | 'monto'>('monto');
  const [quoteDiscountValue, setQuoteDiscountValue] = useState('');
  const [taxRate, setTaxRate] = useState('0');
  const [margins, setMargins] = useState<Record<string, string>>({});
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [editingQuoteId, setEditingQuoteId] = useState<number | null>(null);
  const [editingQuoteNumber, setEditingQuoteNumber] = useState('');
  const [error, setError] = useState('');
  const [quoteDate] = useState(today);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setItems(readQuoteDraft());
    setDraftLoaded(true);
    return subscribeQuoteDraft((next) => {
      setItems((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    });
  }, []);
  useEffect(() => {
    const quoteId = Number(new URLSearchParams(window.location.search).get('editar'));
    if (!Number.isSafeInteger(quoteId) || quoteId < 1) return;
    let cancelled = false;
    void supabase.from('instalaciones_cotizaciones').select('id,numero,cliente,nit,articulos,estado,descuento_tipo,descuento_valor,impuesto_porcentaje').eq('id', quoteId).maybeSingle().then(({ data, error: loadError }) => {
      if (cancelled) return;
      if (loadError || !data) { setError('No se pudo abrir la cotización guardada.'); return; }
      const quote = data as SavedQuote;
      setItems(quote.articulos.map((item) => ({ ...item, line_total: item.quantity * item.unit_price })));
      setCustomer(quote.cliente); setNit(quote.nit); setEditingQuoteId(quote.id); setEditingQuoteNumber(quote.numero);
      setQuoteDiscountType(quote.descuento_tipo || 'monto'); setQuoteDiscountValue(String(quote.descuento_valor || '')); setTaxRate(String(quote.impuesto_porcentaje || 0));
      setMargins(Object.fromEntries(quote.articulos.map((item) => [`${item.precio_id}|${item.option_group ?? ''}`, String((item as QuoteItem & { margen?: number }).margen ?? 30)])));
      setNotice(`Editando ${quote.numero}.`);
    });
    return () => { cancelled = true; };
  }, [supabase]);
  useEffect(() => {
    if (draftLoaded) saveQuoteDraft(items);
  }, [items, draftLoaded]);

  useEffect(() => {
    if (!draftLoaded || role !== 'admin') return;
    const missing = items.filter((item) => item.purchase_price === undefined && item.producto_id > 0);
    const productIds = [...new Set(missing.map((item) => item.producto_id))];
    if (!productIds.length) return;
    let cancelled = false;
    void supabase.from('historial_precios').select('producto_id,moneda,costo_compra,vigente_desde')
      .in('producto_id', productIds).order('vigente_desde', { ascending: false }).then(({ data }) => {
        if (cancelled || !data?.length) return;
        const costs = new Map<string, number>();
        for (const row of data) {
          if (row.costo_compra === null) continue;
          const key = `${row.producto_id}|${row.moneda}`;
          if (!costs.has(key)) costs.set(key, Number(row.costo_compra));
        }
        if (!costs.size) return;
        setItems((current) => current.map((item) => {
          const cost = costs.get(`${item.producto_id}|${item.moneda}`);
          return item.purchase_price === undefined && cost !== undefined ? { ...item, purchase_price: cost } : item;
        }));
      });
    return () => { cancelled = true; };
  }, [draftLoaded, items, role, supabase]);

  const groups = [...new Set(items.map((item) => item.option_group || 'Cotización'))].map((label) => ({
    label,
    items: items.filter((item) => (item.option_group || 'Cotización') === label),
  }));
  const hasAlternatives = groups.length > 1 && groups.some((group) => group.label !== 'Cotización');
  const marginKey = (item: QuoteItem) => `${item.precio_id}|${item.option_group ?? ''}`;
  const marginFor = (item: QuoteItem) => {
    const inferred = item.purchase_price != null && item.purchase_price > 0
      ? Math.max(0, (item.unit_price / item.purchase_price - 1) * 100)
      : 30;
    return Math.min(9999, Math.max(0, Number(margins[marginKey(item)] ?? inferred) || 0));
  };
  const priceWithMargin = (item: QuoteItem) => {
    const cost = item.purchase_price != null ? item.purchase_price : item.unit_price / 1.3;
    return Math.round(cost * (1 + marginFor(item) / 100) * 100) / 100;
  };
  const totalFor = (groupItems: QuoteItem[]) => groupItems.reduce((sum, item) => sum + item.quantity * priceWithMargin(item), 0);
  const discountFor = (subtotal: number) => Math.min(subtotal, quoteDiscountType === 'porcentaje' ? subtotal * Math.min(100, Math.max(0, Number(quoteDiscountValue) || 0)) / 100 : Math.max(0, Number(quoteDiscountValue) || 0));
  const taxFor = (subtotal: number) => Math.max(0, subtotal - discountFor(subtotal)) * Math.min(100, Math.max(0, Number(taxRate) || 0)) / 100;
  const finalFor = (groupItems: QuoteItem[]) => { const subtotal = totalFor(groupItems); return subtotal - discountFor(subtotal) + taxFor(subtotal); };
  const changeMargin = (item: QuoteItem, value: string) => setMargins((current) => ({ ...current, [marginKey(item)]: value }));
  const hasMixedCurrency = (list: QuoteItem[]) => [...new Set(list.map((item) => item.moneda))].length > 1;

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const content = input.trim();
    if (!content || busy) return;
    const updatedMessages: ChatMessage[] = [...messages, { role: 'user' as const, content }].slice(-12);
    setMessages(updatedMessages);
    setInput(''); setBusy(true); setError(''); setReady(false); setSuggestions([]); setQuestions([]);
    const draft = items.map(({ precio_id, quantity, option_group, addedManually }) => ({ precio_id, quantity, option: option_group, addedManually: Boolean(addedManually) }));
    const { data, error: invokeError } = await supabase.functions.invoke('cotizar', { body: { messages: updatedMessages, items: draft } });
    if (invokeError || data?.error) {
      let detail = typeof data?.error === 'string' ? data.error : '';
      if (invokeError instanceof FunctionsHttpError) {
        const responseBody = await invokeError.context.clone().json().catch(() => null);
        if (typeof responseBody?.error === 'string') detail = responseBody.error;
        else detail ||= `El servicio respondió con un error HTTP ${invokeError.context.status}.`;
      } else if (invokeError) {
        detail ||= `No se pudo conectar con el servicio (${invokeError.message}).`;
      }
      setError(detail || 'No se pudo completar la solicitud. Inténtalo de nuevo.');
    } else {
      const result = data as QuoteResult;
      setMessages([...updatedMessages, { role: 'assistant' as const, content: result.message }].slice(-12));
      if (result.items?.length) {
        const returned = result.items as QuoteItem[];
        const keys = new Set(returned.map((item) => `${item.precio_id}|${item.option_group ?? ''}`));
        // Los productos agregados desde las tarjetas no deben perderse al
        // volver a consultar al asistente.
        setItems([...returned, ...items.filter((item) => item.addedManually && !keys.has(`${item.precio_id}|${item.option_group ?? ''}`))]);
      }
      setQuestions(Array.isArray(result.questions) ? result.questions : []);
      setSuggestions(result.suggestions || []);
      setReady(Boolean(result.ready));
    }
    setBusy(false);
    requestAnimationFrame(() => threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' }));
  }

  function changeQuantity(priceId: number, optionGroup: string | null, raw: string) {
    const quantity = Math.max(1, Math.min(10000, Math.floor(Number(raw) || 1)));
    setItems((current) => current.map((item) => item.precio_id === priceId && item.option_group === optionGroup ? { ...item, quantity, line_total: quantity * item.unit_price } : item));
  }

  function removeItem(priceId: number, optionGroup: string | null) {
    setItems((current) => current.filter((item) => !(item.precio_id === priceId && item.option_group === optionGroup)));
  }

  function editItem(item: QuoteItem, field: 'descripcion' | 'unit_price', value: string) {
    setItems((current) => current.map((row) => row.precio_id === item.precio_id && row.option_group === item.option_group
      ? { ...row, [field]: field === 'unit_price' ? Math.max(0, Number(value) || 0) : value, line_total: row.quantity * (field === 'unit_price' ? Math.max(0, Number(value) || 0) : row.unit_price) }
      : row));
  }

  function addLabor() {
    if (items.some((item) => item.precio_id === -1)) return;
    setItems((current) => [...current, { precio_id: -1, producto_id: -1, categoria: 'Mano de obra', descripcion: 'Mano de obra', proveedor: null, quantity: 1, unit_price: 0, purchase_price: 0, moneda: current[0]?.moneda || 'GTQ', line_total: 0, condiciones: null, option_group: null, addedManually: true }]);
  }

  async function saveQuote(): Promise<string | null> {
    if (!items.length) return null;
    const currency = items[0].moneda;
    const number = editingQuoteId === null ? undefined : editingQuoteNumber;
    const subtotal = groups.reduce((sum, group) => sum + totalFor(group.items), 0);
    const discountAmount = groups.reduce((sum, group) => sum + discountFor(totalFor(group.items)), 0);
    const taxAmount = groups.reduce((sum, group) => sum + taxFor(totalFor(group.items)), 0);
    const finalTotal = groups.reduce((sum, group) => sum + finalFor(group.items), 0);
    const payload = { ...(number ? { numero: number } : {}), cliente: customer, nit, moneda: currency, articulos: items.map((item) => ({ ...item, precio_final: priceWithMargin(item), margen: marginFor(item) })), subtotal, descuento_tipo: quoteDiscountType, descuento_valor: Math.max(0, Number(quoteDiscountValue) || 0), descuento_monto: discountAmount, impuesto_porcentaje: Math.min(100, Math.max(0, Number(taxRate) || 0)), impuesto_monto: taxAmount, total: finalTotal, estado: 'guardada' };
    const query = editingQuoteId === null
      ? supabase.from('instalaciones_cotizaciones').insert(payload).select('id,numero,cliente,nit,articulos,estado,creado_en').single()
      : supabase.from('instalaciones_cotizaciones').update({ ...payload, actualizado_en: new Date().toISOString() }).eq('id', editingQuoteId).select('id,numero,cliente,nit,articulos,estado,creado_en').single();
    const { data, error: saveError } = await query;
    if (saveError) { setError('No se pudo guardar la cotización. Aplica primero las migraciones del módulo.'); return null; }
    if (data) { const saved = data as SavedQuote; setEditingQuoteId(saved.id); setEditingQuoteNumber(saved.numero); }
    const assignedNumber = (data as SavedQuote | null)?.numero ?? number ?? null;
    setNotice(`Cotización ${assignedNumber} guardada en el historial.`);
    return assignedNumber;
  }

  function addSuggestedProduct(product: QuoteSuggestion) {
    const { items: next, error: mergeError } = mergeQuoteItem(items, {
      precio_id: product.precio_id,
      producto_id: product.producto_id,
      categoria: product.categoria,
      descripcion: product.descripcion,
      proveedor: product.proveedor,
      quantity: 1,
      unit_price: Number(product.precio),
      purchase_price: product.costo_compra == null ? null : Number(product.costo_compra),
      moneda: product.moneda,
      condiciones: product.condiciones,
      option_group: null,
      addedManually: true,
    });
    if (mergeError) {
      setError(mergeError);
      return;
    }
    setItems(next);
    setReady(!hasMixedCurrency(next));
    setError('');
    setNotice('Producto agregado al borrador.');
  }

  function clearDraft() {
    clearQuoteDraft();
    setItems([]);
    setEditingQuoteId(null);
    setEditingQuoteNumber('');
    setQuoteDiscountType('monto'); setQuoteDiscountValue(''); setTaxRate('0');
    setReady(false);
    setSuggestions([]);
    setQuestions([]);
    setNotice('Borrador vaciado.');
    setError('');
  }

  async function downloadWord() {
    if (!items.length) return;
    if (hasMixedCurrency(items)) { setError('Una misma cotización no puede mezclar GTQ y USD.'); return; }
    setExporting(true); setError('');
    try {
      const quoteNumber = await saveQuote();
      if (!quoteNumber) return;
      const border = { style: BorderStyle.SINGLE, size: 1, color: 'D9E0E9' };
      const cell = (text: string, options: { bold?: boolean; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; fill?: string } = {}) => new TableCell({
        width: { size: 1, type: WidthType.AUTO },
        borders: { top: border, bottom: border, left: border, right: border },
        ...(options.fill ? { shading: { type: ShadingType.CLEAR, color: 'FFFFFF', fill: options.fill } } : {}),
        margins: { top: 110, bottom: 110, left: 120, right: 120 },
        children: [new Paragraph({ alignment: options.align, children: [new TextRun({ text, bold: options.bold, size: 19, font: 'Aptos' })] })],
      });
      const makeTable = (groupItems: QuoteItem[]) => {
        const headerRow = new TableRow({ tableHeader: true, children: [
          cell('Descripción', { bold: true, fill: 'EEF1F8' }), cell('Cantidad', { bold: true, align: AlignmentType.CENTER, fill: 'EEF1F8' }), cell('Precio unitario', { bold: true, align: AlignmentType.RIGHT, fill: 'EEF1F8' }), cell('Total', { bold: true, align: AlignmentType.RIGHT, fill: 'EEF1F8' }),
        ] });
        const dataRows = groupItems.map((item) => new TableRow({ children: [
          cell(item.descripcion), cell(String(item.quantity), { align: AlignmentType.CENTER }), cell(money(priceWithMargin(item), item.moneda), { align: AlignmentType.RIGHT }), cell(money(item.quantity * priceWithMargin(item), item.moneda), { align: AlignmentType.RIGHT }),
        ] }));
        return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: [4800, 1000, 2200, 2080], rows: [headerRow, ...dataRows] });
      };
      const optionSections = groups.flatMap((group) => {
        const groupTotal = totalFor(group.items);
        const groupCurrency = group.items[0].moneda;
        return [
          ...(hasAlternatives ? [new Paragraph({ heading: 'Heading2', spacing: { before: 220, after: 100 }, children: [new TextRun({ text: group.label, bold: true, color: '5261C7', size: 25 })] })] : []),
          makeTable(group.items),
          new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 90, after: 45 }, children: [new TextRun({ text: `Subtotal: ${money(groupTotal, groupCurrency)}`, size: 19, color: '68718A' })] }),
          new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 45 }, children: [new TextRun({ text: `Descuento: − ${money(discountFor(groupTotal), groupCurrency)}`, size: 19, color: '68718A' })] }),
          new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 45 }, children: [new TextRun({ text: `Impuesto (${Math.max(0, Number(taxRate) || 0)}%): ${money(taxFor(groupTotal), groupCurrency)}`, size: 19, color: '68718A' })] }),
          new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 20, after: 170 }, children: [new TextRun({ text: `${hasAlternatives ? `Total ${group.label}` : 'Total'}: ${money(finalFor(group.items), groupCurrency)}`, bold: true, size: 23, color: '202747' })] }),
        ];
      });
      const document = new Document({
        styles: { default: { document: { run: { font: 'Aptos', size: 21, color: '202747' }, paragraph: { spacing: { after: 100 } } } } },
        sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 } } }, children: [
          new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'COMPUSYSTEM', bold: true, color: '5261C7', size: 24, font: 'Aptos Display' })] }),
          new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'COTIZACIÓN', bold: true, size: 34, font: 'Aptos Display' })] }),
          new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `${quoteNumber}  ·  ${quoteDate}`, color: '68718A', size: 19 })] }),
          new Paragraph({ text: '' }),
          new Paragraph({ children: [new TextRun({ text: 'Cliente: ', bold: true }), new TextRun(customer || '________________________________')] }),
          ...(nit.trim() ? [new Paragraph({ children: [new TextRun({ text: 'NIT: ', bold: true }), new TextRun(nit.trim())] })] : []),
          new Paragraph({ children: [new TextRun({ text: 'Asesor: ', bold: true }), new TextRun(salesperson || '________________________________')] }),
          new Paragraph({ text: '' }),
          ...optionSections,
          new Paragraph({ text: '' }),
          new Paragraph({ children: [new TextRun({ text: 'Documento borrador sujeto a revisión.', italics: true, color: '7B849A', size: 18 })] }),
        ] }],
      });
      const blob = await Packer.toBlob(document);
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a'); link.href = url; link.download = `${quoteNumber}.docx`; link.click(); URL.revokeObjectURL(url);
      clearQuoteDraft();
      setItems([]);
      setEditingQuoteId(null);
      setEditingQuoteNumber('');
      setQuoteDiscountType('monto'); setQuoteDiscountValue(''); setTaxRate('0');
      setReady(false);
      setSuggestions([]);
      setQuestions([]);
      setNotice('Cotización descargada. El borrador se limpió para la próxima.');
    } catch {
      setError('No se pudo crear el archivo Word. Inténtalo de nuevo.');
    } finally { setExporting(false); }
  }

  async function downloadPdf() {
    if (!items.length) return;
    if (hasMixedCurrency(items)) { setError('Una misma cotización no puede mezclar GTQ y USD.'); return; }
    try {
      const quoteNumber = await saveQuote();
      if (!quoteNumber) return;
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
      pdf.setTextColor(82, 97, 199); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15); pdf.text('COMPUSYSTEM', 196, 18, { align: 'right' });
      pdf.setTextColor(32, 39, 71); pdf.setFontSize(19); pdf.text('COTIZACIÓN', 196, 28, { align: 'right' });
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(104, 113, 138); pdf.text(`${quoteNumber} · ${quoteDate}`, 196, 35, { align: 'right' });
      pdf.setTextColor(32, 39, 71); pdf.text(`Cliente: ${customer || '____________________________'}`, 14, 48);
      if (nit.trim()) pdf.text(`NIT: ${nit.trim()}`, 14, 55);
      pdf.text(`Asesor: ${salesperson || '____________________________'}`, 14, nit.trim() ? 62 : 55);
      let y = nit.trim() ? 70 : 63;
      for (const group of groups) {
        if (hasAlternatives) { pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11); pdf.text(group.label, 14, y); y += 4; }
        autoTable(pdf, {
          startY: y,
          head: [['Descripción', 'Cantidad', 'Precio unitario', 'Total']],
          body: group.items.map((item) => [item.descripcion, String(item.quantity), money(priceWithMargin(item), item.moneda), money(item.quantity * priceWithMargin(item), item.moneda)]),
          theme: 'grid',
          headStyles: { fillColor: [238, 241, 248], textColor: [32, 39, 71] },
          styles: { font: 'helvetica', fontSize: 9, cellPadding: 2.5 },
          columnStyles: { 0: { cellWidth: 88 }, 1: { halign: 'center', cellWidth: 20 }, 2: { halign: 'right', cellWidth: 38 }, 3: { halign: 'right', cellWidth: 38 } },
          margin: { left: 14, right: 14 },
        });
        y = (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
        y += 8;
        if (y > 255) { pdf.addPage(); y = 20; }
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.setTextColor(32, 39, 71);
        const groupSubtotal = totalFor(group.items);
        pdf.text(`Subtotal: ${money(groupSubtotal, group.items[0].moneda)}`, 196, y, { align: 'right' }); y += 5;
        pdf.text(`Descuento: − ${money(discountFor(groupSubtotal), group.items[0].moneda)}`, 196, y, { align: 'right' }); y += 5;
        pdf.text(`Impuesto (${Math.max(0, Number(taxRate) || 0)}%): ${money(taxFor(groupSubtotal), group.items[0].moneda)}`, 196, y, { align: 'right' }); y += 5;
        pdf.setFont('helvetica', 'bold');
        pdf.text(`${hasAlternatives ? `Total ${group.label}` : 'Total'}: ${money(finalFor(group.items), group.items[0].moneda)}`, 196, y, { align: 'right' });
        pdf.setFont('helvetica', 'normal');
        y += 11;
      }
      pdf.setFont('helvetica', 'italic'); pdf.setFontSize(8); pdf.setTextColor(123, 132, 154); pdf.text('Documento borrador sujeto a revisión.', 14, Math.min(y, 270));
      pdf.save(`${quoteNumber}.pdf`);
      setError(''); setNotice('Cotización descargada en PDF.');
    } catch {
      setError('No se pudo crear el archivo PDF. Inténtalo de nuevo.');
    }
  }

  return <div className="installation-page">
    <div className="installation-page-heading"><div><span className="installation-eyebrow">ASISTENTE DE VENTAS</span><h1>Cotizaciones</h1><p>Arma tu borrador desde el catálogo de Precios o con el asistente, con precios de venta vigentes.</p></div></div>
    <div className="quote-workspace">
      <section className="quote-chat-card" aria-label="Chat para cotizar">
        <div className="quote-card-heading"><span className="quote-assistant-mark">C</span><div><b>Asistente de cotizaciones</b><small>Catálogo de productos con precio aprobado</small></div><span className="quote-online-dot" title="Disponible" /></div>
        <div className="quote-thread" ref={threadRef} aria-live="polite">
          {messages.map((message, index) => <div key={`${index}-${message.role}`} className={`quote-bubble ${message.role === 'user' ? 'quote-bubble-user' : ''}`}>{message.content}</div>)}
          {busy && <div className="quote-bubble quote-thinking">Buscando en el catálogo…</div>}
        </div>
        {error && <div className="quote-error" role="alert">{error}</div>}
        {questions.length > 0 && <ul className="quote-questions" aria-label="Preguntas del asistente">{questions.map((question, index) => <li key={`${index}-${question}`}>{question}</li>)}</ul>}
        <form className="quote-composer" onSubmit={sendMessage}><textarea aria-label="Describe lo que necesitas" value={input} onChange={(event) => setInput(event.target.value)} placeholder="Ejemplo: necesito 4 cámaras para exterior, 4 MP…" rows={2} maxLength={2000} disabled={busy} /><button type="submit" disabled={busy || !input.trim()} aria-label="Enviar solicitud">{busy ? '…' : '↑'}</button></form>
        <small className="quote-chat-note">El bot solo puede usar precios aprobados. Revisa cada borrador antes de descargarlo.</small>
      </section>
      <section className="quote-draft-card" aria-label="Borrador de cotización">
        <div className="quote-draft-heading"><div><span className="installation-eyebrow">BORRADOR</span><h2>Detalle de cotización</h2></div><span className={`quote-draft-status ${ready ? 'quote-status-ready' : ''}`}>{ready ? 'Listo para revisar' : items.length ? 'Borrador parcial' : 'En preparación'}</span><button className="quote-clear-button" type="button" onClick={clearDraft} disabled={!items.length}>Vaciar</button></div>
        {notice && <p className="quote-draft-notice" role="status">{notice}</p>}
        <div className="quote-customer-fields"><label>Cliente<input value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Nombre del cliente" maxLength={160} /></label><label>NIT <span>Opcional</span><input value={nit} onChange={(event) => setNit(event.target.value)} placeholder="NIT" maxLength={40} /></label></div>
        {!items.length ? <div className="quote-empty"><span>＋</span><b>Aún no hay productos</b><small>Agrega productos desde Precios o describe lo que necesitas en el chat.</small><a className="installation-primary-link" href="/instalaciones/precios">Ir a Precios <span>→</span></a></div> : <div className="quote-items-list">
          {groups.map((group) => <section className="quote-option-group" key={group.label}>
            {hasAlternatives && <h3 className="quote-option-heading">{group.label}</h3>}
            {group.items.map((item) => <article className="quote-item-row" key={`${item.precio_id}-${group.label}`}><div className="quote-item-name"><input aria-label="Descripción del artículo" value={item.descripcion} onChange={(event) => editItem(item, 'descripcion', event.target.value)} /><small>{item.categoria}{item.proveedor ? ` · ${item.proveedor}` : ''}</small>{item.condiciones && <small>{item.condiciones}</small>}<label className="quote-item-margin">Margen sobre costo de compra (%)<input type="number" min={0} max={9999} step="0.01" value={margins[marginKey(item)] ?? '30'} onChange={(event) => changeMargin(item, event.target.value)} /></label><button type="button" className="review-danger" onClick={() => removeItem(item.precio_id, item.option_group)}>Eliminar artículo</button></div><label className="quote-quantity">Cant.<input type="number" min={1} max={10000} step={1} value={item.quantity} onChange={(event) => changeQuantity(item.precio_id, item.option_group, event.target.value)} /></label><div className="quote-item-price"><small>{item.purchase_price !== null && item.purchase_price !== undefined ? `${money(item.purchase_price, item.moneda)} costo c/u` : 'Costo no disponible'} · venta c/u <input aria-label="Precio unitario de venta" type="number" min={0} step="0.01" value={priceWithMargin(item)} onChange={(event) => { const cost = Math.max(0, Number(event.target.value) || 0) / (1 + marginFor(item) / 100); setItems((current) => current.map((row) => row.precio_id === item.precio_id ? { ...row, purchase_price: cost, unit_price: cost * 1.3 } : row)); }} /></small><b>{money(item.quantity * priceWithMargin(item), item.moneda)}</b></div></article>)}
            <div className="quote-option-total"><span>Subtotal: {money(totalFor(group.items), group.items[0].moneda)}<small>Descuento: − {money(discountFor(totalFor(group.items)), group.items[0].moneda)} · Impuesto: {money(taxFor(totalFor(group.items)), group.items[0].moneda)}</small>{hasAlternatives && <small>Total {group.label}</small>}</span><b>{money(finalFor(group.items), group.items[0].moneda)}</b></div>
          </section>)}
          <div className="quote-tax-fields"><label>Descuento<select value={quoteDiscountType} onChange={(event) => setQuoteDiscountType(event.target.value as 'porcentaje' | 'monto')}><option value="monto">Monto fijo</option><option value="porcentaje">Porcentaje</option></select></label><label>{quoteDiscountType === 'porcentaje' ? 'Descuento (%)' : 'Descuento'}<input type="number" min="0" max={quoteDiscountType === 'porcentaje' ? 100 : undefined} step="0.01" value={quoteDiscountValue} onChange={(event) => setQuoteDiscountValue(event.target.value)} /></label><label>Impuesto (%)<input type="number" min="0" max="100" step="0.01" value={taxRate} onChange={(event) => setTaxRate(event.target.value)} /></label></div>
          <small className="quote-no-tax">Los importes se recalculan al cambiar artículos, descuento o impuesto.</small>
        </div>}
        <section className="quote-catalog-picker" aria-label="Opciones sugeridas por el asistente">
          <div className="quote-picker-heading"><div><b>Opciones sugeridas</b><small>Solo productos relacionados con lo que estás solicitando.</small></div><span>{suggestions.length}</span></div>
          {!suggestions.length ? <small className="quote-catalog-status">Cuando el asistente encuentre opciones relacionadas, aparecerán aquí para agregarlas.</small> : <div className="quote-product-grid">{suggestions.map((product) => {
            const alreadyAdded = items.some((item) => item.precio_id === product.precio_id);
            return <article className="quote-product-card" key={product.precio_id}><span>{product.categoria}</span><b>{product.descripcion}</b>{product.proveedor && <small>{product.proveedor}</small>}{product.condiciones && <small>{product.condiciones}</small>}<div><strong>{money(product.precio, product.moneda)}</strong><button type="button" onClick={() => addSuggestedProduct(product)} disabled={alreadyAdded}>{alreadyAdded ? 'Agregado' : 'Agregar'}</button></div></article>;
          })}</div>}
        </section>
        <div className="quote-download-actions"><button type="button" className="review-secondary" onClick={addLabor} disabled={items.some((item) => item.precio_id === -1)}>Agregar mano de obra</button><button type="button" className="review-approve" onClick={() => void saveQuote()} disabled={!items.length}>Guardar cotización</button><button className="quote-download-button" type="button" onClick={downloadWord} disabled={!items.length || exporting}>{exporting ? 'Creando Word…' : hasAlternatives ? 'Descargar opciones en Word' : 'Descargar cotización Word'}</button><button className="quote-download-button quote-download-pdf" type="button" onClick={downloadPdf} disabled={!items.length}>{hasAlternatives ? 'Descargar opciones PDF' : 'Descargar cotización PDF'}</button></div>
      </section>
    </div>
  </div>;
}
