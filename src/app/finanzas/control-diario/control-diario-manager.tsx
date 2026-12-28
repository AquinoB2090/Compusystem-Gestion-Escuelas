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
    setNotice(null);
    try {
      const response = await fetch(`/api/finanzas/control-diario?fecha=${date}`);
      if (!response.ok) {
        let apiError: string | null = null;
        try {
          const errorData = await response.json();
          if (typeof errorData.error === 'string') {
            apiError = errorData.error;
          }
        } catch (e) {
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
    if (isNaN(saldoInicialNum) || saldoInicialNum < 0) {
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
        const errorData = await response.json();
        throw new Error(errorData.message || `Error al abrir: ${response.status}`);
      }

      setNotice('Control diario abierto con éxito. Recargando datos...');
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
        const errorData = await response.json();
        throw new Error(errorData.message || `Error al cerrar: ${response.status}`);
      }

      setNotice('Control diario cerrado con éxito. Recargando datos...');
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

  if (loading) return <div className="fin-aviso">Cargando datos...</div>;
  if (error) return <div className="fin-error">Error: {error}</div>;
  if (!data) return <div className="fin-error">No se pudieron cargar los datos. Verifique la conexión.</div>;

  const { registro, totales_vivos } = data;
  const isRegistroExistente = registro !== null;
  const isAbierto = isRegistroExistente && registro.estado === 'abierto';
  const isCerrado = isRegistroExistente && registro.estado === 'cerrado';
  const isNuevo = !isRegistroExistente;

  // Cálculo esperado
  const saldoEsperado = registro?.saldo_esperado ?? 0;


  return (
    <div className="fin-seccion">
      <h2 className="fin-heading">Control Diario de Finanzas</h2>
      <div className="fin-date-bar">
        <label htmlFor="fecha-select">Fecha: </label>
        <input
          id="fecha-select"
          type="date"
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          disabled={loading || isSubmitting}
        />
      </div>

      {notice && <div className="fin-aviso">{notice}</div>}
      {error && <div className="fin-error">{error}</div>}

      {isNuevo && (
        <>
          <div className="fin-kpi-grid">
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Ingresos Vivos</span>
              <span className="fin-kpi-value">{quetzal(totales_vivos.ingresos)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Egresos Vivos</span>
              <span className="fin-kpi-value">{quetzal(totales_vivos.egresos)}</span>
            </div>
          </div>
          <div className="fin-form">
            <label htmlFor="saldo-inicial">Saldo Inicial:</label>
            <input
              id="saldo-inicial"
              type="number"
              value={saldoInicialInput}
              onChange={(e) => setSaldoInicialInput(e.target.value)}
              disabled={isSubmitting}
            />
            <button className="fin-boton-primario" onClick={handleOpen} disabled={isSubmitting || !saldoInicialInput}>
              {isSubmitting ? 'Guardando...' : 'Abrir Control Diario'}
            </button>
          </div>
        </>
      )}

      {isAbierto && (
        <>
          <div className="fin-kpi-grid">
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Saldo Inicial</span>
              <span className="fin-kpi-value">{quetzal(registro.saldo_inicial)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Ingresos Vivos</span>
              <span className="fin-kpi-value">{quetzal(totales_vivos.ingresos)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Egresos Vivos</span>
              <span className="fin-kpi-value">{quetzal(totales_vivos.egresos)}</span>
            </div>
            <div className="fin-kpi-card">
              <span className="fin-kpi-label">Saldo Esperado</span>
              <span className="fin-kpi-value">{quetzal(saldoEsperado)}</span>
            </div>
          </div>
          <div className="fin-form">
            <label htmlFor="saldo-contado">Saldo Contado:</label>
            <input
              id="saldo-contado"
              type="number"
              value={saldoContadoInput}
              onChange={(e) => setSaldoContadoInput(e.target.value)}
              disabled={isSubmitting}
            />
            <label htmlFor="observaciones">Observaciones:</label>
            <textarea
              id="observaciones"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              disabled={isSubmitting}
            />
            <button className="fin-boton-primario" onClick={handleClose} disabled={isSubmitting}>
              {isSubmitting ? 'Guardando...' : 'Cerrar Control Diario'}
            </button>
          </div>
        </>
      )}

      {isCerrado && (
        <>
          <div className="fin-kpi-grid">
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
          <div className="fin-aviso">Control diario cerrado. No hay acciones disponibles para esta fecha.</div>
        </>
      )}
    </div>
  );
};

export default ControlDiarioManager;
