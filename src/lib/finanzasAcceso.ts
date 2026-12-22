// Autorización y utilidades de servidor para las APIs de Finanzas (Fase 3).
// La sesión autenticada consulta tablas/RPC con RLS; el cliente con clave secreta
// solo respalda los registros que Fase 1 dejó sin RPC de escritura.
import { NextResponse } from 'next/server';
import { createClient as crearClienteServicio, type SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { esISODate } from './finanzasIngresos';

export type SesionFinanzas = Awaited<ReturnType<typeof createClient>>;
type ClienteServicio = SupabaseClient;

export type AccesoFinanzas =
  | { session: SesionFinanzas; admin: ClienteServicio; userId: string }
  | { error: NextResponse };

export interface PartidaAsiento {
  cuenta_id: number;
  descripcion: string;
  debe: number;
  haber: number;
}

export async function autorizarFinanzas(): Promise<AccesoFinanzas> {
  const session = await createClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: 'Inicia sesión para continuar.' }, { status: 401 }) };
  const { data: perfil } = await session.from('perfiles').select('rol').eq('id', user.id).eq('activo', true).maybeSingle();
  if (perfil?.rol !== 'admin') {
    return { error: NextResponse.json({ error: 'Solo administración puede usar Finanzas.' }, { status: 403 }) };
  }
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const clave = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !clave) {
    return { error: NextResponse.json({ error: 'Falta configurar la clave secreta de Supabase en el servidor.' }, { status: 503 }) };
  }
  const admin = crearClienteServicio(url, clave, { auth: { autoRefreshToken: false, persistSession: false } });
  return { session, admin, userId: user.id };
}

export function textoFin(valor: unknown, maximo = 500): string {
  return typeof valor === 'string' ? valor.trim().slice(0, maximo) : '';
}

export function montoFin(valor: unknown): number | null {
  const monto = Number(valor);
  if (!Number.isFinite(monto) || monto <= 0 || monto > 9_999_999_999.99) return null;
  return Math.round((monto + Number.EPSILON) * 100) / 100;
}

export function porcentajeFin(valor: unknown): number | null {
  const porcentaje = Number(valor);
  if (!Number.isFinite(porcentaje) || porcentaje < 0 || porcentaje > 100) return null;
  return Math.round((porcentaje + Number.EPSILON) * 100) / 100;
}

export function idFin(valor: unknown): number | null {
  const id = Number(valor);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function rangoFin(desde: unknown, hasta: unknown): { desde: string | null; hasta: string | null; error: string | null } {
  const validoDesde = typeof desde === 'string' && esISODate(desde) ? desde : null;
  const validoHasta = typeof hasta === 'string' && esISODate(hasta) ? hasta : null;
  if (validoDesde && validoHasta && validoDesde > validoHasta) {
    return { desde: null, hasta: null, error: 'La fecha de inicio no puede ser posterior a la fecha de fin.' };
  }
  return { desde: validoDesde, hasta: validoHasta, error: null };
}

export interface CuentaFinanzas {
  id: number;
  codigo: string;
  nombre: string;
  tipo: string;
}

export async function cuentaPorId(session: SesionFinanzas, cuentaId: number, tipoEsperado: string): Promise<CuentaFinanzas | null> {
  const { data, error } = await session.from('finanzas_cuentas')
    .select('id,codigo,nombre,tipo,permite_movimientos,activa')
    .eq('id', cuentaId)
    .maybeSingle();
  if (error || !data) return null;
  if (data.tipo !== tipoEsperado || !data.activa || !data.permite_movimientos) return null;
  return { id: data.id, codigo: data.codigo, nombre: data.nombre, tipo: data.tipo };
}

export async function cuentaCaja(session: SesionFinanzas): Promise<number | null> {
  const { data, error } = await session.from('finanzas_cuentas').select('id').eq('codigo', '1.01').maybeSingle();
  if (error || !data) return null;
  return Number(data.id) || null;
}

export async function registrarAsientoFinanzas(
  session: SesionFinanzas,
  opciones: { fecha: string; descripcion: string; origenId: string; partidas: PartidaAsiento[] },
): Promise<number> {
  const { data, error } = await session.rpc('finanzas_registrar_asiento', {
    p_fecha: opciones.fecha,
    p_descripcion: opciones.descripcion,
    p_origen_modulo: 'manual',
    p_origen_id: opciones.origenId,
    p_partidas: opciones.partidas,
  });
  if (error) throw new Error(error.message || 'No se pudo contabilizar el asiento.');
  const asientoId = idFin(data);
  if (asientoId === null) throw new Error('No se obtuvo el asiento contabilizado.');
  return asientoId;
}

export const errorDe = (error: unknown): string =>
  error instanceof Error ? error.message : 'No se pudo completar la operación.';
