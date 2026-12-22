'use client';

import { useState, type FormEvent } from 'react';
import { quetzal } from '@/lib/finanzasReportes';
import {
  CATEGORIAS_GASTOS_FIJOS,
  periodicidadCategoriaGasto,
  periodoGastoFijo,
  requiereConsumoCategoriaGasto,
  requiereUbicacionCategoriaGasto,
  type CategoriaGastoFijo,
} from '@/lib/finanzasGastosFijos';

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
  consumo: number | null;
  ubicacion: string | null;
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
    consumo: '',
    ubicacion: '',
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
    if (requiereConsumoCategoriaGasto(formularioRegistro.categoria)
      && (!Number.isFinite(Number(formularioRegistro.consumo)) || Number(formularioRegistro.consumo) <= 0)) {
      setError('Ingresa el consumo positivo del recibo.');
      setAviso('');
      return;
    }
    if (requiereUbicacionCategoriaGasto(formularioRegistro.categoria) && !formularioRegistro.ubicacion.trim()) {
      setError('Ingresa la ubicación del servicio.');
      setAviso('');
      return;
    }
    const exito = await enviar(() => fetch('/api/finanzas/gastos-fijos/registros', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...formularioRegistro,
        consumo: requiereConsumoCategoriaGasto(formularioRegistro.categoria) ? formularioRegistro.consumo : null,
        ubicacion: requiereUbicacionCategoriaGasto(formularioRegistro.categoria) ? formularioRegistro.ubicacion.trim() : null,
        fecha: hoy,
        fecha_pago: formularioRegistro.estado === 'pagado' ? hoy : null,
      }),
    }), formularioRegistro.estado === 'pagado'
      ? 'Recibo registrado y pagado.'
      : 'Recibo registrado como pendiente y contabilizado contra cuentas por pagar.');
    if (exito) setFormularioRegistro({ ...formularioRegistro, monto: '', consumo: '', ubicacion: '' });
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
        <p>Ingresa el monto y el estado de pago. Para luz y agua registra también consumo y ubicación; para internet, la ubicación. La fecha se completa automáticamente.</p>
      </div>
    </header>
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}
    <section className="fin-card">
      <h2>Registrar recibo</h2>
      <form className="fin-form" onSubmit={guardarRegistro}>
        <label>Tipo de recibo<select required value={formularioRegistro.categoria} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, categoria: evento.target.value as CategoriaGastoFijo, consumo: '', ubicacion: '' })}>
          {CATEGORIAS_GASTOS_FIJOS.map((categoria) => <option key={categoria} value={categoria}>{categoria}</option>)}
        </select></label>
        <label>Importe del recibo (Q)<input required inputMode="decimal" value={formularioRegistro.monto} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, monto: evento.target.value })} placeholder="0.00" /></label>
        {requiereConsumoCategoriaGasto(formularioRegistro.categoria) ? <label>Consumo ({formularioRegistro.categoria === 'Luz' ? 'kWh' : 'm³'})<input required type="number" min="0.001" step="0.001" value={formularioRegistro.consumo} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, consumo: evento.target.value })} placeholder="0" /></label> : null}
        {requiereUbicacionCategoriaGasto(formularioRegistro.categoria) ? <label>Ubicación del servicio<input required maxLength={250} value={formularioRegistro.ubicacion} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, ubicacion: evento.target.value })} placeholder="Dirección o sede" /></label> : null}
        <label>Estado<select required value={formularioRegistro.estado} onChange={(evento) => setFormularioRegistro({ ...formularioRegistro, estado: evento.target.value as 'pendiente' | 'pagado' })}>
          <option value="pagado">Pagado</option>
          <option value="pendiente">Pendiente</option>
        </select></label>
        <button className="fin-boton" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Registrar recibo'}</button>
      </form>
      {registros.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
        <thead><tr><th>Fecha</th><th>Recibo</th><th>Consumo</th><th>Ubicación</th><th>Importe</th><th>Estado</th><th>Acción</th></tr></thead>
        <tbody>{registros.map((registro) => <tr key={registro.id}>
          <td className="fin-mono">{registro.fecha}</td>
          <td>{registro.gasto_descripcion}</td>
          <td>{registro.consumo === null ? '—' : `${registro.consumo.toLocaleString('es-GT', { maximumFractionDigits: 3 })} ${registro.gasto_descripcion === 'Luz' ? 'kWh' : 'm³'}`}</td>
          <td>{registro.ubicacion || '—'}</td>
          <td className="fin-mono">{quetzal(registro.monto)}</td>
          <td>{registro.estado === 'pagado' ? 'Pagado' : 'Pendiente de pago'}</td>
          <td>{registro.estado === 'pendiente' ? <button className="fin-boton-secundario" type="button" disabled={busy} onClick={pagarPendiente(registro.id)}>Marcar pagado</button> : '—'}</td>
        </tr>)}</tbody>
      </table></div> : <p className="fin-vacio">Todavía no hay importes reales registrados.</p>}
      <p className="fin-nota-pie">El gasto se registra al ingresar el recibo. Si queda pendiente, usa “Marcar pagado” cuando lo liquides.</p>
    </section>
  </div>;
}
