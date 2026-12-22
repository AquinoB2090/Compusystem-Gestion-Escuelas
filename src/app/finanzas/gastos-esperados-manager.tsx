'use client';

import { useState, type FormEvent } from 'react';
import { compararGastosEsperados, quetzal, type GastoEsperadoFila } from '@/lib/finanzasReportes';
import { type CuentaOpcion } from './registros-manager';

export interface GastoEsperadoVista extends GastoEsperadoFila {
  cuenta: string;
  asiento_id: number | null;
}

const ESTADOS: Record<string, string> = { pendiente: 'Pendiente', pagado: 'Pagado', cancelado: 'Cancelado' };

// Presupuesto contra real: alta de gastos esperados y marcado de pago con asiento.
export default function GastosEsperadosManager({ filas: iniciales, cuentas, hoy }: { filas: GastoEsperadoVista[]; cuentas: CuentaOpcion[]; hoy: string }) {
  const [filas, setFilas] = useState(iniciales);
  const [formulario, setFormulario] = useState({ fecha_estimada: hoy, descripcion: '', monto: '', cuenta_id: '' });
  const [montoReal, setMontoReal] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  async function recargar() {
    const respuesta = await fetch('/api/finanzas/gastos-esperados');
    const cuerpo = await respuesta.json().catch(() => null);
    if (!respuesta.ok || !cuerpo) throw new Error(cuerpo?.error || 'No se pudo actualizar el listado.');
    setFilas((cuerpo.gastos ?? []) as GastoEsperadoVista[]);
  }

  async function enviar(accion: () => Promise<Response>, exito: string): Promise<boolean> {
    setBusy(true);
    setError('');
    setAviso('');
    try {
      const respuesta = await accion();
      const cuerpo = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(cuerpo?.error || 'No se pudo guardar el gasto esperado.');
      setAviso(exito);
      await recargar();
      return true;
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo guardar el gasto esperado.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const exito = await enviar(() => fetch('/api/finanzas/gastos-esperados', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formulario),
    }), 'Gasto esperado registrado.');
    // Ante error conservamos lo escrito para corregir y reintentar sin reingresarlo.
    if (exito) setFormulario({ fecha_estimada: formulario.fecha_estimada, descripcion: '', monto: '', cuenta_id: formulario.cuenta_id });
  }

  function cambiarEstado(id: number, estado: string) {
    return () => enviar(() => fetch('/api/finanzas/gastos-esperados', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, estado, monto_real: montoReal[id] ?? undefined }),
    }), estado === 'pagado' ? 'Pago contabilizado.' : 'Estado actualizado.');
  }

  const comparacion = compararGastosEsperados(filas);

  return <div className="fin-seccion">
    <header className="fin-heading">
      <div>
        <span className="fin-eyebrow">MÓDULO FINANZAS</span>
        <h1>Gastos esperados</h1>
        <p>Presupuesto contra real: registra la fecha estimada, el monto presupuestado y su estado. Marcar el pago genera el asiento contable.</p>
      </div>
      <span className="fin-rango">Presupuesto {quetzal(comparacion.presupuesto)} · Real {quetzal(comparacion.real)}</span>
    </header>
    <form className="fin-form" onSubmit={guardar}>
      <label>Fecha estimada<input type="date" required value={formulario.fecha_estimada} onChange={(evento) => setFormulario({ ...formulario, fecha_estimada: evento.target.value })} /></label>
      <label>Descripción<input required maxLength={500} value={formulario.descripcion} onChange={(evento) => setFormulario({ ...formulario, descripcion: evento.target.value })} placeholder="Energía eléctrica de febrero" /></label>
      <label>Monto presupuestado (Q)<input required inputMode="decimal" value={formulario.monto} onChange={(evento) => setFormulario({ ...formulario, monto: evento.target.value })} placeholder="0.00" /></label>
      <label>Cuenta de gasto<select required value={formulario.cuenta_id} onChange={(evento) => setFormulario({ ...formulario, cuenta_id: evento.target.value })}>
        <option value="">Selecciona una cuenta</option>
        {cuentas.map((cuenta) => <option key={cuenta.id} value={cuenta.id}>{cuenta.codigo} {cuenta.nombre}</option>)}
      </select></label>
      <button className="fin-boton" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Registrar gasto esperado'}</button>
    </form>
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}
    {filas.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
      <thead><tr><th>Fecha estimada</th><th>Descripción</th><th>Cuenta</th><th>Presupuesto</th><th>Real</th><th>Diferencia</th><th>Estado</th><th>Acciones</th></tr></thead>
      <tbody>{filas.map((fila) => { const comparada = comparacion.filas.find((candidata) => candidata.id === fila.id); return <tr key={fila.id}>
        <td className="fin-mono">{fila.fecha_estimada}</td>
        <td>{fila.descripcion}</td>
        <td>{fila.cuenta || 'Sin cuenta'}</td>
        <td className="fin-mono">{quetzal(fila.monto)}</td>
        <td className="fin-mono">{fila.estado === 'pagado' ? quetzal(comparada?.real ?? 0) : '—'}</td>
        <td className="fin-mono">{fila.estado === 'pagado' ? quetzal(comparada?.diferencia ?? 0) : '—'}</td>
        <td>{ESTADOS[fila.estado] ?? fila.estado}{fila.asiento_id ? ` (#${fila.asiento_id})` : ''}</td>
        <td className="fin-acciones">
          {fila.estado === 'pendiente' ? <>
            <input className="fin-input-real" inputMode="decimal" placeholder="Real (opcional)" value={montoReal[fila.id] ?? ''} onChange={(evento) => setMontoReal({ ...montoReal, [fila.id]: evento.target.value })} />
            <button className="fin-boton-secundario" type="button" disabled={busy} onClick={cambiarEstado(fila.id, 'pagado')}>Marcar pagado</button>
            <button className="fin-boton-secundario" type="button" disabled={busy} onClick={cambiarEstado(fila.id, 'cancelado')}>Cancelar</button>
          </> : null}
          {fila.estado === 'cancelado' ? <button className="fin-boton-secundario" type="button" disabled={busy} onClick={cambiarEstado(fila.id, 'pendiente')}>Reactivar</button> : null}
        </td>
      </tr>; })}</tbody>
      <tfoot><tr><td colSpan={3}>Totales</td><td className="fin-mono">{quetzal(comparacion.presupuesto)}</td><td className="fin-mono">{quetzal(comparacion.real)}</td><td className="fin-mono">{quetzal(comparacion.diferencia)}</td><td colSpan={2}></td></tr></tfoot>
    </table></div> : <p className="fin-vacio">Todavía no hay gastos esperados registrados.</p>}
    <p className="fin-nota-pie">El monto real proviene de las partidas del asiento pagado. Un gasto pagado solo se corrige con reversión contable.</p>
  </div>;
}
