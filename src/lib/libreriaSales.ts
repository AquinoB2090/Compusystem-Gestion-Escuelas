export type LibraryDiscountType = 'ninguno' | 'porcentaje' | 'monto';
export type LibraryPricingLine = {
  precio: number;
  cantidad: number;
  descuento_tipo: LibraryDiscountType;
  descuento_valor: number | string;
};
export type LibrarySaleTotals = {
  subtotalCentavos: number;
  descuentoLineasCentavos: number;
  descuentoTotalCentavos: number;
  descuentoCentavos: number;
  totalCentavos: number;
  error: string | null;
};

const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100);

export function calculateLibrarySaleTotals(
  lines: LibraryPricingLine[],
  orderDiscountType: LibraryDiscountType,
  orderDiscountValue: number | string,
  maxDiscountPercent: number,
): LibrarySaleTotals {
  const subtotalCentavos = lines.reduce((sum, line) => sum + cents(Number(line.precio) || 0) * line.cantidad, 0);
  let descuentoLineasCentavos = 0;
  for (const line of lines) {
    const lineBase = cents(Number(line.precio) || 0) * line.cantidad;
    const value = Number(line.descuento_valor) || 0;
    if (!Number.isFinite(value) || value < 0) return { subtotalCentavos, descuentoLineasCentavos, descuentoTotalCentavos: 0, descuentoCentavos: 0, totalCentavos: subtotalCentavos, error: 'El descuento no puede ser negativo.' };
    if (line.descuento_tipo === 'porcentaje' && value > maxDiscountPercent) return { subtotalCentavos, descuentoLineasCentavos, descuentoTotalCentavos: 0, descuentoCentavos: 0, totalCentavos: subtotalCentavos, error: `El descuento máximo permitido es ${maxDiscountPercent}%.` };
    const lineDiscount = line.descuento_tipo === 'porcentaje'
      ? Math.round(lineBase * value / 100)
      : line.descuento_tipo === 'monto' ? cents(value) : 0;
    if (lineDiscount > lineBase) return { subtotalCentavos, descuentoLineasCentavos, descuentoTotalCentavos: 0, descuentoCentavos: 0, totalCentavos: subtotalCentavos, error: 'El descuento supera el importe de una línea.' };
    descuentoLineasCentavos += lineDiscount;
  }
  const baseForOrder = subtotalCentavos - descuentoLineasCentavos;
  const orderValue = Number(orderDiscountValue) || 0;
  if (!Number.isFinite(orderValue) || orderValue < 0) return { subtotalCentavos, descuentoLineasCentavos, descuentoTotalCentavos: 0, descuentoCentavos: descuentoLineasCentavos, totalCentavos: baseForOrder, error: 'El descuento no puede ser negativo.' };
  if (orderDiscountType === 'porcentaje' && orderValue > maxDiscountPercent) return { subtotalCentavos, descuentoLineasCentavos, descuentoTotalCentavos: 0, descuentoCentavos: descuentoLineasCentavos, totalCentavos: baseForOrder, error: `El descuento máximo permitido es ${maxDiscountPercent}%.` };
  const descuentoTotalCentavos = orderDiscountType === 'porcentaje'
    ? Math.round(baseForOrder * orderValue / 100)
    : orderDiscountType === 'monto' ? cents(orderValue) : 0;
  if (descuentoTotalCentavos > baseForOrder) return { subtotalCentavos, descuentoLineasCentavos, descuentoTotalCentavos, descuentoCentavos: descuentoLineasCentavos + descuentoTotalCentavos, totalCentavos: 0, error: 'El descuento supera el importe total de la venta.' };
  const descuentoCentavos = descuentoLineasCentavos + descuentoTotalCentavos;
  if (descuentoCentavos > Math.round(subtotalCentavos * maxDiscountPercent / 100)) return { subtotalCentavos, descuentoLineasCentavos, descuentoTotalCentavos, descuentoCentavos, totalCentavos: subtotalCentavos - descuentoCentavos, error: `El descuento total no puede superar el ${maxDiscountPercent}% de la venta.` };
  return { subtotalCentavos, descuentoLineasCentavos, descuentoTotalCentavos, descuentoCentavos, totalCentavos: subtotalCentavos - descuentoCentavos, error: null };
}
