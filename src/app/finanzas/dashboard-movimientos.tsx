'use client';

import { useMemo, useState } from 'react';
import { quetzal } from '@/lib/finanzasReportes';

export type ModuloMovimiento = 'instalacion' | 'clientes' | 'escuelas' | 'libreria' | 'manual';
export type EstadoLibroMovimiento = 'contabilizado' | 'pendiente' | 'operativo' | 'anulado';

export interface FilaMovimientoDashboard {
  clave: string;
  fechaOrden: string;
  fecha: string;
  modulo: ModuloMovimiento;
  moduloEtiqueta: string;
  registro: string;
  detalle: string;
  estadoOrigen: string;
  monto: number;
  invertido: number | null;
  descuento: number | null;
  ganancia: number | null;
  estadoLibro: EstadoLibroMovimiento;
  asientoId: number | null;
  asientoCostoId?: number | null;
}

const MODULOS_FILTRO: Array<{ clave: 'todos' | ModuloMovimiento; etiqueta: string }> = [
  { clave: 'todos', etiqueta: 'Todos' },
  { clave: 'instalacion', etiqueta: 'Instalaciones' },
  { clave: 'clientes', etiqueta: 'Clientes' },
  { clave: 'escuelas', etiqueta: 'Escuelas' },
  { clave: 'libreria', etiqueta: 'Librería' },
  { clave: 'manual', etiqueta: 'Manual' },
];

const ESTADOS_FILTRO: Array<{ clave: 'todos' | EstadoLibroMovimiento; etiqueta: string }> = [
  { clave: 'todos', etiqueta: 'Todos' },
  { clave: 'contabilizado', etiqueta: 'Contabilizados' },
  { clave: 'pendiente', etiqueta: 'Pendientes' },
  { clave: 'operativo', etiqueta: 'Operativos' },
  { clave: 'anulado', etiqueta: 'Anulados' },
];

