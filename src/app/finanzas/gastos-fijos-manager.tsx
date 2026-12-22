'use client';

import { useState, type FormEvent } from 'react';
import { quetzal } from '@/lib/finanzasReportes';
import { CATEGORIAS_GASTOS_FIJOS, periodicidadCategoriaGasto, periodoGastoFijo, type CategoriaGastoFijo } from '@/lib/finanzasGastosFijos';

export interface GastoFijoRegistroFila {
  id: number;
  gasto_fijo_id: number;
  fecha: string;
  periodo: string;
  monto: number;
  asiento_id: number;
  estado: 'pendiente' | 'pagado';
  fecha_pago: string | null;
  asiento_pago_id: number | null;
  pagado_a: string | null;
  gasto_descripcion: string;
  periodicidad: string;
}

export default function GastosFijosManager({ registrosIniciales, hoy }: {
  registrosIniciales: GastoFijoRegistroFila[];
  hoy: string;
}) {
  const [registros, setRegistros] = useState(registrosIniciales);
  const [formularioRegistro, setFormularioRegistro] = useState({
    categoria: 'Luz' as CategoriaGastoFijo,
    monto: '',
    estado: 'pendiente' as 'pendiente' | 'pagado',
    pagado_a: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  async function recargar() {
    const respuestaRegistros = await fetch('/api/finanzas/gastos-fijos/registros');
    const cuerpoRegistros = await respuestaRegistros.json().catch(() => null);
    if (!respuestaRegistros.ok || !cuerpoRegistros) throw new Error(cuerpoRegistros?.error || 'No se pudo actualizar el historial.');
    const registrosActualizados = (cuerpoRegistros.registros ?? []) as GastoFijoRegistroFila[];
    setRegistros(registrosActualizados);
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

  async function guardarRegistro(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const periodicidad = periodicidadCategoriaGasto(formularioRegistro.categoria);
    if (!periodicidad) {
      setError('Selecciona un tipo de recibo válido.');
      setAviso('');
      return;
    }
    const periodo = periodoGastoFijo(periodicidad, hoy);
    if (periodo && registros.some((registro) => registro.gasto_descripcion.toLowerCase() === formularioRegistro.categoria.toLowerCase() && registro.periodo === periodo)) {
      setError(`Ya existe un recibo de ${formularioRegistro.categoria} para ${periodicidad === 'diaria' ? 'hoy' : 'este mes'}.`);
      setAviso('');
      return;
    }
    const exito = await enviar(() => fetch('/api/finanzas/gastos-fijos/registros', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...formularioRegistro,
        fecha: hoy,
        fecha_pago: formularioRegistro.estado === 'pagado' ? hoy : null,
      }),
    }), formularioRegistro.estado === 'pagado'
      ? 'Recibo registrado y pagado.'
      : 'Recibo registrado como pendiente y contabilizado contra cuentas por pagar.');
    if (exito) setFormularioRegistro({ ...formularioRegistro, monto: '', pagado_a: '' });
  }

  function pagarPendiente(id: number) {
    return () => enviar(() => fetch('/api/finanzas/gastos-fijos/registros', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        fecha_pago: hoy,
      }),
    }), 'Pago registrado; se canceló la cuenta por pagar contra caja.');
  }

  return <div className="fin-seccion">
    <header className="fin-heading">
      <div>
        <span className="fin-eyebrow">MÓDULO FINANZAS</span>
        <h1>Recibos</h1>
        <p>Ingresa el monto del recibo, indica si ya lo pagaste y, si quieres, a quién. La fecha se completa automáticamente.</p>
      </div>
    </header>
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}
    <section className="fin-card">
      <h2>Registrar recibo</h2>
      <form className="fin-form" onSubmit={guardarRegistro}>
        <label>Tipo de recibo<select required value={formularioRegistro.categoria} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, categoria: evento.target.value as CategoriaGastoFijo })}>
          {CATEGORIAS_GASTOS_FIJOS.map((categoria) => <option key={categoria} value={categoria}>{categoria}</option>)}
        </select></label>
        <label>Importe del recibo (Q)<input required inputMode="decimal" value={formularioRegistro.monto} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, monto: evento.target.value })} placeholder="0.00" /></label>
        <label>Estado<select required value={formularioRegistro.estado} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, estado: evento.target.value as 'pendiente' | 'pagado' })}>
          <option value="pagado">Pagado</option>
          <option value="pendiente">Pendiente</option>
        </select></label>
        <label>Persona o proveedor (opcional)<input maxLength={150} value={formularioRegistro.pagado_a} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, pagado_a: evento.target.value })} placeholder="¿A quién se pagó?" /></label>
        <button className="fin-boton" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Registrar recibo'}</button>
      </form>
      {registros.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
        <thead><tr><th>Fecha</th><th>Recibo</th><th>Importe</th><th>Pagado a</th><th>Estado</th><th>Acción</th></tr></thead>
        <tbody>{registros.map((registro) => <tr key={registro.id}>
          <td className="fin-mono">{registro.fecha}</td>
          <td>{registro.gasto_descripcion}</td>
          <td className="fin-mono">{quetzal(registro.monto)}</td>
          <td>{registro.pagado_a || '—'}</td>
          <td>{registro.estado === 'pagado' ? 'Pagado' : 'Pendiente de pago'}</td>
          <td>{registro.estado === 'pendiente' ? <button className="fin-boton-secundario" type="button" disabled={busy} onClick={pagarPendiente(registro.id)}>Marcar pagado</button> : '—'}</td>
        </tr>)}</tbody>
      </table></div> : <p className="fin-vacio">Todavía no hay importes reales registrados.</p>}
      <p className="fin-nota-pie">El gasto se registra al ingresar el recibo. Si queda pendiente, usa “Marcar pagado” cuando lo liquides.</p>
    </section>
  </div>;
}
