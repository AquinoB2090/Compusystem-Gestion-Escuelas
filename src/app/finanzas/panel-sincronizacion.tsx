'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

// Sincronización manual de ingresos por rango: reutiliza el endpoint de Fase 2.
export default function PanelSincronizacion({ desde, hasta }: { desde: string; hasta: string }) {
  const router = useRouter();
  const [rango, setRango] = useState({ desde, hasta });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  async function sincronizar() {
    setBusy(true);
    setError('');
    setAviso('');
    try {
      const respuesta = await fetch('/api/finanzas/ingresos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ desde: rango.desde, hasta: rango.hasta }),
      });
      const cuerpo = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(cuerpo?.error || 'No se pudo sincronizar.');
      const resultado = cuerpo?.resultado ?? {};
      const costos = cuerpo?.costos ?? {};
      const partes = [`ingresos: ${resultado.registros ?? 0} registrados, ${resultado.reversiones ?? 0} reversiones, ${resultado.omitidos ?? 0} sin cambios`];
      if (costos && typeof costos === 'object') partes.push(`costos de instalaciones: ${costos.registros ?? 0} registrados, ${costos.reversiones ?? 0} reversiones, ${costos.omitidos ?? 0} sin cambios`);
      setAviso(`Sincronización lista. ${partes.join('. ')}.`);
      // Los indicadores del resumen dependen de los asientos contabilizados: hay que refrescarlos.
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo sincronizar.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="fin-card" aria-label="Sincronización de ingresos">
    <h2>Sincronización de ingresos</h2>
    <div className="fin-controles">
      <label>Desde<input type="date" value={rango.desde} onChange={(evento) => setRango({ ...rango, desde: evento.target.value })} /></label>
      <label>Hasta<input type="date" value={rango.hasta} onChange={(evento) => setRango({ ...rango, hasta: evento.target.value })} /></label>
      <button className="fin-boton" type="button" disabled={busy} onClick={sincronizar}>{busy ? 'Sincronizando…' : 'Sincronizar ingresos'}</button>
    </div>
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}
    <p className="fin-nota-pie">Contabiliza cobros confirmados de Escuela, Librería e Instalaciones dentro del rango usando las reglas idempotentes de la fase anterior.</p>
  </section>;
}
