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
  const hayPendientes = pendientesIngreso > 0 || pendientesCosto > 0;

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

      {!periodoAbierto ? (
        <Link href="/finanzas/contabilidad" className="fin-boton-secundario">
          Gestionar periodos
        </Link>
      ) : null}
    </section>
  );
}