export default function DashboardMovimientos({ filas }: { filas: FilaMovimientoDashboard[] }) {
  const [modulo, setModulo] = useState<'todos' | ModuloMovimiento>('todos');
  const [estado, setEstado] = useState<'todos' | EstadoLibroMovimiento>('todos');
  const [busqueda, setBusqueda] = useState('');

  const conteosModulo = useMemo(() => {
    const mapa = new Map<string, number>();
    mapa.set('todos', filas.length);
    for (const fila of filas) mapa.set(fila.modulo, (mapa.get(fila.modulo) ?? 0) + 1);
    return mapa;
  }, [filas]);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLocaleLowerCase('es-GT');
    return filas.filter((fila) => {
      if (modulo !== 'todos' && fila.modulo !== modulo) return false;
      if (estado !== 'todos' && fila.estadoLibro !== estado) return false;
      if (q) {
        const texto = `${fila.registro} ${fila.detalle} ${fila.moduloEtiqueta} ${fila.estadoOrigen}`.toLocaleLowerCase('es-GT');
        if (!texto.includes(q)) return false;
      }
      return true;
    });
  }, [filas, modulo, estado, busqueda]);

  const totales = useMemo(() => filtradas.reduce((acc, fila) => {
    if (fila.estadoLibro !== 'anulado') {
      acc.monto += fila.monto;
      acc.invertido += fila.invertido ?? 0;
      acc.descuento += fila.descuento ?? 0;
      acc.ganancia += fila.ganancia ?? 0;
    }
    return acc;
  }, { monto: 0, invertido: 0, descuento: 0, ganancia: 0 }), [filtradas]);

  function badgeLibro(fila: FilaMovimientoDashboard) {
    if (fila.estadoLibro === 'contabilizado') {
      const ids = [fila.asientoId ? `#${fila.asientoId}` : null, fila.asientoCostoId ? `C#${fila.asientoCostoId}` : null].filter(Boolean).join(' · ');
      return <span className="fin-pill fin-pill-ok">Contabilizado {ids}</span>;
    }
    if (fila.estadoLibro === 'pendiente') {
      return <span className="fin-pill fin-pill-warn">Pendiente</span>;
    }
    if (fila.estadoLibro === 'anulado') {
      return <span className="fin-pill fin-pill-danger">Anulado</span>;
    }
    return <span className="fin-pill fin-pill-neutral">Operativo</span>;
  }

  return (
    <section className="fin-card fin-movimientos-card" aria-label="Movimientos del periodo">
      <div className="fin-mov-header">
        <div>
          <h2>Detalle de movimientos</h2>
          <p className="fin-subtexto">Todos los registros del rango seleccionado y su estado real frente al Libro Mayor.</p>
        </div>
        <div className="fin-mov-search">
          <input
            type="search"
            value={busqueda}
            onChange={(evento) => setBusqueda(evento.target.value)}
            placeholder="Buscar orden, cliente o detalle…"
            aria-label="Buscar movimientos"
          />
        </div>
      </div>

      <div className="fin-mov-filtros">
        <div className="fin-pestanas" role="tablist" aria-label="Filtrar por módulo">
          {MODULOS_FILTRO.map((opcion) => (
            <button
              key={opcion.clave}
              type="button"
              role="tab"
              aria-selected={modulo === opcion.clave}
              className={`fin-pestana${modulo === opcion.clave ? ' active' : ''}`}
              onClick={() => setModulo(opcion.clave)}
            >
              {opcion.etiqueta} <small className="fin-chip-count">{conteosModulo.get(opcion.clave) ?? 0}</small>
            </button>
          ))}
        </div>

        <label className="fin-mov-estado-select">
          <span>Estado contable</span>
          <select value={estado} onChange={(evento) => setEstado(evento.target.value as 'todos' | EstadoLibroMovimiento)}>
            {ESTADOS_FILTRO.map((opcion) => (
              <option key={opcion.clave} value={opcion.clave}>{opcion.etiqueta}</option>
            ))}
          </select>
        </label>
      </div>

      {filtradas.length ? (
        <div className="fin-tabla-wrap">
          <table className="fin-tabla">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Módulo</th>
                <th>Registro y detalle</th>
                <th className="fin-num">Monto / Cobro</th>
                <th className="fin-num">Invertido</th>
                <th className="fin-num">Desc. factura</th>
                <th className="fin-num">Ganancia</th>
                <th>Libro Mayor</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map((fila) => (
                <tr key={fila.clave}>
                  <td className="fin-mono">{fila.fecha}</td>
                  <td>
                    <span className={`fin-mod-badge fin-mod-${fila.modulo}`}>{fila.moduloEtiqueta}</span>
                  </td>
                  <td>
                    <strong>{fila.registro}</strong>
                    <div className="fin-cell-sub">{fila.detalle}</div>
                  </td>
                  <td className="fin-mono fin-num"><strong>{quetzal(fila.monto)}</strong></td>
                  <td className="fin-mono fin-num">{fila.invertido === null ? '—' : quetzal(fila.invertido)}</td>
                  <td className="fin-mono fin-num">{fila.descuento === null || fila.descuento === 0 ? '—' : quetzal(fila.descuento)}</td>
                  <td className="fin-mono fin-num">{fila.ganancia === null ? '—' : quetzal(fila.ganancia)}</td>
                  <td>{badgeLibro(fila)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>Total visible ({filtradas.length} registros sin anulados)</td>
                <td className="fin-mono fin-num">{quetzal(totales.monto)}</td>
                <td className="fin-mono fin-num">{quetzal(totales.invertido)}</td>
                <td className="fin-mono fin-num">{quetzal(totales.descuento)}</td>
                <td className="fin-mono fin-num">{quetzal(totales.ganancia)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <p className="fin-vacio">
          {filas.length === 0
            ? 'No hay movimientos registrados para este periodo. Prueba con otro rango o con "Histórico".'
            : 'Ningún movimiento coincide con los filtros actuales.'}
        </p>
      )}
    </section>
  );
}
