import test from 'node:test';
import assert from 'node:assert/strict';
import { isLibraryImagePair, isLibraryImagePath } from '../src/lib/libreriaImages';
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
