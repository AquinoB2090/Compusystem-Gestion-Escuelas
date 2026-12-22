'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

// Configuración del apartado de ahorro: porcentaje sobre utilidad neta y altas de apartado.
export default function PanelAhorro({ porcentaje, hoy }: { porcentaje: number; hoy: string }) {
  const router = useRouter();
  const [porcentajeNuevo, setPorcentajeNuevo] = useState(String(porcentaje));
  const [apartado, setApartado] = useState({ fecha: hoy, monto: '', descripcion: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  async function enviar(ruta: string, metodo: string, cuerpo: unknown, exito: string) {
    setBusy(true);
    setError('');
    setAviso('');
    try {
      const respuesta = await fetch(ruta, {
        method: metodo,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      });
      const texto = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(texto?.error || 'No se pudo guardar.');
      setAviso(exito);
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="fin-card" aria-label="Apartado de ahorro">
    <h2>Apartado de ahorro</h2>
    <div className="fin-controles">
      <label>Porcentaje sobre utilidad neta<input value={porcentajeNuevo} onChange={(evento) => setPorcentajeNuevo(evento.target.value)} inputMode="decimal" placeholder="20" /></label>
      <button className="fin-boton" type="button" disabled={busy} onClick={() => enviar('/api/finanzas/configuracion', 'PATCH', { porcentaje_ahorro: porcentajeNuevo }, 'Se actualizó el porcentaje de ahorro.')}>Guardar porcentaje</button>
    </div>
    <div className="fin-controles">
      <label>Fecha del apartado<input type="date" value={apartado.fecha} onChange={(evento) => setApartado({ ...apartado, fecha: evento.target.value })} /></label>
      <label>Monto<input value={apartado.monto} onChange={(evento) => setApartado({ ...apartado, monto: evento.target.value })} inputMode="decimal" placeholder="0.00" /></label>
      <label>Descripción<input value={apartado.descripcion} onChange={(evento) => setApartado({ ...apartado, descripcion: evento.target.value })} placeholder="Apartado de enero" /></label>
      <button className="fin-boton" type="button" disabled={busy} onClick={() => enviar('/api/finanzas/ahorros', 'POST', apartado, 'Se registró el apartado de ahorro.')}>Registrar apartado</button>
    </div>
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}
    <p className="fin-nota-pie">El porcentaje se aplica sobre la utilidad neta del periodo. Los apartados se documentan sin asiento: la contrapartida de capital queda pendiente de validación contable.</p>
  </section>;
}
