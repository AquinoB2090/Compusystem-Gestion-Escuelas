'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function PanelAhorro({ hoy }: { hoy: string }) {
  const router = useRouter();
  const [apartado, setApartado] = useState({ fecha: hoy, monto: '', descripcion: '', tipo_fondo: 'ahorro' as 'ahorro' | 'inversion' });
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

  return <section className="fin-card" aria-label="Registro de fondos obligatorios">
    <h2>Registrar depósito obligatorio</h2>
    <div className="fin-controles">
      <label>Fondo<select value={apartado.tipo_fondo} onChange={(evento) => setApartado({ ...apartado, tipo_fondo: evento.target.value as 'ahorro' | 'inversion' })}>
        <option value="ahorro">Ahorro (10%)</option>
        <option value="inversion">Fondo de inversión (10%)</option>
      </select></label>
      <label>Fecha del apartado<input type="date" value={apartado.fecha} onChange={(evento) => setApartado({ ...apartado, fecha: evento.target.value })} /></label>
      <label>Monto<input value={apartado.monto} onChange={(evento) => setApartado({ ...apartado, monto: evento.target.value })} inputMode="decimal" placeholder="0.00" /></label>
      <label>Descripción<input value={apartado.descripcion} onChange={(evento) => setApartado({ ...apartado, descripcion: evento.target.value })} placeholder="Depósito de enero" /></label>
      <button className="fin-boton" type="button" disabled={busy} onClick={() => enviar('/api/finanzas/ahorros', 'POST', apartado, 'Se registró el depósito.')}>Registrar depósito</button>
    </div>
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}
    <p className="fin-nota-pie">Cada fondo exige depositar el 10% de la utilidad neta positiva del período. El registro documenta el depósito realizado, sin generar asientos contables automáticos.</p>
  </section>;
}
