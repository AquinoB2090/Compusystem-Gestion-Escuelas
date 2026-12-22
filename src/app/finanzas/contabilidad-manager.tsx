'use client';

import { useCallback, useEffect, useState } from 'react';
import { construirXlsx } from '@/lib/finanzasExcel';
import { MENSAJE_IVA_PENDIENTE, numero, quetzal } from '@/lib/finanzasReportes';

type CuentaFila = { id: number; codigo: string; nombre: string; tipo: string; permite_movimientos: boolean; activa: boolean };
type PartidaFila = { descripcion: string; debe: number | string; haber: number | string; finanzas_cuentas: { codigo: string; nombre: string } | null };
type AsientoFila = { id: number; fecha: string; descripcion: string; origen_modulo: string; origen_id: string; estado: string; reversa_de_id: number | null; finanzas_partidas: PartidaFila[] | null };
type MayorFila = { asiento_id: number; fecha: string; descripcion: string; cuenta_codigo: string; cuenta_nombre: string; tipo: string; debe: number | string; haber: number | string };
type SaldoFila = { codigo: string; nombre: string; tipo: string; total_debe: number | string; total_haber: number | string; saldo: number | string };
type PeriodoFila = { id: number; tipo: string; fecha_inicio: string; fecha_fin: string; estado: string };
type Informes = {
  resultados: { ingresos: number; costos: number; gastos: number; utilidadNeta: number };
  balance: { activo: number; pasivo: number; capital: number; utilidadNeta: number; totalPasivoCapital: number; diferencia: number; cuadra: boolean };
};

type Vista = 'informes' | 'cuentas' | 'diario' | 'mayor' | 'saldos' | 'periodos';
const VISTAS: Array<{ clave: Vista; etiqueta: string }> = [
  { clave: 'informes', etiqueta: 'Estado de resultados y balance' },
  { clave: 'cuentas', etiqueta: 'Plan de cuentas' },
  { clave: 'diario', etiqueta: 'Libro diario' },
  { clave: 'mayor', etiqueta: 'Libro mayor' },
  { clave: 'saldos', etiqueta: 'Balance de saldos' },
  { clave: 'periodos', etiqueta: 'Periodos contables' },
];

const TIPOS: Record<string, string> = { activo: 'Activo', pasivo: 'Pasivo', capital: 'Capital', ingreso: 'Ingreso', costo: 'Costo', gasto: 'Gasto' };

