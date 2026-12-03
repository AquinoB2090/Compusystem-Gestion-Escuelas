import test from 'node:test';
import assert from 'node:assert/strict';
import { isLibraryImagePair, isLibraryImagePath } from '../src/lib/libreriaImages';
import { matchInvoiceImages } from '../src/lib/libreriaInvoiceImages';
import { parseLibraryInvoiceItems } from '../src/lib/libreriaInvoiceParsing';
import { calculateLibrarySaleTotals } from '../src/lib/libreriaSales';

test('calcula importes y descuentos en centavos sin perder centavos', () => {
  const totals = calculateLibrarySaleTotals([
    { precio: 1.25, cantidad: 3, descuento_tipo: 'porcentaje', descuento_valor: '10' },
    { precio: 2.1, cantidad: 1, descuento_tipo: 'ninguno', descuento_valor: 0 },
  ], 'monto', '0.20', 50);

  assert.deepEqual(totals, {
    subtotalCentavos: 585,
    descuentoLineasCentavos: 38,
    descuentoTotalCentavos: 20,
    descuentoCentavos: 58,
    totalCentavos: 527,
    error: null,
  });
});

test('rechaza descuentos por línea que exceden el tope configurado', () => {
  const totals = calculateLibrarySaleTotals([
    { precio: 100, cantidad: 1, descuento_tipo: 'porcentaje', descuento_valor: 51 },
  ], 'ninguno', 0, 50);
  assert.match(totals.error || '', /máximo permitido es 50%/);
});

test('rechaza descuentos monetarios mayores que el importe de la línea', () => {
  const totals = calculateLibrarySaleTotals([
    { precio: 10, cantidad: 1, descuento_tipo: 'monto', descuento_valor: 10.01 },
  ], 'ninguno', 0, 50);
  assert.match(totals.error || '', /supera el importe de una línea/);
});

test('rechaza un descuento combinado superior al máximo permitido', () => {
  const totals = calculateLibrarySaleTotals([
    { precio: 100, cantidad: 1, descuento_tipo: 'porcentaje', descuento_valor: 30 },
  ], 'porcentaje', 30, 50);
  assert.match(totals.error || '', /descuento total no puede superar el 50%/);
});

test('acepta rutas de imagen generadas y parejas principal/miniatura', () => {
  const main = 'libreria/articulos/123e4567-e89b-42d3-a456-426614174000/principal.webp';
  const thumbnail = 'libreria/articulos/123e4567-e89b-42d3-a456-426614174000/miniatura.webp';
  assert.equal(isLibraryImagePath(main), true);
  assert.equal(isLibraryImagePair(main, thumbnail), true);
  assert.equal(isLibraryImagePair(main, 'libreria/articulos/123e4567-e89b-42d3-a456-426614174000/otra.webp'), false);
  assert.equal(isLibraryImagePath('../principal.webp'), false);
  assert.equal(isLibraryImagePath('https://sitio.example/foto.webp'), false);
});

test('admite artículos sin foto y rutas de migración legacy válidas', () => {
  assert.equal(isLibraryImagePair(null, null), true);
  assert.equal(isLibraryImagePair('123e4567-e89b-42d3-a456-426614174000.webp', null), true);
});

test('agrupa productos de varias líneas y lee precios de cuatro decimales', () => {
  const text = [
    'PEDIDO No. 4521',
    'Código Código de Barras Descripción Cantidad Precio',
    'LIB-001 9781234567890 Harry Potter y la piedra filosofal',
    'Tapa dura',
    '2 Q.7.4032',
    'LIB-002 9781234567891 El principito',
    '1 Q.5.2500',
    'Total Q.20.0564',
  ].join('\n');

  assert.deepEqual(parseLibraryInvoiceItems(text), [
    {
      codigo: 'LIB-001',
      codigo_barras: '9781234567890',
      nombre: 'Harry Potter y la piedra filosofal Tapa dura',
      precio_costo: 7.4032,
      precio_venta: null,
      tipo_presentacion: 'unidad',
      unidades_por_caja: null,
      precio_venta_caja: null,
      stock_actual: 2,
      imagen_path: null,
      imagen_thumb_path: null,
    },
    {
      codigo: 'LIB-002',
      codigo_barras: '9781234567891',
      nombre: 'El principito',
      precio_costo: 5.25,
      precio_venta: null,
      tipo_presentacion: 'unidad',
      unidades_por_caja: null,
      precio_venta_caja: null,
      stock_actual: 1,
      imagen_path: null,
      imagen_thumb_path: null,
    },
  ]);
});

test('agrupa columnas aunque el PDF las extraiga en renglones separados', () => {
  const text = [
    '0001',
    '9781234567890',
    'Cuaderno universitario 100 hojas',
    '3',
    'Q12.5000',
    '0002',
    '9781234567891',
    'Bolígrafo azul',
    '12',
    'Q.1.2500',
  ].join('\n');

  const items = parseLibraryInvoiceItems(text);
  assert.equal(items.length, 2);
  assert.equal(items[0].codigo, '0001');
  assert.equal(items[0].codigo_barras, '9781234567890');
  assert.equal(items[0].nombre, 'Cuaderno universitario 100 hojas');
  assert.equal(items[0].stock_actual, 3);
  assert.equal(items[0].precio_costo, 12.5);
  assert.equal(items[1].codigo, '0002');
  assert.equal(items[1].nombre, 'Bolígrafo azul');
  assert.equal(items[1].stock_actual, 12);
  assert.equal(items[1].precio_costo, 1.25);
});

test('acepta códigos de barras con guiones y precios con coma decimal', () => {
  const items = parseLibraryInvoiceItems('L-001 978-99922-2-222-2 Libro de texto 1 Q.7,4032');
  assert.equal(items.length, 1);
  assert.equal(items[0].codigo, 'L-001');
  assert.equal(items[0].codigo_barras, '9789992222222');
  assert.equal(items[0].nombre, 'Libro de texto');
  assert.equal(items[0].precio_costo, 7.4032);
});

test('mantiene compatibilidad con renglones de una sola línea y dos decimales', () => {
  const items = parseLibraryInvoiceItems('A1234 1234567890123 Cuaderno espiral 4 12.50');
  assert.equal(items.length, 1);
  assert.equal(items[0].codigo, 'A1234');
  assert.equal(items[0].codigo_barras, '1234567890123');
  assert.equal(items[0].nombre, 'Cuaderno espiral');
  assert.equal(items[0].stock_actual, 4);
  assert.equal(items[0].precio_costo, 12.5);
});

test('descarta banners y asocia una foto por producto cuando la cantidad coincide', () => {
  const banner = { width: 1000, height: 294 };
  const photos = Array.from({ length: 4 }, () => ({ width: 400, height: 399 }));
  const matched = matchInvoiceImages([banner, ...photos], 4);
  assert.deepEqual(matched, photos);
});

test('conserva fotos repetidas para productos que comparten la misma imagen', () => {
  const reused = { width: 400, height: 399 };
  const matched = matchInvoiceImages([reused, reused, reused], 3);
  assert.deepEqual(matched, [reused, reused, reused]);
});

test('no asocia imágenes si la cantidad no coincide con los productos', () => {
  assert.equal(matchInvoiceImages([{ width: 400, height: 399 }], 2), null);
  assert.equal(matchInvoiceImages([], 2), null);
});
