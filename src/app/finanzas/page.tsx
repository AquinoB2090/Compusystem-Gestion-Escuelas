import { createClient } from '@/lib/supabase/server';
import { esISODate, fechaActualGuatemala } from '@/lib/finanzasIngresos';
import {
  ETIQUETAS_MODULO, MENSAJE_IVA_PENDIENTE, numero, proximoVencimiento, quetzal, resumenDesdeMayor,
  type FilaMayorContable, type GastoFijoVencible,
} from '@/lib/finanzasReportes';
import PanelAhorro from './panel-ahorro';

const COLUMNAS_MAYOR = 'fecha,descripcion,origen_modulo,origen_id,cuenta_codigo,cuenta_nombre,tipo,debe,haber';
const TAMANO_PAGINA = 1000;

type FilasConsulta = Record<string, unknown>;
type ResultadoPaginas = { filas: FilasConsulta[]; error: { message: string } | null };

async function cargarPaginas(
  construir: (desde: number, hasta: number) => PromiseLike<{ data: FilasConsulta[] | null; error: { message: string } | null }>,
): Promise<ResultadoPaginas> {
  const filas: FilasConsulta[] = [];
  for (let desde = 0; desde < 100_000; desde += TAMANO_PAGINA) {
    const respuesta = await construir(desde, desde + TAMANO_PAGINA - 1);
    if (respuesta.error) return { filas: [], error: respuesta.error };
    const pagina = respuesta.data ?? [];
    filas.push(...pagina);
    if (pagina.length < TAMANO_PAGINA) return { filas, error: null };
  }
  return { filas: [], error: { message: 'El rango contiene demasiados registros para resumir.' } };
}

function diaSiguiente(fecha: string): string {
  const valor = new Date(`${fecha}T00:00:00.000Z`);
  valor.setUTCDate(valor.getUTCDate() + 1);
  return valor.toISOString().slice(0, 10);
}

function inicioGuatemala(fecha: string): string {
  return `${fecha}T00:00:00-06:00`;
}