export default function ContabilidadManager({
  cuentasIniciales, periodosIniciales, desdeInicial, hastaInicial, hoy,
}: {
  cuentasIniciales: CuentaFila[];
  periodosIniciales: PeriodoFila[];
  desdeInicial: string;
  hastaInicial: string;
  hoy: string;
}) {
  const [vista, setVista] = useState<Vista>('informes');
  const [desde, setDesde] = useState(desdeInicial);
  const [hasta, setHasta] = useState(hastaInicial);
  const [aplicado, setAplicado] = useState({ desde: desdeInicial, hasta: hastaInicial });
  const [cuentas, setCuentas] = useState(cuentasIniciales);
  const [periodos, setPeriodos] = useState(periodosIniciales);
  const [asientos, setAsientos] = useState<AsientoFila[]>([]);
  const [mayor, setMayor] = useState<MayorFila[]>([]);
  const [saldos, setSaldos] = useState<SaldoFila[]>([]);
  const [informes, setInformes] = useState<Informes | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const cargar = useCallback(async (objetivo: Vista): Promise<{ desde: string; hasta: string } | null> => {
    const rango = { desde, hasta };
    setBusy(true);
    setError('');
    try {
      const parametros = new URLSearchParams({ vista: objetivo });
      if (objetivo === 'diario' || objetivo === 'mayor' || objetivo === 'informes') {
        parametros.set('desde', rango.desde);
        parametros.set('hasta', rango.hasta);
      }
      const respuesta = await fetch(`/api/finanzas/contabilidad?${parametros.toString()}`);
      const cuerpo = await respuesta.json().catch(() => null);
      if (!respuesta.ok || !cuerpo) throw new Error(cuerpo?.error || 'No se pudo cargar la vista contable.');
      if (objetivo === 'cuentas') setCuentas((cuerpo.cuentas ?? []) as CuentaFila[]);
      if (objetivo === 'periodos') setPeriodos((cuerpo.periodos ?? []) as PeriodoFila[]);
      if (objetivo === 'diario') setAsientos((cuerpo.asientos ?? []) as AsientoFila[]);
      if (objetivo === 'mayor') setMayor((cuerpo.mayor ?? []) as MayorFila[]);
      if (objetivo === 'saldos') setSaldos((cuerpo.saldos ?? []) as SaldoFila[]);
      if (objetivo === 'informes') setInformes(cuerpo as Informes);
      setAplicado(rango);
      return rango;
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo cargar la vista contable.');
      return null;
    } finally {
      setBusy(false);
    }
  }, [desde, hasta]);

  useEffect(() => { void cargar(vista); }, [cargar, vista]);

  async function accionPeriodo(cuerpo: Record<string, unknown>, exito: string) {
    setBusy(true);
    setError('');
    setAviso('');
    try {
      const respuesta = await fetch('/api/finanzas/periodos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      });
      const texto = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(texto?.error || 'No se pudo actualizar el periodo.');
      setAviso(exito);
      await cargar('periodos');
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo actualizar el periodo.');
    } finally {
      setBusy(false);
    }
  }

  function abrirMesActual() {
    const [anio, mes] = hoy.split('-').map(Number);
    const finMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
    accionPeriodo({
      accion: 'abrir',
      tipo: 'mensual',
      fecha_inicio: `${anio}-${String(mes).padStart(2, '0')}-01`,
      fecha_fin: `${anio}-${String(mes).padStart(2, '0')}-${String(finMes).padStart(2, '0')}`,
    }, 'Se abrió el periodo mensual actual.');
  }

  function cerrarPeriodo(id: number) {
    return () => {
      if (!window.confirm('¿Cerrar el periodo contable? Los asientos de ese rango dejarán de poder publicarse.')) return;
      accionPeriodo({ accion: 'cerrar', periodo_id: id }, 'Periodo cerrado.');
    };
  }

  function tablaExportable(): { titulo: string; encabezados: string[]; filas: string[][] } | null {
    if (vista === 'cuentas') return {
      titulo: 'Plan de cuentas',
      encabezados: ['Código', 'Nombre', 'Tipo', 'Movimientos', 'Estado'],
      filas: cuentas.map((cuenta) => [cuenta.codigo, cuenta.nombre, TIPOS[cuenta.tipo] ?? cuenta.tipo, cuenta.permite_movimientos ? 'Sí' : 'No', cuenta.activa ? 'Activa' : 'Inactiva']),
    };
    if (vista === 'diario') return {
      titulo: 'Libro diario',
      encabezados: ['Fecha', 'Asiento', 'Descripción', 'Origen', 'Partidas'],
      filas: asientos.map((asiento) => [asiento.fecha, String(asiento.id), asiento.descripcion, `${asiento.origen_modulo}:${asiento.origen_id}`, (asiento.finanzas_partidas ?? []).map((partida) => `${partida.finanzas_cuentas?.codigo ?? ''} D ${numero(partida.debe).toFixed(2)} H ${numero(partida.haber).toFixed(2)}`).join(' | ')]),
    };
    if (vista === 'mayor') return {
      titulo: 'Libro mayor',
      encabezados: ['Fecha', 'Asiento', 'Cuenta', 'Descripción', 'Debe', 'Haber'],
      filas: mayor.map((fila) => [fila.fecha, String(fila.asiento_id), `${fila.cuenta_codigo} ${fila.cuenta_nombre}`, fila.descripcion, numero(fila.debe).toFixed(2), numero(fila.haber).toFixed(2)]),
    };
    if (vista === 'saldos') return {
      titulo: 'Balance de saldos',
      encabezados: ['Código', 'Cuenta', 'Tipo', 'Debe', 'Haber', 'Saldo'],
      filas: saldos.map((fila) => [fila.codigo, fila.nombre, TIPOS[fila.tipo] ?? fila.tipo, numero(fila.total_debe).toFixed(2), numero(fila.total_haber).toFixed(2), numero(fila.saldo).toFixed(2)]),
    };
    if (vista === 'informes' && informes) return {
      titulo: 'Estado de resultados y balance general',
      encabezados: ['Informe', 'Concepto', 'Monto'],
      filas: [
        ['Resultados', 'Ingresos', informes.resultados.ingresos.toFixed(2)],
        ['Resultados', 'Costos', informes.resultados.costos.toFixed(2)],
        ['Resultados', 'Gastos', informes.resultados.gastos.toFixed(2)],
        ['Resultados', 'Utilidad neta', informes.resultados.utilidadNeta.toFixed(2)],
        ['Balance', 'Activo', informes.balance.activo.toFixed(2)],
        ['Balance', 'Pasivo', informes.balance.pasivo.toFixed(2)],
        ['Balance', 'Capital', informes.balance.capital.toFixed(2)],
        ['Balance', 'Total pasivo y capital', informes.balance.totalPasivoCapital.toFixed(2)],
        ['Balance', 'Diferencia de cuadre', informes.balance.diferencia.toFixed(2)],
      ],
    };
    return null;
  }

  // Exporta exactamente el rango mostrado: si el usuario cambió fechas sin actualizar, recarga antes de exportar.
  async function rangoParaExportar(): Promise<{ desde: string; hasta: string } | null> {
    if (desde !== aplicado.desde || hasta !== aplicado.hasta) return cargar(vista);
    return aplicado;
  }

  async function exportarPdf() {
    const rango = await rangoParaExportar();
    if (!rango) return;
    const tabla = tablaExportable();
    if (!tabla) return;
    const { jsPDF } = await import('jspdf');
    const autoTable = (await import('jspdf-autotable')).default;
    const documento = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
    documento.setFontSize(13);
    documento.text(`Compusystem · Finanzas · ${tabla.titulo}`, 14, 16);
    documento.setFontSize(9);
    documento.text(`Periodo ${rango.desde} a ${rango.hasta} · Quetzales (GTQ)`, 14, 22);
    autoTable(documento, { head: [tabla.encabezados], body: tabla.filas, startY: 28, styles: { fontSize: 8 } });
    documento.save(`finanzas-${vista}.pdf`);
  }

  async function exportarExcel() {
    const rango = await rangoParaExportar();
    if (!rango) return;
    const tabla = tablaExportable();
    if (!tabla) return;
    const archivo = construirXlsx({ nombre: 'Informe', encabezados: tabla.encabezados, filas: tabla.filas });
    const contenido = new ArrayBuffer(archivo.length);
    new Uint8Array(contenido).set(archivo);
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(new Blob([contenido], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    enlace.download = `finanzas-${vista}.xlsx`;
    enlace.click();
    URL.revokeObjectURL(enlace.href);
  }

  return <div className="fin-seccion">
    <header className="fin-heading">
      <div>
        <span className="fin-eyebrow">MÓDULO FINANZAS</span>
        <h1>Contabilidad</h1>
        <p>Plan de cuentas, libro diario, mayor, balance de saldos, estado de resultados y balance general con exportación a PDF y Excel.</p>
      </div>
      <div className="fin-controles">
        <label>Desde<input type="date" value={desde} onChange={(evento) => setDesde(evento.target.value)} /></label>
        <label>Hasta<input type="date" value={hasta} onChange={(evento) => setHasta(evento.target.value)} /></label>
        <button className="fin-boton" type="button" disabled={busy} onClick={() => void cargar(vista)}>{busy ? 'Cargando…' : 'Actualizar vista'}</button>
      </div>
    </header>
    <nav className="fin-pestanas" aria-label="Vistas contables">
      {VISTAS.map((opcion) => <button key={opcion.clave} type="button" className={`fin-pestana${vista === opcion.clave ? ' active' : ''}`} onClick={() => setVista(opcion.clave)}>{opcion.etiqueta}</button>)}
    </nav>
    {error ? <p className="fin-aviso fin-error">{error}</p> : null}
    {aviso ? <p className="fin-aviso fin-nota">{aviso}</p> : null}

    {vista === 'informes' ? (informes ? <section className="fin-grid">
      <article className="fin-card">
        <h2>Estado de resultados</h2>
        <div className="fin-modulo-lista">
          <div><span>Ingresos</span><strong className="fin-mono">{quetzal(informes.resultados.ingresos)}</strong></div>
          <div><span>Costos</span><strong className="fin-mono">{quetzal(informes.resultados.costos)}</strong></div>
          <div><span>Gastos</span><strong className="fin-mono">{quetzal(informes.resultados.gastos)}</strong></div>
          <div><span>Utilidad neta</span><strong className="fin-mono">{quetzal(informes.resultados.utilidadNeta)}</strong></div>
        </div>
      </article>
      <article className="fin-card">
        <h2>Balance general</h2>
        <div className="fin-modulo-lista">
          <div><span>Activo</span><strong className="fin-mono">{quetzal(informes.balance.activo)}</strong></div>
          <div><span>Pasivo</span><strong className="fin-mono">{quetzal(informes.balance.pasivo)}</strong></div>
          <div><span>Capital</span><strong className="fin-mono">{quetzal(informes.balance.capital)}</strong></div>
          <div><span>Utilidad del periodo</span><strong className="fin-mono">{quetzal(informes.balance.utilidadNeta)}</strong></div>
          <div><span>Total pasivo y capital</span><strong className="fin-mono">{quetzal(informes.balance.totalPasivoCapital)}</strong></div>
          <div><span>Cuadre</span><strong className="fin-mono">{informes.balance.cuadra ? 'Cuadra' : `Diferencia ${quetzal(informes.balance.diferencia)}`}</strong></div>
        </div>
      </article>
    </section> : <p className="fin-vacio">Cargando los informes del periodo…</p>) : null}

    {vista === 'cuentas' ? (cuentas.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
      <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Movimientos</th><th>Estado</th></tr></thead>
      <tbody>{cuentas.map((cuenta) => <tr key={cuenta.id}>
        <td className="fin-mono">{cuenta.codigo}</td><td>{cuenta.nombre}</td><td>{TIPOS[cuenta.tipo] ?? cuenta.tipo}</td>
        <td>{cuenta.permite_movimientos ? 'Permite' : 'Agrupa'}</td><td>{cuenta.activa ? 'Activa' : 'Inactiva'}</td>
      </tr>)}</tbody>
    </table></div> : <p className="fin-vacio">No hay cuentas configuradas en el catálogo.</p>) : null}

    {vista === 'diario' ? (asientos.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
      <thead><tr><th>Fecha</th><th>Asiento</th><th>Descripción</th><th>Origen</th><th>Estado</th><th>Partidas</th></tr></thead>
      <tbody>{asientos.map((asiento) => <tr key={asiento.id}>
        <td className="fin-mono">{asiento.fecha}</td>
        <td className="fin-mono">#{asiento.id}</td>
        <td>{asiento.descripcion}</td>
        <td>{asiento.origen_modulo}<small> · {asiento.origen_id}</small></td>
        <td>{asiento.estado === 'contabilizado' ? `Contabilizado${asiento.reversa_de_id ? ` (reversa de #${asiento.reversa_de_id})` : ''}` : 'Borrador'}</td>
        <td><div className="fin-partidas">{(asiento.finanzas_partidas ?? []).map((partida, indice) => <span key={indice} className="fin-mono">{partida.finanzas_cuentas?.codigo ?? ''} · D {numero(partida.debe).toFixed(2)} · H {numero(partida.haber).toFixed(2)}</span>)}</div></td>
      </tr>)}</tbody>
    </table></div> : <p className="fin-vacio">No hay asientos en el rango seleccionado.</p>) : null}

    {vista === 'mayor' ? (mayor.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
      <thead><tr><th>Fecha</th><th>Asiento</th><th>Cuenta</th><th>Descripción</th><th>Debe</th><th>Haber</th></tr></thead>
      <tbody>{mayor.map((fila, indice) => <tr key={`${fila.asiento_id}-${indice}`}>
        <td className="fin-mono">{fila.fecha}</td>
        <td className="fin-mono">#{fila.asiento_id}</td>
        <td>{fila.cuenta_codigo} {fila.cuenta_nombre}</td>
        <td>{fila.descripcion}</td>
        <td className="fin-mono">{quetzal(fila.debe)}</td>
        <td className="fin-mono">{quetzal(fila.haber)}</td>
      </tr>)}</tbody>
    </table></div> : <p className="fin-vacio">El libro mayor no tiene movimientos contabilizados en el rango.</p>) : null}

    {vista === 'saldos' ? (saldos.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
      <thead><tr><th>Código</th><th>Cuenta</th><th>Tipo</th><th>Debe</th><th>Haber</th><th>Saldo</th></tr></thead>
      <tbody>{saldos.map((fila) => <tr key={fila.codigo}>
        <td className="fin-mono">{fila.codigo}</td><td>{fila.nombre}</td><td>{TIPOS[fila.tipo] ?? fila.tipo}</td>
        <td className="fin-mono">{quetzal(fila.total_debe)}</td><td className="fin-mono">{quetzal(fila.total_haber)}</td><td className="fin-mono">{quetzal(fila.saldo)}</td>
      </tr>)}</tbody>
    </table></div> : <p className="fin-vacio">No hay saldos para mostrar.</p>) : null}

    {vista === 'periodos' ? <>
      <div className="fin-controles">
        <button className="fin-boton" type="button" disabled={busy} onClick={abrirMesActual}>Abrir periodo mensual actual</button>
      </div>
      {periodos.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
        <thead><tr><th>Tipo</th><th>Inicio</th><th>Fin</th><th>Estado</th><th>Acción</th></tr></thead>
        <tbody>{periodos.map((periodo) => <tr key={periodo.id}>
          <td>{periodo.tipo}</td><td className="fin-mono">{periodo.fecha_inicio}</td><td className="fin-mono">{periodo.fecha_fin}</td>
          <td>{periodo.estado === 'abierto' ? 'Abierto' : 'Cerrado'}</td>
          <td>{periodo.estado === 'abierto' ? <button className="fin-boton-secundario" type="button" disabled={busy} onClick={cerrarPeriodo(periodo.id)}>Cerrar</button> : '—'}</td>
        </tr>)}</tbody>
      </table></div> : <p className="fin-vacio">No hay periodos contables registrados. Abre el periodo mensual antes de registrar asientos.</p>}
    </> : null}

    <div className="fin-controles">
      <button className="fin-boton" type="button" onClick={() => void exportarPdf()}>Exportar PDF</button>
      <button className="fin-boton-secundario" type="button" onClick={() => void exportarExcel()}>Exportar Excel (.xlsx)</button>
    </div>
    <p className="fin-aviso fin-nota">{MENSAJE_IVA_PENDIENTE}</p>
    <p className="fin-nota-pie">El libro mayor y el balance de saldos provienen de vistas de solo lectura sobre asientos contabilizados. Ningún informe escribe en el libro; las correcciones se hacen con reversión.</p>
  </div>;
}
