import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/supabase/admin';

const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const validDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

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
  const condiciones = text(body.condiciones, 500) || null;
  const tipo = body.tipo;
  const moneda = body.moneda;
  const precio = Number(body.precio);
  const vigenteDesde = text(body.vigente_desde, 10);
  const vigenteHasta = text(body.vigente_hasta, 10) || null;
  const incluyeIva = body.incluye_iva === 'true' ? true : body.incluye_iva === 'false' ? false : null;
  const proveedorRaw = text(body.proveedor_id, 20);
  const proveedorId = proveedorRaw ? Number(proveedorRaw) : null;

  if (!categoria || !nombre || body.precio === null || body.precio === undefined || String(body.precio).trim() === '' || !['lista', 'promocion'].includes(String(tipo))
    || !['GTQ', 'USD'].includes(String(moneda)) || !Number.isFinite(precio) || precio < 0 || precio > 10_000_000
    || !validDate(vigenteDesde) || (vigenteHasta && (!validDate(vigenteHasta) || vigenteHasta < vigenteDesde))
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
    tipo,
    precio,
    moneda,
    incluye_iva: incluyeIva,
    vigente_desde: vigenteDesde,
    vigente_hasta: vigenteHasta,
    condiciones,
    confianza: 1,
    estado: 'por_revisar',
  });
  if (priceError) {
    console.error('No se pudo guardar el precio manual:', priceError.message);
    return NextResponse.json({ error: 'El producto se creó, pero no se pudo guardar su precio. Puedes volver a intentarlo.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}
