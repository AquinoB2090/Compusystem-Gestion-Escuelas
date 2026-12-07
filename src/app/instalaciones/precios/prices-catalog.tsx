'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';
import { mergeQuoteItem, readQuoteDraft, saveQuoteDraft, subscribeQuoteDraft, type QuoteItem } from '@/lib/quoteDraft';

type PriceRow = {
  precio_id: number; categoria: string; producto_id: number; marca: string | null; modelo: string | null; nombre: string;
  especificaciones: Record<string, unknown> | null; proveedor: string | null; tipo: 'lista' | 'promocion'; precio: number;
  moneda: 'GTQ' | 'USD'; incluye_iva: boolean | null; vigente_desde: string; vigente_hasta: string | null;
  dias_restantes: number | null; condiciones: string | null; documento_id: number | null; es_mejor_precio: boolean; costo_compra: number | null; precio_configurado: boolean;
};
type HistoryRow = { precio_id: number; precio: number | null; costo_compra: number | null; moneda: 'GTQ' | 'USD'; proveedor: string | null; tipo: string; incluye_iva: boolean | null; vigente_desde: string; vigente_hasta: string | null; condiciones: string | null; documento_id: number | null };
type Choice = { id: number; nombre: string };

const currency = (amount: number, code: 'GTQ' | 'USD') => new Intl.NumberFormat('es-GT', { style: 'currency', currency: code }).format(Number(amount));
const date = (value: string) => new Intl.DateTimeFormat('es-GT', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${value}T12:00:00`));
const ageInDays = (value: string) => Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(`${value}T12:00:00`).getTime()) / 86400000);

export default function PricesCatalog({ role }: { role: 'admin' | 'ventas' }) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<PriceRow[]>([]);
  const [categories, setCategories] = useState<Choice[]>([]);
  const [providers, setProviders] = useState<Choice[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [provider, setProvider] = useState('');
  const [promotionsOnly, setPromotionsOnly] = useState(false);
  const [selected, setSelected] = useState<PriceRow | null>(null);
  const [editing, setEditing] = useState<PriceRow | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [editProvider, setEditProvider] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editLoaded, setEditLoaded] = useState(false);
  const [editError, setEditError] = useState('');
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [documents, setDocuments] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState('');
  const [quoteItems, setQuoteItems] = useState<QuoteItem[]>([]);
  const [quoteNotice, setQuoteNotice] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState('');
  const [manualNotice, setManualNotice] = useState('');

  async function load() {
    setLoading(true); setError('');
    const [priceResult, categoryResult, providerResult] = await Promise.all([
      supabase.from('panel_precios').select('*').order('nombre').order('precio'),
      supabase.from('categorias').select('id,nombre').order('nombre'),
      supabase.from('proveedores').select('id,nombre').eq('activo', true).order('nombre'),
    ]);
    if (priceResult.error) setError('No se pudieron cargar los precios. Verifica tu acceso e inténtalo otra vez.');
    else setRows((priceResult.data || []) as PriceRow[]);
    if (!categoryResult.error) setCategories(categoryResult.data || []);
    if (!providerResult.error) setProviders(providerResult.data || []);
    setLoading(false);
  }
  useEffect(() => {
    setPromotionsOnly(new URLSearchParams(window.location.search).get('promociones') === '1');
    setQuoteItems(readQuoteDraft());
    void load();
    return subscribeQuoteDraft((items) => setQuoteItems((current) => JSON.stringify(current) === JSON.stringify(items) ? current : items));
  }, []);

  const visibleRows = rows.filter((row) => {
    const term = search.trim().toLocaleLowerCase('es-GT');
    const text = [row.marca, row.modelo, row.nombre].filter(Boolean).join(' ').toLocaleLowerCase('es-GT');
    return (!term || text.includes(term)) && (!category || row.categoria === category) && (!provider || row.proveedor === provider) && (!promotionsOnly || row.tipo === 'promocion');
  });

  function addToQuote(row: PriceRow) {
    if (!row.precio_configurado) {
      setQuoteNotice('Configura el margen global antes de agregar productos a una cotización.');
      return;
    }
    const { items, error: mergeError } = mergeQuoteItem(quoteItems, {
      precio_id: row.precio_id,
      producto_id: row.producto_id,
      categoria: row.categoria,
      descripcion: [row.marca, row.modelo, row.nombre].filter((value, index, values) => value && values.indexOf(value) === index).join(' · '),
      proveedor: row.proveedor,
      quantity: 1,
      unit_price: Number(row.precio),
      purchase_price: row.costo_compra === null ? null : Number(row.costo_compra),
      moneda: row.moneda,
      condiciones: row.condiciones,
      option_group: null,
      addedManually: true,
    });
    if (mergeError) {
      setQuoteNotice(mergeError);
      return;
    }
    setQuoteItems(items);
    saveQuoteDraft(items);
    setQuoteNotice('Producto agregado al borrador de cotización.');
  }

  async function addManualPrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setManualBusy(true); setManualError(''); setManualNotice('');
    let response: Response;
    try {
      response = await fetch('/api/instalaciones/precios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          categoria: form.get('categoria'), marca: form.get('marca'), modelo: form.get('modelo'),
          nombre: form.get('nombre'), descripcion: form.get('descripcion'), proveedor_id: form.get('proveedor_id'),
          precio: form.get('precio'), moneda: form.get('moneda'),
        }),
      });
    } catch {
      setManualBusy(false); setManualError('No se pudo conectar con el servidor. Inténtalo de nuevo.');
      return;
    }
    const result = await response.json().catch(() => ({}));
    setManualBusy(false);
    if (!response.ok) { setManualError(result.error || 'No se pudo agregar el producto.'); return; }
    formElement.reset();
    setManualOpen(false);
    setManualNotice('Producto agregado. El precio quedó pendiente de revisión.');
  }

  async function openProduct(row: PriceRow) {
    setSelected(row); setHistory([]); setHistoryLoading(true); setError('');
    const result = await supabase.from('historial_precios').select('precio_id,precio,costo_compra,moneda,proveedor,tipo,incluye_iva,vigente_desde,vigente_hasta,condiciones,documento_id')
      .eq('producto_id', row.producto_id).order('vigente_desde', { ascending: false });
    if (result.error) setError('No se pudo cargar el historial de este producto.');
    else {
      const items = (result.data || []) as HistoryRow[];
      setHistory(items);
      const documentIds = role === 'admin' ? Array.from(new Set(items.map((item) => item.documento_id).filter((id): id is number => id !== null))) : [];
      if (documentIds.length) {
        const { data } = await supabase.from('documentos').select('id,storage_path').in('id', documentIds);
        const paths = new Map((data || []).map((document) => [document.id, document.storage_path]));
        const links: Record<number, string> = {};
        for (const id of documentIds) {
          const path = paths.get(id);
          if (!path) continue;
          const { data: signed } = await supabase.storage.from('documentos-precios').createSignedUrl(path, 60);
          if (signed?.signedUrl) links[id] = signed.signedUrl;
        }
        setDocuments((current) => ({ ...current, ...links }));
      }
    }
    setHistoryLoading(false);
  }

  async function openEditor(row: PriceRow) {
    setEditing(row); setEditError(''); setEditDescription(''); setEditProvider(''); setEditLoaded(false);
    const [product, price] = await Promise.all([
      supabase.from('productos').select('descripcion').eq('id', row.producto_id).maybeSingle(),
      supabase.from('precios').select('proveedor_id').eq('id', row.precio_id).maybeSingle(),
    ]);
    if (product.error || price.error) { setEditError('No se pudieron cargar los datos del producto.'); return; }
    setEditDescription(product.data?.descripcion || '');
    setEditProvider(price.data?.proveedor_id ? String(price.data.proveedor_id) : '');
    setEditLoaded(true);
  }

  async function saveProductEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const form = new FormData(event.currentTarget);
    setEditBusy(true); setEditError('');
    let response: Response;
    try {
      response = await fetch('/api/instalaciones/precios', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        precio_id: editing.precio_id, categoria: form.get('categoria'), marca: form.get('marca'), modelo: form.get('modelo'), nombre: form.get('nombre'),
        descripcion: form.get('descripcion'), costo_compra: form.get('costo_compra'), moneda: form.get('moneda'), proveedor_id: form.get('proveedor_id'),
      }) });
    } catch { setEditBusy(false); setEditError('No se pudo conectar con el servidor.'); return; }
    const result = await response.json().catch(() => ({}));
    setEditBusy(false);
    if (!response.ok) { setEditError(result.error || 'No se pudo actualizar el producto.'); return; }
    setEditing(null); setQuoteNotice('Producto actualizado correctamente.'); await load();
  }

  return <div className="installation-page">
    <div className="installation-page-heading"><div><span className="installation-eyebrow">CATÁLOGO</span><h1>Precios</h1><p>Consulta precios vigentes, compara opciones y arma tu cotización sin necesidad del bot.</p></div><a className="installation-primary-link price-draft-link" href="/instalaciones/cotizaciones">Ver borrador{quoteItems.length ? ` (${quoteItems.length})` : ''} <span>→</span></a></div>
    {role === 'admin' && <div className="price-manual-trigger"><button className="installation-primary-link" type="button" onClick={() => { setManualOpen((open) => !open); setManualError(''); }}>Agregar producto manualmente <span>＋</span></button></div>}
    {manualNotice && <p className="price-draft-notice" role="status">{manualNotice} <a href="/instalaciones/precios/revision">Ir a revisión</a></p>}
    {manualError && <div className="installation-alert" role="alert">{manualError}</div>}
    {manualOpen && <section className="price-manual-panel" aria-label="Alta manual de producto"><div className="price-manual-heading"><div><span className="installation-eyebrow">ALTA INDIVIDUAL</span><h2>Agregar producto y costo</h2><p>Se guardará como pendiente de revisión antes de aparecer en el catálogo.</p></div><button className="price-modal-close" type="button" aria-label="Cerrar formulario" onClick={() => setManualOpen(false)}>×</button></div><form className="price-manual-form" onSubmit={addManualPrice}>
      <label>Categoría<select name="categoria" required defaultValue=""><option value="" disabled>Selecciona una categoría</option>{categories.map((item) => <option value={item.nombre} key={item.id}>{item.nombre}</option>)}</select></label>
      <label>Nombre del producto<input name="nombre" required maxLength={180} placeholder="Ej. Cámara IP para exterior" /></label>
      <label>Marca <span>Opcional</span><input name="marca" maxLength={100} /></label><label>Modelo <span>Opcional</span><input name="modelo" maxLength={120} /></label>
      <label className="price-manual-wide">Descripción <span>Opcional</span><textarea name="descripcion" maxLength={1000} rows={2} /></label>
      <label>Proveedor<select name="proveedor_id" defaultValue=""><option value="">Sin proveedor</option>{providers.map((item) => <option value={item.id} key={item.id}>{item.nombre}</option>)}</select></label>
      <label>Costo unitario<input name="precio" type="number" min="0" max="10000000" step="0.01" required placeholder="0.00" /></label>
      <label>Moneda<select name="moneda" defaultValue="GTQ"><option value="GTQ">GTQ · Quetzales</option><option value="USD">USD · Dólares</option></select></label>
      <div className="price-manual-actions"><button type="button" className="review-secondary" onClick={() => setManualOpen(false)}>Cancelar</button><button className="review-approve" type="submit" disabled={manualBusy}>{manualBusy ? 'Guardando…' : 'Guardar para revisión'}</button></div>
    </form></section>}
    {quoteNotice && <p className="price-draft-notice" role="status">{quoteNotice}</p>}
    <section className="price-toolbar" aria-label="Filtros de precios">
      <label className="price-search">Buscar producto<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Marca, modelo o nombre" /></label>
      <label>Categoría<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">Todas</option>{categories.map((item) => <option value={item.nombre} key={item.id}>{item.nombre}</option>)}</select></label>
      <label>Proveedor<select value={provider} onChange={(event) => setProvider(event.target.value)}><option value="">Todos</option>{providers.map((item) => <option value={item.nombre} key={item.id}>{item.nombre}</option>)}</select></label>
      <label className="price-promo-toggle"><input type="checkbox" checked={promotionsOnly} onChange={(event) => setPromotionsOnly(event.target.checked)} /> Solo promociones</label>
    </section>
    {error && <div className="installation-alert" role="alert">{error} <button className="price-retry" onClick={() => selected ? void openProduct(selected) : void load()}>Reintentar</button></div>}
    {loading ? <div className="price-empty">Cargando precios…</div> : !visibleRows.length ? <div className="price-empty"><b>{rows.length ? 'No encontramos resultados' : 'Aún no hay precios publicados'}</b><span>{rows.length ? 'Prueba con otros filtros.' : 'Los precios aprobados aparecerán aquí.'}</span></div> : <div className="price-grid">
      {visibleRows.map((row) => {
        const stale = !row.vigente_hasta && ageInDays(row.vigente_desde) > 60;
        const inDraft = quoteItems.some((item) => item.precio_id === row.precio_id && item.option_group === null);
        return <div className="price-card-shell" key={row.precio_id}>
          <button className={`price-card ${stale ? 'price-card-stale' : ''}`} onClick={() => void openProduct(row)}>
            <span className="price-card-top"><span>{row.categoria}</span>{row.tipo === 'promocion' && <span className="price-promo-badge">Promoción</span>}</span>
            <b className="price-product-name">{[row.marca, row.modelo].filter(Boolean).join(' ') || row.nombre}</b>
            {row.nombre !== [row.marca, row.modelo].filter(Boolean).join(' ') && <span className="price-product-description">{row.nombre}</span>}
            <span className="price-amount">{row.precio_configurado ? currency(row.precio, row.moneda) : 'Margen pendiente'}</span>
            {row.costo_compra !== null && <span className="price-cost">Costo de compra: {currency(row.costo_compra, row.moneda)}</span>}
            <span className="price-provider">{row.proveedor || 'Proveedor sin especificar'}</span>
            <span className="price-badges">{row.es_mejor_precio && <span className="price-best">Mejor precio</span>}{row.dias_restantes !== null && row.dias_restantes >= 0 && <span className={`price-expiry ${row.dias_restantes <= 3 ? 'urgent' : ''}`}>Vence en {row.dias_restantes} {row.dias_restantes === 1 ? 'día' : 'días'}</span>}{row.incluye_iva !== null && <span className="price-tax">{row.incluye_iva ? 'Incluye IVA' : 'Más IVA'}</span>}</span>
            {stale && <small className="price-stale-note">Actualizado hace {ageInDays(row.vigente_desde)} días</small>}
            <span className="price-card-link">Ver historial <span>→</span></span>
          </button>
          <button className={`price-card-quote ${inDraft ? 'price-card-quote-added' : ''}`} type="button" disabled={!row.precio_configurado || inDraft} onClick={() => addToQuote(row)}>
            {!row.precio_configurado ? 'Margen pendiente' : inDraft ? '✓ En cotización' : '＋ Añadir a cotización'}
          </button>
          {role === 'admin' && <button className="price-card-edit" type="button" onClick={() => void openEditor(row)}>Editar producto</button>}
        </div>;
      })}
    </div>}
    {!loading && rows.length > 0 && <p className="price-result-count">{visibleRows.length} {visibleRows.length === 1 ? 'resultado' : 'resultados'}</p>}
    {selected && <div className="price-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}><section className="price-modal" role="dialog" aria-modal="true" aria-labelledby="price-modal-title">
      <button className="price-modal-close" aria-label="Cerrar" onClick={() => setSelected(null)}>×</button><span className="installation-eyebrow">HISTORIAL DEL PRODUCTO</span><h2 id="price-modal-title">{[selected.marca, selected.modelo].filter(Boolean).join(' ') || selected.nombre}</h2><p className="price-modal-subtitle">{selected.nombre} · {selected.categoria}</p>
      {historyLoading ? <div className="price-empty">Cargando historial…</div> : <div className="price-history-list">{history.map((item) => <article className="price-history-row" key={item.precio_id}><div>{item.precio !== null ? <b>{currency(item.precio, item.moneda)}</b> : <b>Margen pendiente</b>}{item.costo_compra !== null && <span>Costo de compra: {currency(item.costo_compra, item.moneda)}</span>}<span>{item.tipo === 'promocion' ? 'Promoción' : 'Precio de lista'}{item.incluye_iva !== null ? ` · ${item.incluye_iva ? 'Incluye IVA' : 'Más IVA'}` : ''}</span><small>{item.proveedor || 'Proveedor sin especificar'}</small><small>Vigente desde {date(item.vigente_desde)}{item.vigente_hasta ? ` hasta ${date(item.vigente_hasta)}` : ''}</small>{item.condiciones && <small>{item.condiciones}</small>}</div>{role === 'admin' && item.documento_id && documents[item.documento_id] && <a className="installation-primary-link" href={documents[item.documento_id]} target="_blank" rel="noreferrer">Ver documento original</a>}</article>)}{!history.length && <div className="price-empty">No hay historial disponible.</div>}</div>}
    </section></div>}
    {editing && <div className="price-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(null); }}><section className="price-modal price-edit-modal" role="dialog" aria-modal="true" aria-labelledby="price-edit-title"><button className="price-modal-close" type="button" aria-label="Cerrar" onClick={() => setEditing(null)}>×</button><span className="installation-eyebrow">EDICIÓN DEL CATÁLOGO</span><h2 id="price-edit-title">Editar producto</h2><p className="price-modal-subtitle">Actualiza los datos del producto y su costo de compra.</p>{editError && <div className="installation-alert" role="alert">{editError}</div>}{!editLoaded ? <div className="price-empty">Cargando datos del producto…</div> : <form className="price-edit-form" onSubmit={saveProductEdit}><label>Categoría<select name="categoria" defaultValue={editing.categoria} required>{categories.map((item) => <option key={item.id} value={item.nombre}>{item.nombre}</option>)}</select></label><label>Nombre<input name="nombre" defaultValue={editing.nombre} maxLength={180} required /></label><label>Marca<input name="marca" defaultValue={editing.marca || ''} maxLength={100} /></label><label>Modelo<input name="modelo" defaultValue={editing.modelo || ''} maxLength={120} /></label><label className="price-edit-wide">Descripción<textarea name="descripcion" value={editDescription} onChange={(event) => setEditDescription(event.target.value)} maxLength={1000} rows={3} /></label><label>Proveedor<select name="proveedor_id" value={editProvider} onChange={(event) => setEditProvider(event.target.value)}><option value="">Sin proveedor</option>{providers.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}</select></label><label>Costo de compra<input name="costo_compra" type="number" min="0" max="10000000" step="0.01" defaultValue={editing.costo_compra ?? editing.precio} required /></label><label>Moneda<select name="moneda" defaultValue={editing.moneda}><option value="GTQ">GTQ · Quetzales</option><option value="USD">USD · Dólares</option></select></label><div className="price-edit-actions"><button type="button" className="review-secondary" onClick={() => setEditing(null)}>Cancelar</button><button type="submit" className="review-approve" disabled={editBusy}>{editBusy ? 'Guardando…' : 'Guardar cambios'}</button></div></form>}</section></div>}
  </div>;
}
