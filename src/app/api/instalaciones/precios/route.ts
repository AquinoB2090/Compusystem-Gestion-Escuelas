import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/supabase/admin';

const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
export async function POST(request: Request) {
  const admin = await requireAdmin();
  if ('error' in admin) return admin.error;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid body');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'La solicitud no contiene datos válidos.' }, { status: 400 });
  }

  const nombre = text(body.nombre, 1000);
  const precioCompra = Number(body.precio_compra);
  const porcentajeGanancia = Number(body.porcentaje_ganancia);
  const precioVenta = Math.round(precioCompra * (1 + porcentajeGanancia / 100) * 100) / 100;

  if (!nombre || !Number.isFinite(precioCompra) || precioCompra < 0 || precioCompra > 10_000_000
    || !Number.isFinite(porcentajeGanancia) || porcentajeGanancia < 0 || porcentajeGanancia > 9999
    || !Number.isFinite(precioVenta) || precioVenta < 0 || precioVenta > 10_000_000) {
    return NextResponse.json({ error: 'Ingresa el nombre, el precio de compra y un porcentaje de ganancia v\u00e1lido.' }, { status: 400 });
  }

  const { data: categories, error: categoryError } = await admin.db.from('categorias').select('id,nombre').order('id');
  if (categoryError || !categories?.length) return NextResponse.json({ error: 'No hay una categoría disponible para registrar el producto.' }, { status: 500 });
  const category = categories.find((row) => row.nombre.toLocaleLowerCase('es-GT') === 'otros') || categories[0];

  const { data: productId, error: productError } = await admin.db.rpc('upsert_producto', {
    p_categoria: category.nombre,
    p_marca: null,
    p_modelo: null,
    p_nombre: nombre,
    p_descripcion: null,
    p_especificaciones: {},
  });
  if (productError || !productId) {
    console.error('No se pudo crear el producto manual:', productError?.message);
    return NextResponse.json({ error: 'No se pudo guardar el producto.' }, { status: 500 });
  }

  const { error: priceError } = await admin.db.from('precios').insert({
    producto_id: productId,
    proveedor_id: null,
    documento_id: null,
    tipo: 'lista',
    precio: precioCompra,
    precio_venta: precioVenta,
    moneda: 'GTQ',
    incluye_iva: null,
    vigente_hasta: null,
    condiciones: null,
    confianza: 1,
    estado: 'aprobado',
  });
  if (priceError) {
    console.error('No se pudo guardar el precio manual:', priceError.message);
    return NextResponse.json({ error: 'El producto se creó, pero no se pudo guardar su precio. Puedes volver a intentarlo.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function PATCH(request: Request) {
  const admin = await requireAdmin();
  if ('error' in admin) return admin.error;
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid body');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'La solicitud no contiene datos válidos.' }, { status: 400 });
  }
  const priceId = Number(body.precio_id);
  const name = text(body.nombre, 1000);
  const precioCompra = Number(body.precio_compra);
  const precioVenta = Number(body.precio_venta);
  if (!Number.isSafeInteger(priceId) || priceId < 1 || !name
    || !Number.isFinite(precioCompra) || precioCompra < 0 || precioCompra > 10_000_000
    || !Number.isFinite(precioVenta) || precioVenta < 0 || precioVenta > 10_000_000) {
    return NextResponse.json({ error: 'Ingresa el nombre, el precio de compra y el precio de venta.' }, { status: 400 });
  }
  const { data: price, error: priceLookupError } = await admin.db.from('precios').select('producto_id').eq('id', priceId).maybeSingle();
  if (priceLookupError || !price) return NextResponse.json({ error: 'No se encontró el precio que quieres editar.' }, { status: 404 });
  const { error: productError } = await admin.db.from('productos').update({
    marca: null, modelo: null, nombre: name, descripcion: null,
  }).eq('id', price.producto_id);
  if (productError) {
    console.error('No se pudo editar el producto de instalaciones:', productError.message);
    return NextResponse.json({ error: 'No se pudo actualizar el producto.' }, { status: 500 });
  }
  const { error: updateError } = await admin.db.from('precios').update({ precio: precioCompra, precio_venta: precioVenta }).eq('id', priceId);
  if (updateError) {
    console.error('No se pudo editar el precio de instalaciones:', updateError.message);
    return NextResponse.json({ error: 'El producto se actualizó, pero no se pudieron guardar los precios.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
