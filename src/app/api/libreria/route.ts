import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

async function authorize() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: 'Inicia sesión.' }, { status: 401 }) };
  const { data: profile } = await supabase.from('perfiles').select('rol').eq('id', user.id).eq('activo', true).maybeSingle();
  if (!profile || !['admin', 'ventas'].includes(profile.rol)) return { error: NextResponse.json({ error: 'No tienes acceso a Librería.' }, { status: 403 }) };
  return { supabase, user };
}

export async function GET() {
  const auth = await authorize(); if ('error' in auth) return auth.error;
  const [articles, sales] = await Promise.all([
    auth.supabase.from('libreria_articulos').select('*').eq('activo', true).order('nombre').limit(1000),
    auth.supabase.from('libreria_ventas').select('id,numero,total,notas,creado_en,libreria_venta_detalles(nombre_articulo,cantidad,precio_unitario,subtotal)').order('creado_en', { ascending: false }).limit(100),
  ]);
  if (articles.error || sales.error) return NextResponse.json({ error: articles.error?.message || sales.error?.message }, { status: 500 });
  return NextResponse.json({ articulos: articles.data ?? [], ventas: sales.data ?? [] });
}

export async function POST(request: Request) {
  const auth = await authorize(); if ('error' in auth) return auth.error;
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 }); }

  if (body.accion === 'venta') {
    if (!Array.isArray(body.items)) return NextResponse.json({ error: 'Agrega artículos a la venta.' }, { status: 400 });
    const { data, error } = await auth.supabase.rpc('libreria_registrar_venta', { p_items: body.items, p_notas: typeof body.notas === 'string' ? body.notas : null });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ venta: data }, { status: 201 });
  }

  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  const precio = Number(body.precio_venta), existencias = Number(body.existencias);
  if (!nombre || !Number.isFinite(precio) || precio < 0 || !Number.isInteger(existencias) || existencias < 0) {
    return NextResponse.json({ error: 'Revisa nombre, precio y existencias.' }, { status: 400 });
  }
  const values = {
    codigo: typeof body.codigo === 'string' ? body.codigo.trim() || null : null,
    nombre, descripcion: typeof body.descripcion === 'string' ? body.descripcion.trim() || null : null,
    categoria: typeof body.categoria === 'string' ? body.categoria.trim() || null : null,
    precio_venta: precio, existencias, imagen_url: typeof body.imagen_url === 'string' ? body.imagen_url : null,
    actualizado_en: new Date().toISOString(),
  };
  const id = Number(body.id);
  const query = Number.isSafeInteger(id) && id > 0
    ? auth.supabase.from('libreria_articulos').update(values).eq('id', id)
    : auth.supabase.from('libreria_articulos').insert({ ...values, creado_por: auth.user.id });
  const { data, error } = await query.select().single();
  if (error) return NextResponse.json({ error: error.code === '23505' ? 'Ya existe un artículo con ese código.' : error.message }, { status: 400 });
  return NextResponse.json({ articulo: data }, { status: 201 });
}
