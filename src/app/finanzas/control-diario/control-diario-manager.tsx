'use client'
import React, { useState, useEffect } from 'react';
import { quetzal } from '@/lib/finanzasReportes';

interface Registro {
  fecha: string;
  estado: 'abierto' | 'cerrado';
  saldo_inicial: number;
  ingresos: number;
  egresos: number;
  saldo_esperado: number;
  saldo_contado: number | null;
  diferencia: number | null;
}

interface TotalesVivos {
  ingresos: number;
  egresos: number;
}

interface ControlDiarioData {
  registro: Registro | null;
  totales_vivos: TotalesVivos;
}

interface ControlDiarioManagerProps {
  hoy: string;
}

async function errorDeRespuesta(response: Response, fallback: string): Promise<string> {
  try {
    const body: { error?: unknown; message?: unknown } = await response.json();
    if (typeof body.error === 'string') return body.error;
    if (typeof body.message === 'string') return body.message;
  } catch {
    // La respuesta puede no incluir JSON.
  }
  return fallback;
}

const ControlDiarioManager: React.FC<ControlDiarioManagerProps> = ({ hoy }) => {
  const [fecha, setFecha] = useState(hoy);
  const [data, setData] = useState<ControlDiarioData | null>(null);
  const [saldoInicialInput, setSaldoInicialInput] = useState<string>('');
  const [saldoContadoInput, setSaldoContadoInput] = useState<string>('');
  const [observaciones, setObservaciones] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchData = async (date: string) => {
    setLoading(true);
    setError(null);
    setData(null);
    try {
      const response = await fetch(`/api/finanzas/control-diario?fecha=${date}`);
      if (!response.ok) {
        let apiError: string | null = null;
        try {
          const errorData = await response.json();
          if (typeof errorData.error === 'string') {
            apiError = errorData.error;
          }
        } catch {
          // Ignore JSON parsing errors
        }
        throw new Error(apiError || `Error HTTP: ${response.status} ${response.statusText}`);
      }
      const json: ControlDiarioData = await response.json();
      setData(json);
      // Si es un registro existente, actualizamos los inputs basados en el estado
      if (json.registro) {
        if (json.registro.estado === 'abierto') {
          setSaldoInicialInput(String(json.registro.saldo_inicial));
        } else if (json.registro.estado === 'cerrado') {
          setSaldoContadoInput(String(json.registro.saldo_contado || 0));
        }
      } else {
        setSaldoInicialInput('');
        setSaldoContadoInput('');
      }
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Error desconocido al cargar los datos.");
      }
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData(fecha);
  }, [fecha]);

  const handleOpen = async () => {
    if (!data || data.registro !== null) return;

    const saldoInicialNum = Number(saldoInicialInput);
    if (!Number.isFinite(saldoInicialNum) || saldoInicialNum < 0 || saldoInicialNum > 9999999999.99) {
        setError("Por favor, ingrese un saldo inicial válido.");
        return;
    }

    setIsSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/finanzas/control-diario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'abrir', fecha: fecha, saldo_inicial: saldoInicialNum }),
      });

      if (!response.ok) {
        throw new Error(await errorDeRespuesta(response, `No se pudo abrir el control (${response.status}).`));
      }

      setNotice('Control diario abierto.');
      await fetchData(fecha);

    } catch (e) {
      if (e instanceof Error) {
        setError(e.message);
      } else {
        setError("Error desconocido al intentar abrir el control diario.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = async () => {
    if (!data || !data.registro || data.registro.estado !== 'abierto') return;

const saldoContado = Number(saldoContadoInput);
if (saldoContadoInput === '' || !Number.isFinite(saldoContado) || saldoContado < 0 || saldoContado > 9999999999.99) {
  setError('Ingresa un saldo contado válido.');
  return;
}

    setIsSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/finanzas/control-diario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cerrar', fecha: fecha, saldo_contado: saldoContado, observaciones: observaciones }),
      });

      if (!response.ok) {
        throw new Error(await errorDeRespuesta(response, `No se pudo cerrar el control (${response.status}).`));
      }

      setNotice('Control diario cerrado.');
      await fetchData(fecha);

    } catch (e) {
      if (e instanceof Error) {
        setError(e.message);
      } else {
        setError("Error desconocido al intentar cerrar el control diario.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading && !data) return <div className="fin-aviso fin-nota" role="status">Cargando el control de caja...</div>;
  if (!data) return <div className="fin-error" role="alert">{error ?? 'No se pudieron cargar los datos. Verifica la conexión.'}</div>;

  const { registro, totales_vivos } = data;
  const isRegistroExistente = registro !== null;
  const isAbierto = isRegistroExistente && registro.estado === 'abierto';
  const isCerrado = isRegistroExistente && registro.estado === 'cerrado';
  const isNuevo = !isRegistroExistente;

  // Cálculo esperado
  const saldoEsperado = registro?.saldo_esperado ?? 0;


  return (
    <div className="fin-seccion">
      <div className="fin-control-intro">
        <div>
          <span className="fin-eyebrow">Caja diaria</span>
          <h1>Control diario</h1>
          <p>Registra la apertura, revisa los movimientos y concilia el efectivo al cierre.</p>
        </div>
        <div className="fin-control-date">
          <label htmlFor="fecha-select">Fecha del control</label>
          <input
            id="fecha-select"
            type="date"
            value={fecha}
            onChange={(e) => {
              const nextDate = e.target.value;
              if (nextDate) {
                setNotice(null);
                setFecha(nextDate);
              }
            }}
            disabled={loading || isSubmitting}
          />
        </div>
      </div>

      {notice && <div className="fin-aviso">{notice}</div>}
      {error && <div className="fin-error">{error}</div>}
      {loading && <div className="fin-aviso fin-nota" role="status">Actualizando movimientos...</div>}

      {isNuevo && (
        <>
          <div className="fin-control-status"><span />Pendiente de apertura</div>
          <div className="fin-control-metrics">
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Ingresos del día</span>
              <span className="fin-kpi-value">{quetzal(totales_vivos.ingresos)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Egresos del día</span>
              <span className="fin-kpi-value">{quetzal(totales_vivos.egresos)}</span>
            </div>
          </div>
          <div className="fin-control-panel">
            <div className="fin-control-panel-copy">
              <h2>Apertura de caja</h2>
              <p>Cuenta el efectivo disponible al iniciar el día. Los ingresos y egresos se toman del libro mayor.</p>
            </div>
            <div className="fin-control-form">
            <label className="fin-control-field" htmlFor="saldo-inicial">Saldo inicial contado <span>(Q)</span>
            <input
              id="saldo-inicial"
              type="number"
              min="0"
              max="9999999999.99"
              step="0.01"
              placeholder="Ej. 250.00"
              value={saldoInicialInput}
              onChange={(e) => setSaldoInicialInput(e.target.value)}
              disabled={isSubmitting}
            />
            </label>
            <button className="fin-boton fin-control-action" onClick={handleOpen} disabled={isSubmitting || saldoInicialInput === ''}>
              {isSubmitting ? 'Guardando...' : 'Registrar apertura'}
            </button>
            </div>
          </div>
        </>
      )}

      {isAbierto && (
        <>
          <div className="fin-control-status fin-control-status-open"><span />Caja abierta</div>
          <div className="fin-control-metrics">
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Saldo Inicial</span>
              <span className="fin-kpi-value">{quetzal(registro.saldo_inicial)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Ingresos del día</span>
              <span className="fin-kpi-value">{quetzal(totales_vivos.ingresos)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Egresos del día</span>
              <span className="fin-kpi-value">{quetzal(totales_vivos.egresos)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Saldo Esperado</span>
              <span className="fin-kpi-value">{quetzal(saldoEsperado)}</span>
            </div>
          </div>
          <div className="fin-control-panel">
            <div className="fin-control-panel-copy">
              <h2>Cierre de caja</h2>
              <p>Cuenta el efectivo disponible y compara el resultado con el saldo esperado.</p>
            </div>
            <div className="fin-control-form fin-control-close-form">
            <label className="fin-control-field" htmlFor="saldo-contado">Saldo contado al cierre <span>(Q)</span>
            <input
              id="saldo-contado"
              type="number"
              min="0"
              max="9999999999.99"
              step="0.01"
              placeholder="Ej. 325.50"
              value={saldoContadoInput}
              onChange={(e) => setSaldoContadoInput(e.target.value)}
              disabled={isSubmitting}
            />
            </label>
            <label className="fin-control-field" htmlFor="observaciones">Observaciones <span>(opcional)</span>
            <textarea
              id="observaciones"
              maxLength={500}
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              disabled={isSubmitting}
            />
            </label>
            <button className="fin-boton fin-control-action" onClick={handleClose} disabled={isSubmitting || saldoContadoInput === ''}>
              {isSubmitting ? 'Guardando...' : 'Cerrar y guardar caja'}
            </button>
            </div>
          </div>
        </>
      )}

      {isCerrado && (
        <>
          <div className="fin-control-status fin-control-status-closed"><span />Caja cerrada</div>
          <div className="fin-control-metrics fin-control-metrics-closed">
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Saldo Inicial</span>
              <span className="fin-kpi-value">{quetzal(registro.saldo_inicial)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Ingresos</span>
              <span className="fin-kpi-value">{quetzal(registro.ingresos)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Egresos</span>
              <span className="fin-kpi-value">{quetzal(registro.egresos)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Saldo Esperado</span>
              <span className="fin-kpi-value">{quetzal(saldoEsperado)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Saldo Contado</span>
              <span className="fin-kpi-value">{quetzal(registro.saldo_contado)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Diferencia</span>
              <span className="fin-kpi-value">{registro.diferencia !== null ? quetzal(registro.diferencia) : 'N/A'}</span>
            </div>
          </div>
          <div className="fin-aviso fin-nota">El cierre quedó guardado y sus importes son de solo lectura.</div>
        </>
      )}
    </div>
  );
};

export default ControlDiarioManager;
