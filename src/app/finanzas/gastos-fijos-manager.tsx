'use client';

import { useState, type FormEvent } from 'react';
import { proximoVencimiento, quetzal, type GastoFijoVencible } from '@/lib/finanzasReportes';
import { type CuentaOpcion } from './registros-manager';

export interface GastoFijoFila extends GastoFijoVencible {
  cuenta: string;
}

const PERIODICIDADES = ['semanal', 'quincenal', 'mensual', 'anual'] as const;

// Alta, listado y baja lógica de gastos fijos con su próximo vencimiento.
export default function GastosFijosManager({ filas: iniciales, cuentas, hoy }: { filas: GastoFijoFila[]; cuentas: CuentaOpcion[]; hoy: string }) {
  const [filas, setFilas] = useState(iniciales);
  const [formulario, setFormulario] = useState({ descripcion: '', periodicidad: 'mensual', monto: '', dia_pago: '', cuenta_id: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  async function recargar() {
    const respuesta = await fetch('/api/finanzas/gastos-fijos');
    const cuerpo = await respuesta.json().catch(() => null);
    if (!respuesta.ok || !cuerpo) throw new Error(cuerpo?.error || 'No se pudo actualizar el listado.');
    setFilas((cuerpo.gastos ?? []) as GastoFijoFila[]);
  }

  async function enviar(accion: () => Promise<Response>, exito: string): Promise<boolean> {
    setBusy(true);
    setError('');
    setAviso('');
    try {
      const respuesta = await accion();
      const cuerpo = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(cuerpo?.error || 'No se pudo guardar el gasto fijo.');
      setAviso(exito);
      await recargar();
      return true;
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo guardar el gasto fijo.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const exito = await enviar(() => fetch('/api/finanzas/gastos-fijos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formulario),
    }), 'Gasto fijo registrado.');
    // Ante error conservamos lo escrito para corregir y reintentar sin reingresarlo.
    if (exito) setFormulario({ descripcion: '', periodicidad: formulario.periodicidad, monto: '', dia_pago: '', cuenta_id: formulario.cuenta_id });
  }

  function alternar(id: number, activo: boolean) {
    return () => enviar(() => fetch('/api/finanzas/gastos-fijos', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, activo }),
    }), activo ? 'Gasto fijo reactivado.' : 'Gasto fijo desactivado.');
  }

  return <div className="fin-seccion">
    <header className="fin-heading">
      <div>
        <span className="fin-eyebrow">MÓDULO FINANZAS</span>
        <h1>Gastos fijos</h1>
        <p>Compromisos periódicos del negocio. El listado muestra el próximo vencimiento según la periodicidad y el día de pago.</p>
      </div>
    </header>
    <form className="fin-form" onSubmit={guardar}>
      <label>Descripción<input required maxLength={300} value={formulario.descripcion} onChange={(evento) => setFormulario({ ...formulario, descripcion: evento.target.value })} placeholder="Alquiler del local" /></label>
      <label>Periodicidad<select required value={formulario.periodicidad} onChange={(evento) => setFormulario({ ...formulario, periodicidad: evento.target.value })}>
        {PERIODICIDADES.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
      </select></label>
      <label>Monto (Q)<input required inputMode="decimal" value={formulario.monto} onChange={(evento) => setFormulario({ ...formulario, monto: evento.target.value })} placeholder="0.00" /></label>
      <label>Día de pago<input required inputMode="numeric" min={1} max={31} value={formulario.dia_pago} onChange={(evento) => setFormulario({ ...formulario, dia_pago: evento.target.value })} placeholder="1" /></label>
      <label>Cuenta de gasto<select required value={formulario.cuenta_id} onChange={(evento) => setFormulario({ ...formulario, cuenta_id: evento.target.value })}>
        <option value="">Selecciona una cuenta</option>
        {cuentas.map((cuenta) => <option key={cuenta.id} value={cuenta.id}>{cuenta.codigo} {cuenta.nombre}</option>)}
      </select></label>
      <button className="fin-boton" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Registrar gasto fijo'}</button>
    </form>
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}
    {filas.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
      <thead><tr><th>Descripción</th><th>Periodicidad</th><th>Día</th><th>Monto</th><th>Cuenta</th><th>Próximo vencimiento</th><th>Estado</th><th>Acción</th></tr></thead>
      <tbody>{filas.map((fila) => <tr key={fila.id}>
        <td>{fila.descripcion}</td>
        <td>{fila.periodicidad}</td>
        <td className="fin-mono">{fila.dia_pago}</td>
        <td className="fin-mono">{quetzal(fila.monto)}</td>
        <td>{fila.cuenta || 'Sin cuenta'}</td>
        <td className="fin-mono">{fila.activo ? proximoVencimiento(fila, hoy) : 'Inactivo'}</td>
        <td>{fila.activo ? 'Activo' : 'Inactivo'}</td>
        <td><button className="fin-boton-secundario" type="button" disabled={busy} onClick={alternar(fila.id, !fila.activo)}>{fila.activo ? 'Desactivar' : 'Reactivar'}</button></td>
      </tr>)}</tbody>
    </table></div> : <p className="fin-vacio">Todavía no hay gastos fijos registrados.</p>}
    <p className="fin-nota-pie">Los gastos fijos son compromisos de pago y no generan asiento por sí solos. El pago se registra en gastos esperados o con su asiento manual correspondiente.</p>
  </div>;
}
