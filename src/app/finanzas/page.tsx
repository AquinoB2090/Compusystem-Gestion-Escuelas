import { createClient } from '@/lib/supabase/server';
import { esISODate, fechaActualGuatemala } from '@/lib/finanzasIngresos';
import {
  ETIQUETAS_MODULO, MENSAJE_IVA_PENDIENTE, numero, proximoVencimiento, quetzal, resumenDesdeMayor,
  type FilaMayorContable, type GastoFijoVencible,
} from '@/lib/finanzasReportes';
import PanelAhorro from './panel-ahorro';

const COLUMNAS_MAYOR = 'fecha,descripcion,origen_modulo,origen_id,cuenta_codigo,cuenta_nombre,tipo,debe,haber';

function mesActualGuatemala(): { desde: string; hasta: string } {
  const hoy = fechaActualGuatemala();
  const [anio, mes] = hoy.split('-').map(Number);
  const finMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return { desde: `${anio}-${String(mes).padStart(2, '0')}-01`, hasta: `${anio}-${String(mes).padStart(2, '0')}-${String(finMes).padStart(2, '0')}` };
}

function periodoDesdeParametros(parametros: Record<string, string | string[] | undefined>): { desde: string; hasta: string } {
  const leer = (clave: string): string | null => {
    const valor = parametros[clave];
    const texto = Array.isArray(valor) ? valor[0] : valor;
    return typeof texto === 'string' && esISODate(texto) ? texto : null;
  };
  const defecto = mesActualGuatemala();
  const desde = leer('desde') ?? defecto.desde;
  const hasta = leer('hasta') ?? defecto.hasta;
  return desde <= hasta ? { desde, hasta } : defecto;
}

