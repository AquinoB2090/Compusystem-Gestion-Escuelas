'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type Quote = { id: number; numero: string; cliente: string; nit: string; articulos: unknown[]; moneda: 'GTQ' | 'USD'; total: number; estado: 'guardada' | 'finalizada'; creado_en: string };
const money = (value: number, currency: 'GTQ' | 'USD') => new Intl.NumberFormat('es-GT', { style: 'currency', currency }).format(Number(value || 0));

export default function QuoteHistory() {
  const supabase = useMemo(() => createClient(), []);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    void supabase.from('instalaciones_cotizaciones').select('id,numero,cliente,nit,articulos,moneda,total,estado,creado_en').order('creado_en', { ascending: false })
      .then(({ data, error: queryError }) => { if (queryError) setError('No se pudo cargar el historial. Verifica que esté aplicada la migración de cotizaciones.'); else setQuotes((data || []) as Quote[]); setLoading(false); });
  }, [supabase]);

  async function finish(id: number) {
    const { error: updateError } = await supabase.from('instalaciones_cotizaciones').update({ estado: 'finalizada' }).eq('id', id);
    if (updateError) { setError('No se pudo marcar la cotización como terminada.'); return; }
    setQuotes((current) => current.map((quote) => quote.id === id ? { ...quote, estado: 'finalizada' } : quote));
  }

  return <div className="installation-page">
    <div className="installation-page-heading"><div><span className="installation-eyebrow">REGISTROS</span><h1>Historial de cotizaciones</h1><p>Consulta cotizaciones guardadas y retoma su edición cuando lo necesites.</p></div><a className="installation-primary-link" href="/instalaciones/cotizaciones">Nueva cotización <span>→</span></a></div>
    {error && <div className="installation-alert" role="alert">{error}</div>}
    <section className="outing-history quote-history"><div className="outing-history-heading"><div><span className="installation-eyebrow">COTIZACIONES</span><h2>Guardadas</h2></div><span>{quotes.length} {quotes.length === 1 ? 'registro' : 'registros'}</span></div>
      {loading ? <div className="price-empty">Cargando cotizaciones…</div> : !quotes.length ? <div className="price-empty"><b>Aún no hay cotizaciones guardadas</b><span>Al guardar una cotización, aparecerá en esta lista.</span><a className="installation-primary-link" href="/instalaciones/cotizaciones">Crear cotización</a></div> : <div className="outing-list">{quotes.map((quote) => <article className="outing-card quote-history-card" key={quote.id}><div className="quote-history-main"><div><span className="installation-eyebrow">{quote.numero}</span><h3>{quote.cliente || 'Cliente sin nombre'}</h3><small>{new Date(quote.creado_en).toLocaleDateString('es-GT')} · {quote.articulos.length} artículos · {quote.estado === 'finalizada' ? 'Terminada' : 'Guardada'}</small></div><b>{money(quote.total, quote.moneda)}</b></div><div className="quote-history-actions"><a className="installation-primary-link" href={`/instalaciones/cotizaciones?editar=${quote.id}`}>Continuar editando <span>→</span></a>{quote.estado !== 'finalizada' && <button className="review-secondary" type="button" onClick={() => void finish(quote.id)}>Marcar terminada</button>}</div></article>)}</div>}
    </section>
  </div>;
}
