'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { quetzal } from '@/lib/finanzasReportes';

export interface EstadoSincronizacionProps {
  desde: string;
  hasta: string;
  periodoAbierto: boolean;
  pendientesIngreso: number;
  montoPendienteIngreso: number;
  pendientesCosto: number;
  montoPendienteCosto: number;
  contabilizadosCount: number;
}

export default function DashboardSyncBanner({
  desde,
  hasta,
  periodoAbierto,
  pendientesIngreso,
  montoPendienteIngreso,
  pendientesCosto,
  montoPendienteCosto,
  contabilizadosCount,
}: EstadoSincronizacionProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const hayPendientes = pendientesIngreso > 0 || pendientesCosto > 0;

  async function sincronizar() {
    setBusy(true);
    setError('');
    setAviso('');
    try {
      const respuesta = await fetch('/api/finanzas/ingresos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ desde, hasta }),
      });
      const cuerpo = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(cuerpo?.error || 'No se pudo sincronizar el periodo.');
      const ingresos = cuerpo?.resultado ?? {};
      const costos = cuerpo?.costos ?? {};
      const partes = [
        `Ingresos: ${ingresos.registros ?? 0} nuevos, ${ingresos.omitidos ?? 0} ya al día${ingresos.reversiones ? `, ${ingresos.reversiones} reversiones` : ''}`,
        `Costos de Instalaciones: ${costos.registros ?? 0} nuevos, ${costos.omitidos ?? 0} ya al día${costos.reversiones ? `, ${costos.reversiones} reversiones` : ''}`,
      ];
      setAviso(`Sincronización completada. ${partes.join(' · ')}.`);
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo sincronizar el periodo.');
    } finally {
      setBusy(false);
    }
  }

  const estadoClase = hayPendientes
    ? (periodoAbierto ? 'fin-sync-pendiente' : 'fin-sync-cerrado')
    : 'fin-sync-ok';

  return (
    <section className={`fin-sync-banner ${estadoClase}`} aria-label="Estado de sincronización con el libro mayor">
      <div className="fin-sync-info">
        <span className="fin-sync-dot" aria-hidden="true" />
        <div>
          {hayPendientes ? (
            <>
              <strong>
                {pendientesIngreso + pendientesCosto} {pendientesIngreso + pendientesCosto === 1 ? 'movimiento pendiente' : 'movimientos pendientes'} de pasar al Libro Mayor
              </strong>
              <p>
                {pendientesIngreso > 0 ? `${pendientesIngreso} ${pendientesIngreso === 1 ? 'cobro' : 'cobros'} (${quetzal(montoPendienteIngreso)})` : null}
                {pendientesIngreso > 0 && pendientesCosto > 0 ? ' · ' : null}
                {pendientesCosto > 0 ? `${pendientesCosto} ${pendientesCosto === 1 ? 'costo de Instalaciones' : 'costos de Instalaciones'} (${quetzal(montoPendienteCosto)})` : null}
                {!periodoAbierto ? ' · No hay un periodo contable abierto que cubra todo el rango.' : ` · ${contabilizadosCount} ya contabilizados en el periodo.`}
              </p>
            </>
          ) : (
            <>
              <strong>Libro Mayor sincronizado para este periodo</strong>
              <p>
                {contabilizadosCount > 0
                  ? `${contabilizadosCount} ${contabilizadosCount === 1 ? 'asiento contabilizado' : 'asientos contabilizados'} en el rango ${desde} al ${hasta}.`
                  : `No hay cobros ni costos operativos pendientes de contabilizar entre ${desde} y ${hasta}.`}
              </p>
            </>
          )}
        </div>
      </div>

      <div className="fin-sync-actions">
        {!periodoAbierto ? (
          <Link href="/finanzas/contabilidad" className="fin-boton-secundario">
            Gestionar periodos
          </Link>
        ) : null}
        <button
          type="button"
          className={hayPendientes && periodoAbierto ? 'fin-boton' : 'fin-boton-secundario'}
          disabled={busy}
          onClick={() => void sincronizar()}
        >
          {busy ? 'Sincronizando…' : hayPendientes ? 'Sincronizar ahora' : 'Volver a verificar'}
        </button>
      </div>

      {error ? <p className="fin-aviso fin-error fin-sync-msg">{error}</p> : null}
      {aviso ? <p className="fin-aviso fin-nota fin-sync-msg">{aviso}</p> : null}
    </section>
  );
}
