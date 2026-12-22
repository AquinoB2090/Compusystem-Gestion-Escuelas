'use client';

import { useState, type FormEvent } from 'react';
import { quetzal } from '@/lib/finanzasReportes';

export interface RegistroFila {
  id: number;
  fecha: string;
  descripcion: string;
  pagado_a?: string | null;
  monto: number | string;
  asiento_id: number | null;
  cuenta: string;
}

export interface CuentaOpcion {
  id: number;
  codigo: string;
  nombre: string;
}

// Alta y listado de registros manuales (otros ingresos o costos) con asiento trazable.
export default function RegistrosManager({
  titulo, descripcion, endpoint, claveLista, columnas, filas: iniciales, cuentas, hoy, etiquetaCuenta,
  permitirDestinatario = false,
}: {
  titulo: string;
  descripcion: string;
  endpoint: string;
  claveLista: 'ingresos' | 'costos';
  columnas: { fecha: string; monto: string };
  filas: RegistroFila[];
  cuentas: CuentaOpcion[];
  hoy: string;
  etiquetaCuenta: string;
  permitirDestinatario?: boolean;
}) {
  const [filas, setFilas] = useState(iniciales);
  const [formulario, setFormulario] = useState({ fecha: hoy, descripcion: '', pagado_a: '', monto: '', cuenta_id: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  async function recargar() {
    const respuesta = await fetch(endpoint);
    const cuerpo = await respuesta.json().catch(() => null);
    if (!respuesta.ok || !cuerpo) throw new Error(cuerpo?.error || 'No se pudo actualizar el listado.');
    setFilas((cuerpo[claveLista] ?? []) as RegistroFila[]);
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setBusy(true);
    setError('');
    setAviso('');
    try {
      const respuesta = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(permitirDestinatario ? formulario : {
          fecha: formulario.fecha,
          descripcion: formulario.descripcion,
          monto: formulario.monto,
          cuenta_id: formulario.cuenta_id,
        }),
      });
      const cuerpo = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(cuerpo?.error || 'No se pudo registrar el movimiento.');
      setAviso(`Registro guardado y contabilizado con el asiento ${cuerpo.asiento_id}.`);
      setFormulario({ fecha: formulario.fecha, descripcion: '', pagado_a: '', monto: '', cuenta_id: formulario.cuenta_id });
      await recargar();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo registrar el movimiento.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="fin-seccion">
    <header className="fin-heading">
      <div>
        <span className="fin-eyebrow">MÓDULO FINANZAS</span>
        <h1>{titulo}</h1>
        <p>{descripcion}</p>
      </div>
    </header>
    <form className="fin-form" onSubmit={guardar}>
      <label>{columnas.fecha}<input type="date" required value={formulario.fecha} onChange={(evento) => setFormulario({ ...formulario, fecha: evento.target.value })} /></label>
      <label>Descripción<input required maxLength={500} value={formulario.descripcion} onChange={(evento) => setFormulario({ ...formulario, descripcion: evento.target.value })} placeholder="Descripción del movimiento" /></label>
      {permitirDestinatario ? <label>Persona o proveedor<input maxLength={150} value={formulario.pagado_a} onChange={(evento) => setFormulario({ ...formulario, pagado_a: evento.target.value })} placeholder="¿A quién se pagó?" /></label> : null}
      <label>Monto (Q)<input required inputMode="decimal" value={formulario.monto} onChange={(evento) => setFormulario({ ...formulario, monto: evento.target.value })} placeholder="0.00" /></label>
      <label>{etiquetaCuenta}<select required value={formulario.cuenta_id} onChange={(evento) => setFormulario({ ...formulario, cuenta_id: evento.target.value })}>
        <option value="">Selecciona una cuenta</option>
        {cuentas.map((cuenta) => <option key={cuenta.id} value={cuenta.id}>{cuenta.codigo} {cuenta.nombre}</option>)}
      </select></label>
      <button className="fin-boton" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Registrar y contabilizar'}</button>
    </form>
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}
    {filas.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
      <thead><tr><th>{columnas.fecha}</th><th>Descripción</th>{permitirDestinatario ? <th>Pagado a</th> : null}<th>{columnas.monto}</th><th>Cuenta</th><th>Asiento</th></tr></thead>
      <tbody>{filas.map((fila) => <tr key={fila.id}>
        <td className="fin-mono">{fila.fecha}</td>
        <td>{fila.descripcion}</td>
        {permitirDestinatario ? <td>{fila.pagado_a || '—'}</td> : null}
        <td className="fin-mono">{quetzal(fila.monto)}</td>
        <td>{fila.cuenta || 'Sin cuenta'}</td>
        <td className="fin-mono">{fila.asiento_id ? `#${fila.asiento_id}` : 'Pendiente de contabilizar'}</td>
      </tr>)}</tbody>
    </table></div> : <p className="fin-vacio">Todavía no hay movimientos registrados en esta sección.</p>}
    <p className="fin-nota-pie">Cada alta genera un asiento manual inmutable ligado a caja (1.01). Para corregir un registro usa la reversión contable, nunca una edición directa.</p>
  </div>;
}
