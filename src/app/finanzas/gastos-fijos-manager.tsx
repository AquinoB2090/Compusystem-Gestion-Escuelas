'use client';

import { useState, type FormEvent } from 'react';
import { proximoVencimiento, quetzal, type GastoFijoVencible } from '@/lib/finanzasReportes';
import { periodoGastoFijo } from '@/lib/finanzasGastosFijos';
import { type CuentaOpcion } from './registros-manager';

export interface GastoFijoFila extends GastoFijoVencible {
  cuenta: string;
}

export interface GastoFijoRegistroFila {
  id: number;
  gasto_fijo_id: number;
  fecha: string;
  periodo: string;
  monto: number;
  asiento_id: number;
  gasto_descripcion: string;
  periodicidad: string;
}

const CATEGORIAS = ['Luz', 'Agua', 'Internet', 'Comida'] as const;

// Alta, listado y baja lógica de gastos fijos con su próximo vencimiento.
export default function GastosFijosManager({ filas: iniciales, registrosIniciales, cuentas, hoy }: {
  filas: GastoFijoFila[];
  registrosIniciales: GastoFijoRegistroFila[];
  cuentas: CuentaOpcion[];
  hoy: string;
}) {
  const [filas, setFilas] = useState(iniciales);
  const [registros, setRegistros] = useState(registrosIniciales);
  const [formulario, setFormulario] = useState({
    categoria: CATEGORIAS.find((categoria) => !iniciales.some((fila) => fila.descripcion.toLowerCase() === categoria.toLowerCase())) ?? '',
    monto: '',
    dia_pago: '',
    cuenta_id: '',
  });
  const [formularioRegistro, setFormularioRegistro] = useState({
    gasto_fijo_id: String(iniciales.find((fila) => fila.activo && ['mensual', 'diaria'].includes(fila.periodicidad))?.id ?? ''),
    fecha: hoy,
    monto: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const categoriasDisponibles = CATEGORIAS.filter((categoria) =>
    !filas.some((fila) => fila.descripcion.toLowerCase() === categoria.toLowerCase()),
  );

  async function recargar() {
    const [respuestaGastos, respuestaRegistros] = await Promise.all([
      fetch('/api/finanzas/gastos-fijos'),
      fetch('/api/finanzas/gastos-fijos/registros'),
    ]);
    const [cuerpoGastos, cuerpoRegistros] = await Promise.all([
      respuestaGastos.json().catch(() => null),
      respuestaRegistros.json().catch(() => null),
    ]);
    if (!respuestaGastos.ok || !cuerpoGastos) throw new Error(cuerpoGastos?.error || 'No se pudo actualizar el listado.');
    if (!respuestaRegistros.ok || !cuerpoRegistros) throw new Error(cuerpoRegistros?.error || 'No se pudo actualizar el historial.');
    const gastos = (cuerpoGastos.gastos ?? []) as GastoFijoFila[];
    setFilas(gastos);
    setRegistros((cuerpoRegistros.registros ?? []) as GastoFijoRegistroFila[]);
    setFormularioRegistro((actual) => ({
      ...actual,
      gasto_fijo_id: gastos.some((fila) => fila.id === Number(actual.gasto_fijo_id) && fila.activo && ['mensual', 'diaria'].includes(fila.periodicidad))
        ? actual.gasto_fijo_id
        : String(gastos.find((fila) => fila.activo && ['mensual', 'diaria'].includes(fila.periodicidad))?.id ?? ''),
    }));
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
      body: JSON.stringify({
        ...formulario,
        dia_pago: formulario.categoria === 'Comida' ? '1' : formulario.dia_pago,
      }),
    }), 'Gasto fijo registrado.');
    // Ante error conservamos lo escrito para corregir y reintentar sin reingresarlo.
    if (exito) setFormulario({ categoria: '', monto: '', dia_pago: '', cuenta_id: formulario.cuenta_id });
  }

  async function guardarRegistro(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const gasto = filas.find((fila) => String(fila.id) === formularioRegistro.gasto_fijo_id);
    const periodo = gasto ? periodoGastoFijo(gasto.periodicidad, formularioRegistro.fecha) : null;
    if (periodo && registros.some((registro) => registro.gasto_fijo_id === gasto?.id && registro.periodo === periodo)) {
      setError(`Ya existe un registro de ${gasto?.descripcion} para ${gasto?.periodicidad === 'diaria' ? 'ese día' : 'ese mes'}. El asiento contabilizado requiere reversión para corregirse.`);
      setAviso('');
      return;
    }
    const exito = await enviar(() => fetch('/api/finanzas/gastos-fijos/registros', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formularioRegistro),
    }), 'Gasto registrado y contabilizado.');
    if (exito) setFormularioRegistro({ ...formularioRegistro, monto: '' });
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
        <p>Luz, agua e internet se registran por mes; comida se registra con un total diario. El monto de referencia sirve para planificar, el importe real se anota al pagar.</p>
      </div>
    </header>
    <form className="fin-form" onSubmit={guardar}>
      <label>Gasto<select required value={formulario.categoria} onChange={(evento) => setFormulario({ ...formulario, categoria: evento.target.value })}>
        <option value="">Selecciona un gasto</option>
        {categoriasDisponibles.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
      </select></label>
      <label>Monto de referencia (Q)<input required inputMode="decimal" value={formulario.monto} onChange={(evento) => setFormulario({ ...formulario, monto: evento.target.value })} placeholder="0.00" /></label>
      {formulario.categoria !== 'Comida' ? <label>Día de pago<input required inputMode="numeric" min={1} max={31} value={formulario.dia_pago} onChange={(evento) => setFormulario({ ...formulario, dia_pago: evento.target.value })} placeholder="1" /></label> : null}
      <label>Cuenta de gasto<select required value={formulario.cuenta_id} onChange={(evento) => setFormulario({ ...formulario, cuenta_id: evento.target.value })}>
        <option value="">Selecciona una cuenta</option>
        {cuentas.map((cuenta) => <option key={cuenta.id} value={cuenta.id}>{cuenta.codigo} {cuenta.nombre}</option>)}
      </select></label>
      <button className="fin-boton" type="submit" disabled={busy || !categoriasDisponibles.length}>{busy ? 'Guardando…' : 'Registrar gasto fijo'}</button>
    </form>
    {!categoriasDisponibles.length ? <p className="fin-nota-pie">Luz, agua, internet y comida ya están configurados. Puedes reactivar un gasto inactivo desde el listado.</p> : null}
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}
    {filas.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
      <thead><tr><th>Gasto</th><th>Periodicidad</th><th>Día de pago</th><th>Monto de referencia</th><th>Cuenta</th><th>Próximo vencimiento</th><th>Estado</th><th>Acción</th></tr></thead>
      <tbody>{filas.map((fila) => <tr key={fila.id}>
        <td>{fila.descripcion}</td>
        <td>{fila.periodicidad}</td>
        <td className="fin-mono">{fila.periodicidad === 'diaria' ? 'Diario' : fila.dia_pago}</td>
        <td className="fin-mono">{quetzal(fila.monto)}</td>
        <td>{fila.cuenta || 'Sin cuenta'}</td>
        <td className="fin-mono">{fila.activo ? proximoVencimiento(fila, hoy) : 'Inactivo'}</td>
        <td>{fila.activo ? 'Activo' : 'Inactivo'}</td>
        <td><button className="fin-boton-secundario" type="button" disabled={busy} onClick={alternar(fila.id, !fila.activo)}>{fila.activo ? 'Desactivar' : 'Reactivar'}</button></td>
      </tr>)}</tbody>
    </table></div> : <p className="fin-vacio">Todavía no hay gastos fijos registrados.</p>}
    <section className="fin-card">
      <h2>Registrar importe real pagado</h2>
      <p className="fin-nota-pie">Cada factura mensual de luz, agua o internet admite un registro por mes. Comida admite un total diario. Al guardar se genera el asiento contable de gasto contra caja; los asientos no se editan.</p>
      {filas.some((fila) => fila.activo && ['mensual', 'diaria'].includes(fila.periodicidad)) ? <form className="fin-form" onSubmit={guardarRegistro}>
        <label>Gasto<select required value={formularioRegistro.gasto_fijo_id} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, gasto_fijo_id: evento.target.value })}>
          {filas.filter((fila) => fila.activo && ['mensual', 'diaria'].includes(fila.periodicidad)).map((fila) => (
            <option key={fila.id} value={fila.id}>{fila.descripcion} · {fila.periodicidad === 'diaria' ? 'diario' : 'mensual'}</option>
          ))}
        </select></label>
        <label>Fecha<input type="date" required value={formularioRegistro.fecha} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, fecha: evento.target.value })} /></label>
        <label>Importe pagado (Q)<input required inputMode="decimal" value={formularioRegistro.monto} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, monto: evento.target.value })} placeholder="0.00" /></label>
        <button className="fin-boton" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Registrar y contabilizar'}</button>
      </form> : <p className="fin-vacio">Registra primero un gasto mensual o diario para anotar sus pagos.</p>}
      {registros.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
        <thead><tr><th>Fecha</th><th>Gasto</th><th>Importe pagado</th><th>Asiento</th></tr></thead>
        <tbody>{registros.map((registro) => <tr key={registro.id}>
          <td className="fin-mono">{registro.fecha}</td>
          <td>{registro.gasto_descripcion}</td>
          <td className="fin-mono">{quetzal(registro.monto)}</td>
          <td className="fin-mono">#{registro.asiento_id}</td>
        </tr>)}</tbody>
      </table></div> : <p className="fin-vacio">Todavía no hay importes reales registrados.</p>}
    </section>
    <p className="fin-nota-pie">El monto de referencia no se contabiliza. Solo el importe real pagado genera partidas en el Libro Diario y el Libro Mayor.</p>
  </div>;
}