function totalFuente(filas: readonly FilasConsulta[], campo: string): number {
  return filas.reduce((total, fila) => total + numero(fila[campo] as number | string | null | undefined), 0);
}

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
  const inicio = inicioGuatemala(desde);
  const fin = inicioGuatemala(diaSiguiente(hasta));

  const [resultadoMayor, respuestaConfiguracion, respuestaApartados, respuestaGastosFijos, consumos, liquidaciones, ventas, salidas, ordenesTaller] = await Promise.all([
    cargarPaginas((offset, limite) => supabase.from('finanzas_libro_mayor').select(COLUMNAS_MAYOR)
      .gte('fecha', desde).lte('fecha', hasta).order('fecha').order('partida_id').range(offset, limite)),
    supabase.from('finanzas_configuracion').select('porcentaje_ahorro,marco_contable,moneda').eq('id', true).maybeSingle(),
    supabase.from('finanzas_ahorros_apartados').select('id,fecha,monto,descripcion').order('fecha', { ascending: false }).limit(8),
    supabase.from('finanzas_gastos_fijos').select('id,descripcion,periodicidad,monto,dia_pago,activo,creado_en').eq('activo', true).order('creado_en').limit(50),
    cargarPaginas((offset, limite) => supabase.from('consumos').select('monto').eq('anulado', false)
      .gte('fecha', desde).lte('fecha', hasta).order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('liquidaciones_clientes').select('monto')
      .gte('fecha', desde).lte('fecha', hasta).order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('libreria_ventas').select('total,estado')
      .gte('creado_en', inicio).lt('creado_en', fin).eq('estado', 'activa').order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('instalaciones_salidas').select('cobrado,invertido,ganancia')
      .gte('fecha_fin', inicio).lt('fecha_fin', fin).eq('estado', 'finalizada').order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('taller_ordenes').select('monto_cobrado')
      .gte('creado_en', inicio).lt('creado_en', fin).order('id').range(offset, limite)),
  ]);
  const fallo = resultadoMayor.error || respuestaConfiguracion.error || respuestaApartados.error || respuestaGastosFijos.error;
  const falloFuentes = consumos.error || liquidaciones.error || ventas.error || salidas.error || ordenesTaller.error;
  const filasMayor = resultadoMayor.filas as unknown as FilaMayorContable[];
  const porcentaje = numero(respuestaConfiguracion.data?.porcentaje_ahorro ?? 20);
  const resumen = resumenDesdeMayor(filasMayor, porcentaje);
  const ingresoLibroPorModulo = new Map(resumen.ingresosPorModulo.map((fila) => [fila.modulo, fila.monto]));
  const costoLibroPorModulo = new Map(resumen.costosPorModulo.map((fila) => [fila.modulo, fila.monto]));
  const filasConsumos = consumos.filas;
  const filasLiquidaciones = liquidaciones.filas;
  const ventasRegistradas = ventas.filas;
  const filasTaller = ordenesTaller.filas;
  const consumosEscolares = totalFuente(filasConsumos, 'monto');
  const liquidadoClientes = totalFuente(filasLiquidaciones, 'monto');
  const ventasLibreria = totalFuente(ventasRegistradas, 'total');
  const cobradoInstalaciones = totalFuente(salidas.filas, 'cobrado');
  const invertidoInstalaciones = totalFuente(salidas.filas, 'invertido');
  const gananciaInstalaciones = totalFuente(salidas.filas, 'ganancia');
  const diferenciaInstalaciones = numero(cobradoInstalaciones - invertidoInstalaciones - gananciaInstalaciones);
  const cobradoTaller = totalFuente(filasTaller, 'monto_cobrado');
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

    <section className="fin-grid" aria-label="Actividad operativa y conciliación contable">
      <article className="fin-card" style={{ gridColumn: '1 / -1' }}>
        <h2>Fuentes operativas y montos contabilizados</h2>
        <p className="fin-vacio">Las fuentes muestran actividad registrada en cada módulo. La columna contabilizada solo incluye asientos publicados en el libro mayor; los montos dudosos quedan pendientes y no aumentan los indicadores de arriba.</p>
        {falloFuentes ? <p className="fin-aviso fin-error">No se pudieron consultar una o más fuentes operativas. Los indicadores contables del libro mayor siguen separados.</p> : null}
        <div className="fin-tabla-wrap">
          <table className="fin-tabla">
            <thead><tr><th>Módulo / fuente</th><th>Registros</th><th>Importe en origen</th><th>Contabilizado</th><th>Estado / criterio</th></tr></thead>
            <tbody>
              <tr>
                <td>Escuelas · consumos del periodo</td>
                <td className="fin-mono">{filasConsumos.length}</td>
                <td className="fin-mono">{quetzal(consumosEscolares)}</td>
                <td>Pendiente</td>
                <td>Consumo operativo; no equivale a cobro confirmado ni a cuenta por cobrar definida.</td>
              </tr>
              <tr>
                <td>Clientes individuales · liquidaciones</td>
                <td className="fin-mono">{filasLiquidaciones.length}</td>
                <td className="fin-mono">{quetzal(liquidadoClientes)}</td>
                <td className="fin-mono">{quetzal(ingresoLibroPorModulo.get('escuelas') ?? 0)}</td>
                <td>El origen contable heredado se guarda bajo “Escuela”; se presenta aparte para no confundirlo con consumos escolares.</td>
              </tr>
              <tr>
                <td>Librería · ventas activas</td>
                <td className="fin-mono">{ventasRegistradas.length}</td>
                <td className="fin-mono">{quetzal(ventasLibreria)}</td>
                <td className="fin-mono">{quetzal(ingresoLibroPorModulo.get('libreria') ?? 0)}</td>
                <td>Solo ventas activas; las anuladas requieren reversión.</td>
              </tr>
              <tr>
                <td>Instalaciones · cobros de salidas finalizadas</td>
                <td className="fin-mono">{salidas.filas.length}</td>
                <td className="fin-mono">{quetzal(cobradoInstalaciones)}</td>
                <td className="fin-mono">{quetzal(ingresoLibroPorModulo.get('instalacion') ?? 0)}</td>
                <td>Ingreso por cobro confirmado; el KPI contable usa el libro mayor.</td>
              </tr>
              <tr>
                <td>Instalaciones · inversión reportada</td>
                <td className="fin-mono">{salidas.filas.filter((fila) => numero(fila.invertido as number | string | null | undefined) > 0).length}</td>
                <td className="fin-mono">{quetzal(invertidoInstalaciones)}</td>
                <td className="fin-mono">{quetzal(costoLibroPorModulo.get('instalacion') ?? 0)}</td>
                <td>Costo contabilizado como débito a 5.01 y crédito a 1.01; la diferencia sigue pendiente de conciliación.</td>
              </tr>
              <tr>
                <td>Instalaciones · ganancia calculada por el módulo</td>
                <td className="fin-mono">{salidas.filas.filter((fila) => numero(fila.ganancia as number | string | null | undefined) !== 0).length}</td>
                <td className="fin-mono">{quetzal(gananciaInstalaciones)}</td>
                <td>No es ingreso</td>
                <td>Indicador operativo; no se suma al cobro ni se contabiliza como segundo ingreso.</td>
              </tr>
              <tr>
                <td>Taller · órdenes creadas durante el periodo</td>
                <td className="fin-mono">{filasTaller.length}</td>
                <td className="fin-mono">{quetzal(cobradoTaller)}</td>
                <td>Pendiente</td>
                <td>La fuente no aporta una fecha confiable del cobro; se muestra para conciliar, sin asiento automático.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="fin-modulo-lista" style={{ marginTop: 14 }}>
          <div><span>Instalaciones · diferencia por conciliar</span><strong className="fin-mono">{quetzal(diferenciaInstalaciones)}</strong></div>
        </div>
        <p className="fin-nota-pie">La diferencia de Instalaciones puede incluir cargos de factura u otros ajustes registrados en el cálculo operativo. No se clasifica ni contabiliza hasta confirmar su naturaleza y cuenta con el contador.</p>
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
