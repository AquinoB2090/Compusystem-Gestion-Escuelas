// Adaptador de Supabase para el servicio de ingresos de Fase 2.
// Solo invoca RPCs de Fase 1 y consulta tablas existentes; no ejecuta SQL ni escribe en producción.
import type { FinanzasOrigen } from './finanzas';
import {
  CUENTAS_INGRESO,
  CUENTA_COSTO_VENTAS,
  esISODate,
  type AdaptadorCostosInstalaciones,
  type AdaptadorIngresos,
  type AsientoIngreso,
  type ConsumoClienteFuente,
  type CostoParaRegistrar,
  type IngresoParaRegistrar,
  type LiquidacionFuente,
  type SalidaFuente,
  type VentaFuente,
} from './finanzasIngresos';

export interface RespuestaSupabase<T> {
  data: T | null;
  error: { message: string; code?: string } | null;
}

export interface ConsultaSupabase extends PromiseLike<RespuestaSupabase<unknown[]>> {
  eq(columna: string, valor: unknown): ConsultaSupabase;
  in(columna: string, valores: unknown[]): ConsultaSupabase;
  gte(columna: string, valor: unknown): ConsultaSupabase;
  lte(columna: string, valor: unknown): ConsultaSupabase;
  lt(columna: string, valor: unknown): ConsultaSupabase;
  order(columna: string, opciones?: { ascending?: boolean }): ConsultaSupabase;
  range(desde: number, hasta: number): ConsultaSupabase;
  maybeSingle(): PromiseLike<RespuestaSupabase<unknown>>;
  single(): PromiseLike<RespuestaSupabase<unknown>>;
}

export interface ClienteSupabaseFinanzas {
  from(tabla: string): { select(columnas: string): ConsultaSupabase };
  rpc(funcion: string, argumentos?: Record<string, unknown>): PromiseLike<RespuestaSupabase<unknown>>;
}

type Fila = Record<string, unknown>;

const COLUMNAS_LIQUIDACION = 'id,fecha,monto,descripcion';
const COLUMNAS_CONSUMO_CLIENTE = 'id,cliente_id,fecha,descripcion,cantidad,unidad';
const COLUMNAS_VENTA = 'id,numero,total,estado,creado_en';
const COLUMNAS_SALIDA = 'id,numero,fecha_fin,estado,cobrado,invertido,ganancia';
const COLUMNAS_ASIENTO = 'id,fecha,descripcion,origen_modulo,origen_id,estado,reversa_de_id';

function diaSiguiente(fecha: string): string {
  const valor = new Date(`${fecha}T00:00:00.000Z`);
  valor.setUTCDate(valor.getUTCDate() + 1);
  return valor.toISOString().slice(0, 10);
}

function inicioGuatemala(fecha: string): string {
  return `${fecha}T00:00:00-06:00`;
}

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor : typeof valor === 'number' ? String(valor) : '';
}

