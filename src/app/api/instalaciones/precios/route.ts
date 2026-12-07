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

  const categoria = text(body.categoria, 100);
  const marca = text(body.marca, 100) || null;
  const modelo = text(body.modelo, 120) || null;
  const nombre = text(body.nombre, 180);
  const descripcion = text(body.descripcion, 1000) || null;
  const moneda = body.moneda;
  const precio = Number(body.precio);
  const proveedorRaw = text(body.proveedor_id, 20);
  const proveedorId = proveedorRaw ? Number(proveedorRaw) : null;

  if (!categoria || !nombre || body.precio === null || body.precio === undefined || String(body.precio).trim() === ''
    || !['GTQ', 'USD'].includes(String(moneda)) || !Number.isFinite(precio) || precio < 0 || precio > 10_000_000
    || (proveedorId !== null && (!Number.isSafeInteger(proveedorId) || proveedorId < 1))) {
    return NextResponse.json({ error: 'Revisa los datos del producto, el precio y las fechas de vigencia.' }, { status: 400 });
  }

  const { data: category, error: categoryError } = await admin.db.from('categorias').select('id').eq('nombre', categoria).maybeSingle();
  if (categoryError || !category) return NextResponse.json({ error: 'Selecciona una categoría válida.' }, { status: 400 });
  if (proveedorId !== null) {
    const { data: provider, error: providerError } = await admin.db.from('proveedores').select('id').eq('id', proveedorId).eq('activo', true).maybeSingle();
    if (providerError || !provider) return NextResponse.json({ error: 'Selecciona un proveedor activo.' }, { status: 400 });
  }

  const { data: productId, error: productError } = await admin.db.rpc('upsert_producto', {
    p_categoria: categoria,
    p_marca: marca,
    p_modelo: modelo,
    p_nombre: nombre,
    p_descripcion: descripcion,
    p_especificaciones: {},
  });
  if (productError || !productId) {
    console.error('No se pudo crear el producto manual:', productError?.message);
    return NextResponse.json({ error: 'No se pudo guardar el producto.' }, { status: 500 });
  }

  const { error: priceError } = await admin.db.from('precios').insert({
    producto_id: productId,
    proveedor_id: proveedorId,
    documento_id: null,
    tipo: 'lista',
    precio,
    moneda,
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
  const categoryName = text(body.categoria, 100);
  const name = text(body.nombre, 180);
  const brand = text(body.marca, 100) || null;
  const model = text(body.modelo, 120) || null;
  const description = text(body.descripcion, 1000) || null;
  const cost = Number(body.costo_compra);
  const currency = body.moneda;
  const providerRaw = text(body.proveedor_id, 20);
  const providerId = providerRaw ? Number(providerRaw) : null;
  if (!Number.isSafeInteger(priceId) || priceId < 1 || !categoryName || !name
    || !Number.isFinite(cost) || cost < 0 || cost > 10_000_000
    || !['GTQ', 'USD'].includes(String(currency))
    || (providerId !== null && (!Number.isSafeInteger(providerId) || providerId < 1))) {
    return NextResponse.json({ error: 'Revisa la categoría, el nombre, el costo, la moneda y el proveedor.' }, { status: 400 });
  }
  const [{ data: price, error: priceLookupError }, { data: category, error: categoryError }] = await Promise.all([
    admin.db.from('precios').select('producto_id').eq('id', priceId).maybeSingle(),
    admin.db.from('categorias').select('id').eq('nombre', categoryName).maybeSingle(),
  ]);
  if (priceLookupError || !price) return NextResponse.json({ error: 'No se encontró el precio que quieres editar.' }, { status: 404 });
  if (categoryError || !category) return NextResponse.json({ error: 'Selecciona una categoría válida.' }, { status: 400 });
  if (providerId !== null) {
    const { data: provider } = await admin.db.from('proveedores').select('id').eq('id', providerId).eq('activo', true).maybeSingle();
    if (!provider) return NextResponse.json({ error: 'Selecciona un proveedor activo.' }, { status: 400 });
  }
  const { error: productError } = await admin.db.from('productos').update({
    categoria_id: category.id, marca: brand, modelo: model, nombre: name, descripcion: description,
  }).eq('id', price.producto_id);
  if (productError) {
    console.error('No se pudo editar el producto de instalaciones:', productError.message);
    return NextResponse.json({ error: 'No se pudo actualizar el producto.' }, { status: 500 });
  }
  const { error: updateError } = await admin.db.from('precios').update({ precio: cost, moneda: currency, proveedor_id: providerId }).eq('id', priceId);
  if (updateError) {
    console.error('No se pudo editar el precio de instalaciones:', updateError.message);
    return NextResponse.json({ error: 'El producto se actualizó, pero no se pudo guardar el costo.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
