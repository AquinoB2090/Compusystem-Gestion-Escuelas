'use client';

import { useMemo, useState } from 'react';
import { agruparDistribucionGastos, quetzal, type FilaDistribucionGasto } from '@/lib/finanzasReportes';

const COLORES = ['#087f8c', '#d99f1b', '#5a78bd', '#c26a26', '#6a9c71', '#9066a7', '#bd5d70', '#55717f'];

export default function DashboardGastosChart({ filas }: { filas: FilaDistribucionGasto[] }) {
  const [agrupacion, setAgrupacion] = useState<'categoria' | 'persona'>('categoria');
  const segmentos = useMemo(() => agruparDistribucionGastos(filas, agrupacion), [filas, agrupacion]);
  const total = segmentos.reduce((suma, segmento) => suma + segmento.monto, 0);
  const relacionSegmento = (etiqueta: string) => {
    const clave = etiqueta.toLocaleLowerCase('es-GT');
    const relacionados = filas.filter((fila) => {
      const valor = agrupacion === 'persona'
        ? fila.pagadoA?.trim() || 'Sin destinatario'
        : fila.categoria.trim() || 'Otros gastos';
      return valor.toLocaleLowerCase('es-GT') === clave && Number(fila.monto) > 0;
    });
    const nombres = [...new Set(relacionados.map((fila) => agrupacion === 'persona'
      ? fila.categoria.trim() || 'Otros gastos'
      : fila.pagadoA?.trim() || 'Sin destinatario'))];
    return nombres.join(' · ');
  };
  let inicio = 0;
  const gradiente = segmentos.map((segmento, indice) => {
    const fin = inicio + (segmento.monto / total) * 360;
    const tramo = `${COLORES[indice % COLORES.length]} ${inicio}deg ${fin}deg`;
    inicio = fin;
    return tramo;
  }).join(', ');

  return <section className="fin-card fin-gastos-chart" aria-labelledby="fin-gastos-chart-title">
    <div className="fin-card-head-row">
      <div>
        <h2 id="fin-gastos-chart-title">Distribución de gastos</h2>
        <p className="fin-subtexto">Consulta qué categorías concentran el gasto o a quién se pagó.</p>
      </div>
      <div className="fin-pestanas" role="group" aria-label="Agrupar gastos por">
        <button type="button" className={`fin-pestana${agrupacion === 'categoria' ? ' active' : ''}`} aria-pressed={agrupacion === 'categoria'} onClick={() => setAgrupacion('categoria')}>Categoría</button>
        <button type="button" className={`fin-pestana${agrupacion === 'persona' ? ' active' : ''}`} aria-pressed={agrupacion === 'persona'} onClick={() => setAgrupacion('persona')}>Persona o proveedor</button>
      </div>
    </div>
    {segmentos.length ? <>
      <div className="fin-gastos-chart-body">
        <div
          className="fin-gastos-pie"
          role="img"
          aria-label={`Gráfica circular de gastos por ${agrupacion === 'categoria' ? 'categoría' : 'persona o proveedor'}`}
          style={{ background: `conic-gradient(${gradiente})` }}
        >
          <div className="fin-gastos-pie-total">
            <small>Total del rango</small>
            <strong>{quetzal(total)}</strong>
          </div>
        </div>
        <ul className="fin-gastos-leyenda">
          {segmentos.map((segmento, indice) => <li key={segmento.etiqueta}>
            <span className="fin-gastos-color" style={{ backgroundColor: COLORES[indice % COLORES.length] }} aria-hidden="true" />
            <span className="fin-gastos-leyenda-nombre">{segmento.etiqueta}</span>
            <strong>{segmento.porcentaje}%</strong>
            <small>{relacionSegmento(segmento.etiqueta)}</small>
            <small>{quetzal(segmento.monto)}</small>
          </li>)}
        </ul>
      </div>
      <p className="fin-nota-pie">Los recibos pendientes también se cuentan desde la fecha de factura, porque el gasto ya fue registrado.</p>
    </> : <p className="fin-vacio">No hay gastos registrados en este rango.</p>}
  </section>;
}
