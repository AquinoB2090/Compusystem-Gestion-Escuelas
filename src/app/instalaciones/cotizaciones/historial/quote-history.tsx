'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';

type Quote = { id: number; numero: string; cliente: string; nit: string; articulos: unknown[]; moneda: 'GTQ' | 'USD'; total: number; estado: 'guardada' | 'finalizada'; creado_en: string };
const money = (value: number, currency: 'GTQ' | 'USD') => new Intl.NumberFormat('es-GT', { style: 'currency', currency }).format(Number(value || 0));

export default function QuoteHistory() {
  const supabase = useMemo(() => createClient(), []);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => {
    void supabase.from('instalaciones_cotizaciones').select('id,numero,cliente,nit,articulos,moneda,total,estado,creado_en').order('creado_en', { ascending: false })
      .then(({ data, error: queryError }) => { if (queryError) setError('No se pudo cargar el historial. Verifica que esté aplicada la migración de cotizaciones.'); else setQuotes((data || []) as Quote[]); setLoading(false); });
  }, [supabase]);

  async function finish(id: number) {
    const { error: updateError } = await supabase.from('instalaciones_cotizaciones').update({ estado: 'finalizada' }).eq('id', id);
    if (updateError) { setError('No se pudo marcar la cotización como terminada.'); return; }
    setQuotes((current) => current.map((quote) => quote.id === id ? { ...quote, estado: 'finalizada' } : quote));
  }

  const filteredQuotes = quotes.filter((quote) => {
    const term = search.trim().toLocaleLowerCase('es-GT');
    const date = quote.creado_en.slice(0, 10);
    return (!term || `${quote.numero} ${quote.cliente}`.toLocaleLowerCase('es-GT').includes(term))
      && (!status || quote.estado === status)
      && (!from || date >= from)
      && (!to || date <= to);
  });

  return <div className="installation-page">
    <div className="installation-page-heading"><div><span className="installation-eyebrow">REGISTROS</span><h1>Historial de cotizaciones</h1><p>Consulta cotizaciones guardadas y retoma su edición cuando lo necesites.</p></div><Link className="installation-primary-link" href="/instalaciones/cotizaciones">Nueva cotización <span>→</span></Link></div>
    {error && <div className="installation-alert" role="alert">{error}</div>}
    <section className="outing-panel quote-filters" aria-label="Buscar cotizaciones">
      <label>Buscar por número o cliente<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="COT-0001 o nombre del cliente" /></label>
      <label>Estado<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Todos</option><option value="guardada">Guardada</option><option value="finalizada">Terminada</option></select></label>
      <label>Desde<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>Hasta<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    </section>
    <section className="outing-history quote-history"><div className="outing-history-heading"><div><span className="installation-eyebrow">COTIZACIONES</span><h2>Guardadas</h2></div><span>{quotes.length} {quotes.length === 1 ? 'registro' : 'registros'}</span></div>
      {loading ? <div className="price-empty">Cargando cotizaciones…</div> : !filteredQuotes.length ? <div className="price-empty"><b>{quotes.length ? 'No hay cotizaciones que coincidan' : 'Aún no hay cotizaciones guardadas'}</b><span>{quotes.length ? 'Cambia los filtros de búsqueda.' : 'Al guardar una cotización, aparecerá en esta lista.'}</span>{!quotes.length && <Link className="installation-primary-link" href="/instalaciones/cotizaciones">Crear cotización</Link>}</div> : <div className="outing-list">{filteredQuotes.map((quote) => <article className="outing-card quote-history-card" key={quote.id}><div className="quote-history-main"><div><span className="installation-eyebrow">{quote.numero}</span><h3>{quote.cliente || 'Cliente sin nombre'}</h3><small>{new Date(quote.creado_en).toLocaleDateString('es-GT')} · {quote.articulos.length} artículos · {quote.estado === 'finalizada' ? 'Terminada' : 'Guardada'}</small></div><b>{money(quote.total, quote.moneda)}</b></div><div className="quote-history-actions"><Link className="installation-primary-link" href={`/instalaciones/cotizaciones?editar=${quote.id}`}>Continuar editando <span>→</span></Link>{quote.estado !== 'finalizada' && <button className="review-secondary" type="button" onClick={() => void finish(quote.id)}>Marcar terminada</button>}</div></article>)}</div>}
    </section>
  </div>;
}
