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

function textoFuente(fila: FilasConsulta, campo: string, defecto = '—'): string {
  const valor = fila[campo];
  return typeof valor === 'string' || typeof valor === 'number' ? String(valor) : defecto;
}

function fechaISOGuatemala(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(fecha);
  const parte = (tipo: string) => partes.find((item) => item.type === tipo)?.value ?? '';
  return `${parte('year')}-${parte('month')}-${parte('day')}`;
}

function fechaFuente(valor: unknown): string {
  const fecha = fechaISOGuatemala(valor);
  if (!fecha) return '—';
  const [anio, mes, dia] = fecha.split('-');
  return `${dia}/${mes}/${anio}`;
}

function fechaEnRango(valor: unknown, desde: string, hasta: string): boolean {
  const fecha = fechaISOGuatemala(valor);
  return Boolean(fecha && fecha >= desde && fecha <= hasta);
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

  const [resultadoMayor, respuestaConfiguracion, respuestaApartados, respuestaGastosFijos, consumos, liquidaciones, ventas, salidasIniciadas, salidasFinalizadas, ordenesTallerCreadas, ordenesTallerEntregadas] = await Promise.all([
    cargarPaginas((offset, limite) => supabase.from('finanzas_libro_mayor').select(COLUMNAS_MAYOR)
      .gte('fecha', desde).lte('fecha', hasta).order('fecha').order('partida_id').range(offset, limite)),
    supabase.from('finanzas_configuracion').select('porcentaje_ahorro,marco_contable,moneda').eq('id', true).maybeSingle(),
    supabase.from('finanzas_ahorros_apartados').select('id,fecha,monto,descripcion').order('fecha', { ascending: false }).limit(8),
    supabase.from('finanzas_gastos_fijos').select('id,descripcion,periodicidad,monto,dia_pago,activo,creado_en').eq('activo', true).order('creado_en').limit(50),
    cargarPaginas((offset, limite) => supabase.from('consumos').select('id,fecha,catedratico,descripcion,monto,unidad,anulado')
      .gte('fecha', desde).lte('fecha', hasta).order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('liquidaciones_clientes').select('id,fecha,cliente_id,descripcion,monto')
      .gte('fecha', desde).lte('fecha', hasta).order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('libreria_ventas').select('id,numero,total,estado,creado_en,notas')
      .gte('creado_en', inicio).lt('creado_en', fin).order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('instalaciones_salidas').select('id,numero,nombre_cliente,descripcion_solicitud,fecha_inicio,fecha_fin,estado,cobrado,invertido,descuento_factura,ganancia')
      .gte('fecha_inicio', inicio).lt('fecha_inicio', fin).order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('instalaciones_salidas').select('id,numero,nombre_cliente,descripcion_solicitud,fecha_inicio,fecha_fin,estado,cobrado,invertido,descuento_factura,ganancia')
      .in('estado', ['pendiente_cobro', 'finalizada']).gte('fecha_fin', inicio).lt('fecha_fin', fin).order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('taller_ordenes').select('id,numero,cliente_nombre,equipo,estado,monto_cobrado,creado_en,entregado_en')
      .gte('creado_en', inicio).lt('creado_en', fin).order('id').range(offset, limite)),
    cargarPaginas((offset, limite) => supabase.from('taller_ordenes').select('id,numero,cliente_nombre,equipo,estado,monto_cobrado,creado_en,entregado_en')
      .not('entregado_en', 'is', null).gte('entregado_en', inicio).lt('entregado_en', fin).order('id').range(offset, limite)),
  ]);
  const fallo = resultadoMayor.error || respuestaConfiguracion.error || respuestaApartados.error || respuestaGastosFijos.error;
  const falloFuentes = consumos.error || liquidaciones.error || ventas.error || salidasIniciadas.error || salidasFinalizadas.error || ordenesTallerCreadas.error || ordenesTallerEntregadas.error;
  const filasMayor = resultadoMayor.filas as unknown as FilaMayorContable[];
  const porcentaje = numero(respuestaConfiguracion.data?.porcentaje_ahorro ?? 20);
  const resumen = resumenDesdeMayor(filasMayor, porcentaje);
  const ingresoLibroPorModulo = new Map(resumen.ingresosPorModulo.map((fila) => [fila.modulo, fila.monto]));
  const costoLibroPorModulo = new Map(resumen.costosPorModulo.map((fila) => [fila.modulo, fila.monto]));
  const filasConsumos = consumos.filas;
  const filasLiquidaciones = liquidaciones.filas;
  const ventasRegistradas = ventas.filas;
  const filasSalidas = [...new Map([...salidasIniciadas.filas, ...salidasFinalizadas.filas].map((fila) => [String(fila.id), fila])).values()];
  const filasTaller = [...new Map([...ordenesTallerCreadas.filas, ...ordenesTallerEntregadas.filas].map((fila) => [String(fila.id), fila])).values()];
  const consumosVigentes = filasConsumos.filter((fila) => fila.anulado !== true);
  const ventasActivas = ventasRegistradas.filter((fila) => fila.estado === 'activa');
  const consumosEscolares = totalFuente(consumosVigentes, 'monto');
  const liquidadoClientes = totalFuente(filasLiquidaciones, 'monto');
  const ventasLibreria = totalFuente(ventasActivas, 'total');
  const salidasFinalizadasVigentes = filasSalidas.filter((fila) => fila.estado === 'finalizada');
  const cobradoInstalaciones = totalFuente(salidasFinalizadasVigentes, 'cobrado');
  const invertidoInstalaciones = totalFuente(salidasFinalizadasVigentes, 'invertido');
  const gananciaInstalaciones = totalFuente(salidasFinalizadasVigentes, 'ganancia');
  const diferenciaInstalaciones = numero(cobradoInstalaciones - invertidoInstalaciones - gananciaInstalaciones);
  const cobradoTaller = totalFuente(filasTaller, 'monto_cobrado');
  const apartados = respuestaApartados.data ?? [];
  const apartadoAcumulado = apartados.reduce((total, fila) => total + numero(fila.monto), 0);
  const hoy = fechaActualGuatemala();
  const vencimientos = ((respuestaGastosFijos.data ?? []) as GastoFijoVencible[])
    .map((gasto: GastoFijoVencible) => ({ gasto, fecha: proximoVencimiento(gasto, hoy) }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .slice(0, 8);
  const actividades = [
    ...filasConsumos.map((fila) => ({
      clave: `consumo-${fila.id}`, fechaOrden: textoFuente(fila, 'fecha', ''), fecha: fechaFuente(fila.fecha), modulo: 'Escuelas',
      registro: `Consumo #${textoFuente(fila, 'id')}`, detalle: [textoFuente(fila, 'catedratico', ''), textoFuente(fila, 'descripcion', '')].filter(Boolean).join(' · ') || 'Consumo escolar',
      estado: fila.anulado === true ? 'Anulado' : 'Registrado', montoEtiqueta: 'Consumo', monto: numero(fila.monto as number | string | null | undefined), costo: null as number | null, descuento: null as number | null, resultado: null as number | null,
    })),
    ...filasLiquidaciones.map((fila) => ({
      clave: `liquidacion-${fila.id}`, fechaOrden: textoFuente(fila, 'fecha', ''), fecha: fechaFuente(fila.fecha), modulo: 'Clientes individuales',
      registro: `Liquidación #${textoFuente(fila, 'id')}`, detalle: [fila.cliente_id ? `Cliente #${textoFuente(fila, 'cliente_id')}` : '', textoFuente(fila, 'descripcion', '')].filter(Boolean).join(' · ') || 'Pago registrado',
      estado: 'Registrada', montoEtiqueta: 'Liquidación', monto: numero(fila.monto as number | string | null | undefined), costo: null, descuento: null, resultado: null,
    })),
    ...ventasRegistradas.map((fila) => ({
      clave: `venta-${fila.id}`, fechaOrden: textoFuente(fila, 'creado_en', ''), fecha: fechaFuente(fila.creado_en), modulo: 'Librería',
      registro: `Venta #${textoFuente(fila, 'numero', textoFuente(fila, 'id'))}`, detalle: textoFuente(fila, 'notas', 'Venta de artículos'),
      estado: textoFuente(fila, 'estado', 'Sin estado'), montoEtiqueta: 'Total', monto: numero(fila.total as number | string | null | undefined), costo: null, descuento: null, resultado: null,
    })),
    ...filasSalidas.map((fila) => {
      const fechaActividad = fila.estado === 'finalizada' && fechaEnRango(fila.fecha_fin, desde, hasta) ? fila.fecha_fin : fila.fecha_inicio;
      return {
        clave: `instalacion-${fila.id}`, fechaOrden: typeof fechaActividad === 'string' ? fechaActividad : '', fecha: fechaFuente(fechaActividad), modulo: 'Instalaciones',
        registro: `OT-${textoFuente(fila, 'numero', textoFuente(fila, 'id'))}`, detalle: [textoFuente(fila, 'nombre_cliente', ''), textoFuente(fila, 'descripcion_solicitud', '')].filter(Boolean).join(' · ') || 'Salida de instalación',
        estado: textoFuente(fila, 'estado', 'Sin estado'), montoEtiqueta: 'Cobrado', monto: numero(fila.cobrado as number | string | null | undefined),
        costo: numero(fila.invertido as number | string | null | undefined), descuento: numero(fila.descuento_factura as number | string | null | undefined), resultado: numero(fila.ganancia as number | string | null | undefined),
      };
    }),
    ...filasTaller.map((fila) => {
      const entregadaEnPeriodo = fechaEnRango(fila.entregado_en, desde, hasta);
      const fechaActividad = entregadaEnPeriodo ? fila.entregado_en : fila.creado_en;
      return {
        clave: `taller-${fila.id}`, fechaOrden: typeof fechaActividad === 'string' ? fechaActividad : '', fecha: fechaFuente(fechaActividad), modulo: 'Taller',
        registro: `Orden #${textoFuente(fila, 'numero', textoFuente(fila, 'id'))}`, detalle: [textoFuente(fila, 'cliente_nombre', ''), textoFuente(fila, 'equipo', '')].filter(Boolean).join(' · ') || 'Orden de servicio',
        estado: textoFuente(fila, 'estado', 'Sin estado'), montoEtiqueta: 'Cobro registrado', monto: numero(fila.monto_cobrado as number | string | null | undefined), costo: null, descuento: null, resultado: null,
      };
    }),
  ].sort((a, b) => b.fechaOrden.localeCompare(a.fechaOrden));

  return <div className="fin-seccion">
    <header className="fin-heading">
      <div>
        <span className="fin-eyebrow">MÓDULO FINANZAS</span>
        <h1>Resumen del periodo</h1>
        <p>Actividad operativa completa del periodo, junto al resultado que ya está contabilizado en el libro mayor. Todos los importes están en quetzales.</p>
      </div>
      <form className="fin-controles" method="get" action="/finanzas">
        <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
        <label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
        <button className="fin-boton" type="submit">Ver periodo</button>
      </form>
    </header>

    {fallo ? <p className="fin-aviso fin-error">No se pudieron cargar todos los indicadores financieros. Inténtalo de nuevo.</p> : null}

    <section className="fin-grid" aria-label="Actividad del periodo en todos los módulos">
      <article className="fin-card" style={{ gridColumn: '1 / -1' }}>
        <h2>Actividad del periodo · todos los módulos</h2>
        <p className="fin-vacio">Se muestran los registros completos del rango elegido. Las cantidades de origen describen actividad del módulo y no se agregan a los indicadores contables automáticamente.</p>
        {falloFuentes ? <p className="fin-aviso fin-error">No se pudieron cargar todas las fuentes operativas. Actualiza la página y revisa el acceso de administrador.</p> : null}
        <div className="fin-modulo-lista" style={{ marginBottom: 14 }}>
          <div><span>Escuelas · consumos vigentes ({consumosVigentes.length} de {filasConsumos.length} registros)</span><strong className="fin-mono">{quetzal(consumosEscolares)}</strong></div>
          <div><span>Clientes individuales · liquidaciones ({filasLiquidaciones.length})</span><strong className="fin-mono">{quetzal(liquidadoClientes)}</strong></div>
          <div><span>Librería · ventas activas ({ventasActivas.length} de {ventasRegistradas.length} registros)</span><strong className="fin-mono">{quetzal(ventasLibreria)}</strong></div>
          <div><span>Instalaciones · salidas del periodo ({filasSalidas.length}) · cobro / inversión / ganancia</span><strong className="fin-mono">{quetzal(cobradoInstalaciones)} / {quetzal(invertidoInstalaciones)} / {quetzal(gananciaInstalaciones)}</strong></div>
          <div><span>Taller · órdenes creadas o entregadas ({filasTaller.length}) · cobro registrado</span><strong className="fin-mono">{quetzal(cobradoTaller)}</strong></div>
          <div><span>Registros detallados de todos los módulos</span><strong className="fin-mono">{actividades.length}</strong></div>
        </div>
        <div className="fin-tabla-wrap">
          <table className="fin-tabla">
            <thead><tr><th>Fecha</th><th>Módulo</th><th>Registro y detalle</th><th>Estado</th><th>Monto origen</th><th>Inversión</th><th>Desc. factura</th><th>Ganancia operativa</th></tr></thead>
            <tbody>{actividades.map((fila) => <tr key={fila.clave}>
              <td className="fin-mono">{fila.fecha}</td>
              <td>{fila.modulo}</td>
              <td><strong>{fila.registro}</strong><br />{fila.detalle}</td>
              <td>{fila.estado}</td>
              <td><small>{fila.montoEtiqueta}</small><br /><strong className="fin-mono">{quetzal(fila.monto)}</strong></td>
              <td className="fin-mono">{fila.costo === null ? '—' : quetzal(fila.costo)}</td>
              <td className="fin-mono">{fila.descuento === null ? '—' : quetzal(fila.descuento)}</td>
              <td className="fin-mono">{fila.resultado === null ? '—' : quetzal(fila.resultado)}</td>
            </tr>)}</tbody>
          </table>
          {actividades.length === 0 && !falloFuentes ? <p className="fin-vacio">No hay actividad registrada en las fuentes para este periodo.</p> : null}
        </div>
        <p className="fin-nota-pie">Taller no tiene fecha de cobro; su monto se muestra como dato de la orden. La ganancia de Instalaciones ya deriva de cobro, inversión y descuento de factura, así que no se suma como otro ingreso. Diferencia por conciliar: {quetzal(diferenciaInstalaciones)}.</p>
      </article>
    </section>

    <section className="fin-grid" aria-label="Indicadores contables del periodo">
      <article className="fin-card">
        <h2>Importes por módulo</h2>
        <p className="fin-nota-pie">Importe registrado en la fuente y monto publicado en contabilidad, por separado.</p>
        <div className="fin-modulo-lista">
          <div><span>Escuelas · consumos (operativo)</span><strong className="fin-mono">{quetzal(consumosEscolares)}</strong></div>
          <div><span>Clientes individuales · liquidaciones</span><strong className="fin-mono">{quetzal(liquidadoClientes)} <small>fuente · {quetzal(ingresoLibroPorModulo.get('escuelas') ?? 0)} contabilizado</small></strong></div>
          <div><span>Librería · ventas activas</span><strong className="fin-mono">{quetzal(ventasLibreria)} <small>fuente · {quetzal(ingresoLibroPorModulo.get('libreria') ?? 0)} contabilizado</small></strong></div>
          <div><span>Instalaciones · cobros finalizados</span><strong className="fin-mono">{quetzal(cobradoInstalaciones)} <small>fuente · {quetzal(ingresoLibroPorModulo.get('instalacion') ?? 0)} contabilizado</small></strong></div>
          <div><span>Taller · cobro registrado (fecha pendiente)</span><strong className="fin-mono">{quetzal(cobradoTaller)} <small>fuente · pendiente</small></strong></div>
          {resumen.ingresosPorModulo.filter((fila) => fila.modulo === 'manual').map((fila) => <div key="manual"><span>Ingresos manuales contabilizados</span><strong className="fin-mono">{quetzal(fila.monto)}</strong></div>)}
          <div><span>Total contabilizado en libro mayor</span><strong className="fin-mono">{quetzal(resumen.ingresosTotales)}</strong></div>
        </div>
      </article>
      <article className="fin-card">
        <h2>Costos y gastos</h2>
        <div className="fin-kpi"><span>Costos registrados en fuente · Instalaciones</span><strong className="fin-mono">{quetzal(invertidoInstalaciones)}</strong></div>
        <div className="fin-kpi" style={{ marginTop: 10 }}><span>Costos contabilizados</span><strong className="fin-mono">{quetzal(resumen.costos)}</strong></div>
        {costoLibroPorModulo.size > 0 ? <div className="fin-modulo-lista" style={{ marginTop: 10 }}>
          {resumen.costosPorModulo.map((fila) => <div key={`costo-${fila.modulo}`}><span>{ETIQUETAS_MODULO[fila.modulo] ?? fila.modulo}</span><strong className="fin-mono">{quetzal(fila.monto)}</strong></div>)}
        </div> : null}
        <div className="fin-kpi" style={{ marginTop: 12 }}><span>Gastos</span><strong className="fin-mono">{quetzal(resumen.gastos)}</strong></div>
      </article>
      <article className="fin-card">
        <h2>Utilidad neta contabilizada</h2>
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
