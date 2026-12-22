import { createClient } from '@/lib/supabase/server';
import { fechaActualGuatemala } from '@/lib/finanzasIngresos';
import { ETIQUETAS_MODULO, numero, quetzal } from '@/lib/finanzasReportes';
import RegistrosManager, { type CuentaOpcion, type RegistroFila } from '../registros-manager';

type FilaCosto = {
  id: number;
  fecha: string;
  descripcion: string;
  pagado_a: string | null;
  monto: number | string;
  asiento_id: number | null;
  finanzas_cuentas: { codigo: string; nombre: string } | null;
};

type CuentaCatalogo = { id: number; codigo: string; nombre: string };
type FilaMayorCosto = {
  asiento_id: number;
  fecha: string;
  descripcion: string;
  origen_modulo: string;
  origen_id: string;
  cuenta_codigo: string;
  cuenta_nombre: string;
  tipo: string;
  debe: number | string;
  haber: number | string;
};

const cuentaTexto = (valor: unknown): string => {
  const uno = (Array.isArray(valor) ? valor[0] : valor) as { codigo?: string; nombre?: string } | undefined | null;
  return uno ? `${uno.codigo ?? ''} ${uno.nombre ?? ''}`.trim() : '';
};

export default async function CostosPage() {
  const supabase = await createClient();
  const [cuentas, costos, costosMayor] = await Promise.all([
    supabase.from('finanzas_cuentas').select('id,codigo,nombre').eq('tipo', 'costo').eq('activa', true).eq('permite_movimientos', true).order('codigo'),
    supabase.from('finanzas_costos')
      .select('id,fecha,descripcion,pagado_a,monto,asiento_id,finanzas_cuentas(codigo,nombre)')
      .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(300),
    supabase.from('finanzas_libro_mayor')
      .select('asiento_id,fecha,descripcion,origen_modulo,origen_id,cuenta_codigo,cuenta_nombre,tipo,debe,haber')
      .eq('tipo', 'costo')
      .order('fecha', { ascending: false }).order('asiento_id', { ascending: false }).limit(500),
  ]);
  const error = cuentas.error || costos.error || costosMayor.error;
  if (error) return <p className="fin-aviso fin-error">No se pudo cargar la sección de costos. Inténtalo de nuevo.</p>;
  const opciones = ((cuentas.data ?? []) as unknown as CuentaCatalogo[]).map((cuenta) => ({
    id: Number(cuenta.id),
    codigo: cuenta.codigo,
    nombre: cuenta.nombre,
  })) as CuentaOpcion[];
  const filas = ((costos.data ?? []) as unknown as FilaCosto[]).map((fila) => ({
    id: fila.id,
    fecha: fila.fecha,
    descripcion: fila.descripcion,
    pagado_a: fila.pagado_a,
    monto: numero(fila.monto),
    asiento_id: fila.asiento_id,
    cuenta: cuentaTexto(fila.finanzas_cuentas),
  })) as RegistroFila[];

  const derivados = ((costosMayor.data ?? []) as unknown as FilaMayorCosto[])
    .map((fila) => {
      const debe = numero(fila.debe);
      const haber = numero(fila.haber);
      const monto = numero(debe - haber);
      return { ...fila, monto };
    })
    .filter((fila) => fila.monto !== 0);

  const derivadosInstalaciones = derivados.filter((fila) => fila.origen_modulo === 'instalacion');
  const otrosDerivados = derivados.filter((fila) => fila.origen_modulo !== 'instalacion' && fila.origen_modulo !== 'manual');

  return <div className="fin-seccion">
    <RegistrosManager
      titulo="Costos"
      descripcion="Registra costos manuales del periodo con fecha, descripción, monto y cuenta de costo. El alta genera su asiento ligado a caja. Los costos automáticos de Instalaciones se muestran aparte y provienen del libro mayor, sin duplicar registros manuales."
      endpoint="/api/finanzas/costos"
      claveLista="costos"
      columnas={{ fecha: 'Fecha', monto: 'Monto' }}
      etiquetaCuenta="Cuenta de costo"
      filas={filas}
      cuentas={opciones}
      hoy={fechaActualGuatemala()}
      permitirDestinatario
    />

    <section className="fin-card" aria-label="Costos de instalaciones derivados del libro mayor">
      <h2>Costos de Instalaciones (derivados del libro mayor)</h2>
      <p className="fin-nota-pie" style={{ marginTop: 0 }}>Se listan asientos de costo del módulo Instalaciones contabilizados en el libro mayor. No se duplican en <code>finanzas_costos</code> manuales.</p>
      {derivadosInstalaciones.length ? <div className="fin-tabla-wrap"><table className="fin-tabla">
        <thead><tr><th>Fecha</th><th>Descripción</th><th>Monto</th><th>Cuenta</th><th>Origen</th><th>Asiento</th></tr></thead>
        <tbody>{derivadosInstalaciones.map((fila) => <tr key={`${fila.asiento_id}-${fila.origen_id}-${fila.cuenta_codigo}`}>
          <td className="fin-mono">{fila.fecha}</td>
          <td>{fila.descripcion}</td>
          <td className="fin-mono">{quetzal(fila.monto)}</td>
          <td>{fila.cuenta_codigo} {fila.cuenta_nombre}</td>
          <td>{ETIQUETAS_MODULO[fila.origen_modulo] ?? fila.origen_modulo}<small> · {fila.origen_id}</small></td>
          <td className="fin-mono">#{fila.asiento_id}</td>
        </tr>)}</tbody>
      </table></div> : <p className="fin-vacio">No hay costos de Instalaciones contabilizados en el libro mayor.</p>}
    </section>

    {otrosDerivados.length ? <section className="fin-card" aria-label="Otros costos derivados del libro mayor">
      <h2>Otros costos contabilizados (libro mayor)</h2>
      <p className="fin-nota-pie" style={{ marginTop: 0 }}>Costos de otros módulos/orígenes visibles en el libro mayor (solo lectura).</p>
      <div className="fin-tabla-wrap"><table className="fin-tabla">
        <thead><tr><th>Fecha</th><th>Descripción</th><th>Monto</th><th>Cuenta</th><th>Origen</th><th>Asiento</th></tr></thead>
        <tbody>{otrosDerivados.map((fila) => <tr key={`${fila.asiento_id}-${fila.origen_id}-${fila.cuenta_codigo}-otro`}>
          <td className="fin-mono">{fila.fecha}</td>
          <td>{fila.descripcion}</td>
          <td className="fin-mono">{quetzal(fila.monto)}</td>
          <td>{fila.cuenta_codigo} {fila.cuenta_nombre}</td>
          <td>{ETIQUETAS_MODULO[fila.origen_modulo] ?? fila.origen_modulo}<small> · {fila.origen_id}</small></td>
          <td className="fin-mono">#{fila.asiento_id}</td>
        </tr>)}</tbody>
      </table></div>
    </section> : null}
  </div>;
}