export default async function FinanzasResumenPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const parametros = (await searchParams) ?? {};
  const { desde, hasta } = periodoDesdeParametros(parametros);
  const supabase = await createClient();

  const [respuestaMayor, respuestaConfiguracion, respuestaApartados, respuestaGastosFijos] = await Promise.all([
    supabase.from('finanzas_libro_mayor').select(COLUMNAS_MAYOR).gte('fecha', desde).lte('fecha', hasta).order('fecha'),
    supabase.from('finanzas_configuracion').select('porcentaje_ahorro,marco_contable,moneda').eq('id', true).maybeSingle(),
    supabase.from('finanzas_ahorros_apartados').select('id,fecha,monto,descripcion').order('fecha', { ascending: false }).limit(8),
    supabase.from('finanzas_gastos_fijos').select('id,descripcion,periodicidad,monto,dia_pago,activo,creado_en').eq('activo', true).order('creado_en').limit(50),
  ]);
  const fallo = respuestaMayor.error || respuestaConfiguracion.error || respuestaApartados.error || respuestaGastosFijos.error;
  const filasMayor = (respuestaMayor.data ?? []) as FilaMayorContable[];
  const porcentaje = numero(respuestaConfiguracion.data?.porcentaje_ahorro ?? 20);
  const resumen = resumenDesdeMayor(filasMayor, porcentaje);
  const apartados = respuestaApartados.data ?? [];
  const apartadoAcumulado = apartados.reduce((total, fila) => total + numero(fila.monto), 0);
  const hoy = fechaActualGuatemala();
  const vencimientos = ((respuestaGastosFijos.data ?? []) as GastoFijoVencible[])
    .map((gasto: GastoFijoVencible) => ({ gasto, fecha: proximoVencimiento(gasto, hoy) }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .slice(0, 8);

  return <div className="fin-seccion">
    <header className="fin-heading">
      <div>
        <span className="fin-eyebrow">MÓDULO FINANZAS</span>
        <h1>Resumen del periodo</h1>
        <p>Ingresos contabilizados por módulo, costos, gastos, utilidad neta y apartado de ahorro. Todos los importes están en quetzales.</p>
      </div>
      <form className="fin-controles" method="get" action="/finanzas">
        <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
        <label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
        <button className="fin-boton" type="submit">Ver periodo</button>
      </form>
    </header>

    {fallo ? <p className="fin-aviso fin-error">No se pudieron cargar todos los indicadores financieros. Inténtalo de nuevo.</p> : null}

    <section className="fin-grid" aria-label="Indicadores financieros del periodo">
      <article className="fin-card">
        <h2>Ingresos por módulo</h2>
        <div className="fin-modulo-lista">
          {(resumen.ingresosPorModulo.length
            ? resumen.ingresosPorModulo
            : [{ modulo: 'escuelas', monto: 0 }, { modulo: 'libreria', monto: 0 }, { modulo: 'instalacion', monto: 0 }, { modulo: 'manual', monto: 0 }]
          ).map((fila) => <div key={fila.modulo}><span>{ETIQUETAS_MODULO[fila.modulo] ?? fila.modulo}</span><strong className="fin-mono">{quetzal(fila.monto)}</strong></div>)}
          <div><span>Total contabilizado</span><strong className="fin-mono">{quetzal(resumen.ingresosTotales)}</strong></div>
        </div>
      </article>
      <article className="fin-card">
        <h2>Costos y gastos</h2>
        <div className="fin-kpi"><span>Costos</span><strong className="fin-mono">{quetzal(resumen.costos)}</strong></div>
        {resumen.costosPorModulo.length > 0 ? <div className="fin-modulo-lista" style={{ marginTop: 10 }}>
          {resumen.costosPorModulo.map((fila) => <div key={`costo-${fila.modulo}`}><span>{ETIQUETAS_MODULO[fila.modulo] ?? fila.modulo}</span><strong className="fin-mono">{quetzal(fila.monto)}</strong></div>)}
        </div> : null}
        <div className="fin-kpi" style={{ marginTop: 12 }}><span>Gastos</span><strong className="fin-mono">{quetzal(resumen.gastos)}</strong></div>
      </article>
      <article className="fin-card">
        <h2>Utilidad neta</h2>
        <div className={`fin-kpi ${resumen.utilidadNeta >= 0 ? 'fin-kpi-ok' : 'fin-kpi-alerta'}`}>
          <span>Resultado del periodo</span>
          <strong className="fin-mono">{quetzal(resumen.utilidadNeta)}</strong>
          <small>Ingresos menos costos y gastos contabilizados.</small>
        </div>
      </article>
      <article className="fin-card">
        <h2>Apartado de ahorro</h2>
        <div className="fin-kpi fin-kpi-ok"><span>Sugerido al {resumen.porcentajeAhorro}% de la utilidad neta</span><strong className="fin-mono">{quetzal(resumen.ahorroSugerido)}</strong></div>
        <div className="fin-kpi" style={{ marginTop: 12 }}><span>Apartado acumulado registrado</span><strong className="fin-mono">{quetzal(apartadoAcumulado)}</strong></div>
      </article>
    </section>

    <section className="fin-grid" aria-label="Herramientas del periodo">
      <PanelAhorro porcentaje={porcentaje} hoy={hoy} />
    </section>

    <section className="fin-grid" aria-label="Detalle del ahorro y vencimientos">
      <article className="fin-card">
        <h2>Apartados recientes</h2>
        {apartados.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
          <thead><tr><th>Fecha</th><th>Descripción</th><th>Monto</th></tr></thead>
          <tbody>{apartados.map((fila) => <tr key={fila.id}><td className="fin-mono">{fila.fecha}</td><td>{fila.descripcion}</td><td className="fin-mono">{quetzal(fila.monto)}</td></tr>)}</tbody>
        </table></div> : <p className="fin-vacio">Todavía no hay apartados de ahorro registrados.</p>}
      </article>
      <article className="fin-card">
        <h2>Próximos vencimientos de gastos fijos</h2>
        {vencimientos.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
          <thead><tr><th>Gasto</th><th>Periodicidad</th><th>Vence</th><th>Monto</th></tr></thead>
          <tbody>{vencimientos.map((fila) => <tr key={fila.gasto.id}><td>{fila.gasto.descripcion}</td><td>{fila.gasto.periodicidad}</td><td className="fin-mono">{fila.fecha}</td><td className="fin-mono">{quetzal(fila.gasto.monto)}</td></tr>)}</tbody>
        </table></div> : <p className="fin-vacio">No hay gastos fijos activos con vencimientos próximos.</p>}
      </article>
    </section>

    <p className="fin-aviso fin-nota">{MENSAJE_IVA_PENDIENTE}</p>
    <p className="fin-nota-pie">Los informes usan únicamente asientos contabilizados e inmutables; cualquier corrección se hace con reversión. El catálogo y la presentación de la reserva de ahorro siguen pendientes de validación por contador colegiado, y el acceso a Finanzas queda limitado a administración tanto en la barra de módulos como en el servidor.</p>
  </div>;
}