function idPositivo(valor: unknown): number | null {
  const id = Number(valor);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function numeroFila(valor: unknown): string | number | null {
  if (typeof valor === 'string') return valor;
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor;
  return null;
}

function valorMonetario(valor: unknown): number | string | null {
  return typeof valor === 'number' || typeof valor === 'string' || valor === null ? valor : null;
}

function lanzarSiError(respuesta: RespuestaSupabase<unknown>): void {
  if (respuesta.error) throw new Error(respuesta.error.message || 'Error de Supabase.');
}

const TAMANO_PAGINA_SUPABASE = 1000;

function filas(respuesta: RespuestaSupabase<unknown>): Fila[] {
  lanzarSiError(respuesta);
  return Array.isArray(respuesta.data) ? respuesta.data as Fila[] : [];
}

async function listarTodasLasFilas(
  construirConsulta: (desde: number, hasta: number) => ConsultaSupabase,
  tamanoPagina = TAMANO_PAGINA_SUPABASE,
): Promise<Fila[]> {
  const resultado: Fila[] = [];
  for (let desde = 0; ; desde += tamanoPagina) {
    const respuesta = await construirConsulta(desde, desde + tamanoPagina - 1);
    const pagina = filas(respuesta);
    resultado.push(...pagina);
    if (pagina.length < tamanoPagina) return resultado;
  }
}

function filaUnica(respuesta: RespuestaSupabase<unknown>): Fila | null {
  lanzarSiError(respuesta);
  return respuesta.data && typeof respuesta.data === 'object' ? respuesta.data as Fila : null;
}

function liquidacionDe(fila: Fila): LiquidacionFuente {
  return {
    id: idPositivo(fila.id) ?? 0,
    fecha: texto(fila.fecha),
    monto: valorMonetario(fila.monto) ?? 0,
    descripcion: typeof fila.descripcion === 'string' ? fila.descripcion : null,
  };
}

function consumoClienteDe(fila: Fila): ConsumoClienteFuente {
  const unidad = texto(fila.unidad);
  return {
    id: idPositivo(fila.id) ?? 0,
    cliente_id: idPositivo(fila.cliente_id) ?? 0,
    fecha: texto(fila.fecha),
    descripcion: typeof fila.descripcion === 'string' ? fila.descripcion : null,
    cantidad: valorMonetario(fila.cantidad) ?? 0,
    unidad: unidad === 'fotocopias' ? 'fotocopias' : 'quetzales',
  };
}

function ventaDe(fila: Fila): VentaFuente {
  return {
    id: idPositivo(fila.id) ?? 0,
    numero: numeroFila(fila.numero),
    total: valorMonetario(fila.total) ?? 0,
    estado: texto(fila.estado),
    creado_en: texto(fila.creado_en),
  };
}

function salidaDe(fila: Fila): SalidaFuente {
  return {
    id: idPositivo(fila.id) ?? 0,
    numero: numeroFila(fila.numero),
    fecha_fin: typeof fila.fecha_fin === 'string' ? fila.fecha_fin : null,
    estado: texto(fila.estado),
    cobrado: valorMonetario(fila.cobrado),
    invertido: valorMonetario(fila.invertido ?? null),
    ganancia: valorMonetario(fila.ganancia ?? null),
  };
}

function asientoDe(fila: Fila): AsientoIngreso {
  return {
    id: idPositivo(fila.id) ?? 0,
    fecha: texto(fila.fecha),
    descripcion: texto(fila.descripcion),
    origenModulo: texto(fila.origen_modulo) as FinanzasOrigen,
    origenId: texto(fila.origen_id),
    estado: texto(fila.estado) === 'contabilizado' ? 'contabilizado' : 'borrador',
    reversaDeId: idPositivo(fila.reversa_de_id),
  };
}

type OpcionesEventoFinanzas = { actorId: string };

async function publicarAsiento(cliente: ClienteSupabaseFinanzas, asientoId: number, evento?: OpcionesEventoFinanzas): Promise<void> {
  const respuesta = await cliente.rpc(evento ? 'finanzas_publicar_asiento_evento' : 'finanzas_publicar_asiento', {
    p_asiento_id: asientoId,
    ...(evento ? { p_actor_id: evento.actorId } : {}),
  });
  lanzarSiError(respuesta);
}

async function registrarMovimiento(
  cliente: ClienteSupabaseFinanzas,
  movimiento: { origenModulo: FinanzasOrigen; origenId: string; fecha: string; descripcion: string; monto: number; partidas: Array<{ cuentaCodigo: string; descripcion: string; debe: number; haber: number }>; },
  cuentas: Record<string, number>,
  evento?: OpcionesEventoFinanzas,
): Promise<number> {
  const caja = cuentas[CUENTAS_INGRESO.caja];
  const cuentasPorCobrar = cuentas[CUENTAS_INGRESO.cuentasPorCobrar];
  const ingresos = cuentas[CUENTAS_INGRESO.ingresos];
  const costoVentas = cuentas[CUENTA_COSTO_VENTAS];
  if (caja === undefined) throw new Error('Falta la cuenta 1.01 del catálogo de Finanzas.');
  const partidas = movimiento.partidas.map((partida) => {
    const cuentaId = partida.cuentaCodigo === CUENTAS_INGRESO.caja
      ? caja
      : partida.cuentaCodigo === CUENTAS_INGRESO.cuentasPorCobrar
        ? cuentasPorCobrar
      : partida.cuentaCodigo === CUENTAS_INGRESO.ingresos
        ? ingresos
        : partida.cuentaCodigo === CUENTA_COSTO_VENTAS
          ? costoVentas
          : null;
    if (cuentaId === undefined || cuentaId === null) {
      throw new Error(`Cuenta no permitida o faltante: ${partida.cuentaCodigo}.`);
    }
    return { cuenta_id: cuentaId, descripcion: partida.descripcion, debe: partida.debe, haber: partida.haber };
  });
  const respuesta = await cliente.rpc(evento ? 'finanzas_registrar_asiento_evento' : 'finanzas_registrar_asiento', {
    ...(evento ? { p_actor_id: evento.actorId } : {}),
    p_fecha: movimiento.fecha,
    p_descripcion: movimiento.descripcion,
    p_origen_modulo: movimiento.origenModulo,
    p_origen_id: movimiento.origenId,
    p_partidas: partidas,
  });
  if (respuesta.error) {
    if (respuesta.error.code === '23505') {
      const existente = await cliente.from('finanzas_asientos')
        .select('id,estado')
        .eq('origen_modulo', movimiento.origenModulo)
        .eq('origen_id', movimiento.origenId)
        .maybeSingle();
      const fila = filaUnica(existente);
      const asientoId = idPositivo(fila?.id);
      if (asientoId !== null) {
        if (texto(fila?.estado) !== 'contabilizado') await publicarAsiento(cliente, asientoId, evento);
        return asientoId;
      }
    }
    lanzarSiError(respuesta);
  }
  const asientoId = idPositivo(respuesta.data);
  if (asientoId === null) throw new Error('No se obtuvo el asiento registrado.');
  return asientoId;
}

export function crearAdaptadorIngresosSupabase(cliente: ClienteSupabaseFinanzas, evento?: OpcionesEventoFinanzas): AdaptadorIngresos {
  return {
    async consumosClientes(desde, hasta) {
      if (!esISODate(desde) || !esISODate(hasta)) throw new Error('Rango de consumos no válido.');
      const filasResultado = await listarTodasLasFilas((inicio, fin) =>
        cliente.from('consumos_clientes')
          .select(COLUMNAS_CONSUMO_CLIENTE)
          .gte('fecha', desde)
          .lte('fecha', hasta)
          .order('id', { ascending: true })
          .range(inicio, fin),
      );
      return filasResultado.map(consumoClienteDe);
    },

    async liquidaciones(desde, hasta) {
      if (!esISODate(desde) || !esISODate(hasta)) throw new Error('Rango de liquidaciones no válido.');
      const filasResultado = await listarTodasLasFilas((inicio, fin) =>
        cliente.from('liquidaciones_clientes')
          .select(COLUMNAS_LIQUIDACION)
          .gte('fecha', desde)
          .lte('fecha', hasta)
          .order('id', { ascending: true })
          .range(inicio, fin),
      );
      return filasResultado.map(liquidacionDe);
    },

    async ventas(desde, hasta) {
      if (!esISODate(desde) || !esISODate(hasta)) throw new Error('Rango de ventas no válido.');
      const filasResultado = await listarTodasLasFilas((inicio, fin) =>
        cliente.from('libreria_ventas')
          .select(COLUMNAS_VENTA)
          .gte('creado_en', inicioGuatemala(desde))
          .lt('creado_en', inicioGuatemala(diaSiguiente(hasta)))
          .order('creado_en', { ascending: true })
          .order('id', { ascending: true })
          .range(inicio, fin),
      );
      return filasResultado.map(ventaDe);
    },

    async salidas(desde, hasta) {
      if (!esISODate(desde) || !esISODate(hasta)) throw new Error('Rango de salidas no válido.');
      const filasResultado = await listarTodasLasFilas((inicio, fin) =>
        cliente.from('instalaciones_salidas')
          .select(COLUMNAS_SALIDA)
          .gte('fecha_fin', inicioGuatemala(desde))
          .lt('fecha_fin', inicioGuatemala(diaSiguiente(hasta)))
          .order('fecha_fin', { ascending: true })
          .order('id', { ascending: true })
          .range(inicio, fin),
      );
      return filasResultado.map(salidaDe);
    },

    async liquidacionPorId(id) {
      const respuesta = await cliente.from('liquidaciones_clientes')
        .select(COLUMNAS_LIQUIDACION)
        .eq('id', id)
        .maybeSingle();
      const fila = filaUnica(respuesta);
      return fila ? liquidacionDe(fila) : null;
    },

    async consumoClientePorId(id) {
      const respuesta = await cliente.from('consumos_clientes')
        .select(COLUMNAS_CONSUMO_CLIENTE)
        .eq('id', id)
        .maybeSingle();
      const fila = filaUnica(respuesta);
      return fila ? consumoClienteDe(fila) : null;
    },

    async ventaPorId(id) {
      const respuesta = await cliente.from('libreria_ventas')
        .select(COLUMNAS_VENTA)
        .eq('id', id)
        .maybeSingle();
      const fila = filaUnica(respuesta);
      return fila ? ventaDe(fila) : null;
    },

    async salidaPorId(id) {
      const respuesta = await cliente.from('instalaciones_salidas')
        .select(COLUMNAS_SALIDA)
        .eq('id', id)
        .maybeSingle();
      const fila = filaUnica(respuesta);
      return fila ? salidaDe(fila) : null;
    },

    async cuentas() {
      const respuesta = await cliente.from('finanzas_cuentas')
        .select('codigo,id')
        .in('codigo', [CUENTAS_INGRESO.caja, CUENTAS_INGRESO.cuentasPorCobrar, CUENTAS_INGRESO.ingresos, CUENTA_COSTO_VENTAS]);
      const resultado: Record<string, number> = {};
      for (const fila of filas(respuesta)) {
        const codigo = texto(fila.codigo);
        const id = idPositivo(fila.id);
        if (codigo && id !== null) resultado[codigo] = id;
      }
      return resultado;
    },

    async asientos(modulos) {
      const filasResultado = await listarTodasLasFilas((inicio, fin) =>
        cliente.from('finanzas_asientos')
          .select(COLUMNAS_ASIENTO)
          .in('origen_modulo', [...modulos])
          .order('id', { ascending: true })
          .range(inicio, fin),
      );
      return filasResultado.map(asientoDe);
    },

    async registrar(ingreso: IngresoParaRegistrar, cuentas) {
      if (cuentas[CUENTAS_INGRESO.ingresos] === undefined) throw new Error('Faltan las cuentas 1.01 y 4.01 del catálogo de Finanzas.');
      return registrarMovimiento(cliente, ingreso, cuentas, evento);
    },

    async publicar(asientoId) {
      await publicarAsiento(cliente, asientoId, evento);
    },

    async revertir(asientoId, fecha, motivo) {
      const respuesta = await cliente.rpc(evento ? 'finanzas_revertir_asiento_evento' : 'finanzas_revertir_asiento', {
        ...(evento ? { p_actor_id: evento.actorId } : {}),
        p_asiento_id: asientoId,
        p_fecha: fecha,
        p_motivo: motivo,
      });
      lanzarSiError(respuesta);
      const reversaId = idPositivo(respuesta.data);
      if (reversaId === null) throw new Error('No se obtuvo la reversión registrada.');
      return reversaId;
    },
  };
}

export function crearAdaptadorCostosInstalacionesSupabase(cliente: ClienteSupabaseFinanzas, evento?: OpcionesEventoFinanzas): AdaptadorCostosInstalaciones {
  return {
    async salidas(desde, hasta) {
      if (!esISODate(desde) || !esISODate(hasta)) throw new Error('Rango de salidas no válido.');
      const filasResultado = await listarTodasLasFilas((inicio, fin) =>
        cliente.from('instalaciones_salidas')
          .select(COLUMNAS_SALIDA)
          .gte('fecha_fin', inicioGuatemala(desde))
          .lt('fecha_fin', inicioGuatemala(diaSiguiente(hasta)))
          .order('fecha_fin', { ascending: true })
          .order('id', { ascending: true })
          .range(inicio, fin),
      );
      return filasResultado.map(salidaDe);
    },
    async salidaPorId(id) {
      const respuesta = await cliente.from('instalaciones_salidas').select(COLUMNAS_SALIDA).eq('id', id).maybeSingle();
      const fila = filaUnica(respuesta);
      return fila ? salidaDe(fila) : null;
    },
    async cuentas() {
      const respuesta = await cliente.from('finanzas_cuentas').select('codigo,id').in('codigo', [CUENTAS_INGRESO.caja, CUENTA_COSTO_VENTAS]);
      const resultado: Record<string, number> = {};
      for (const fila of filas(respuesta)) {
        const codigo = texto(fila.codigo);
        const id = idPositivo(fila.id);
        if (codigo && id !== null) resultado[codigo] = id;
      }
      return resultado;
    },
    async asientos(modulos) {
      const filasResultado = await listarTodasLasFilas((inicio, fin) =>
        cliente.from('finanzas_asientos')
          .select(COLUMNAS_ASIENTO)
          .in('origen_modulo', [...modulos])
          .order('id', { ascending: true })
          .range(inicio, fin),
      );
      return filasResultado.map(asientoDe);
    },
    async registrar(costo: CostoParaRegistrar, cuentas) {
      if (cuentas[CUENTA_COSTO_VENTAS] === undefined) throw new Error('Falta la cuenta 5.01 del catálogo de Finanzas.');
      return registrarMovimiento(cliente, costo, cuentas, evento);
    },
    async publicar(asientoId) { await publicarAsiento(cliente, asientoId, evento); },
    async revertir(asientoId, fecha, motivo) {
      const respuesta = await cliente.rpc(evento ? 'finanzas_revertir_asiento_evento' : 'finanzas_revertir_asiento', {
        ...(evento ? { p_actor_id: evento.actorId } : {}),
        p_asiento_id: asientoId,
        p_fecha: fecha,
        p_motivo: motivo,
      });
      lanzarSiError(respuesta);
      const reversaId = idPositivo(respuesta.data);
      if (reversaId === null) throw new Error('No se obtuvo la reversión registrada.');
      return reversaId;
    },
  };
}
