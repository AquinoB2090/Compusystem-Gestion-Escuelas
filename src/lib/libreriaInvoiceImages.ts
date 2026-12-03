export type InvoiceImageShape={width:number;height:number};

const MIN_PRODUCT_SIDE=140;
const MAX_PRODUCT_ASPECT=2.5;

export function isProductInvoiceImage(image:InvoiceImageShape){
  if(image.width<MIN_PRODUCT_SIDE||image.height<MIN_PRODUCT_SIDE)return false;
  return Math.max(image.width,image.height)/Math.min(image.width,image.height)<=MAX_PRODUCT_ASPECT;
}

/**
 * Asocia las fotos del PDF con los productos detectados solo cuando la cantidad coincide.
 * Descarta banners, logos e iconos; si no hay una coincidencia segura devuelve null.
 */
export function matchInvoiceImages<T extends InvoiceImageShape>(images:T[],itemCount:number):T[]|null{
  if(!itemCount||!images.length)return null;
  const photos=images.filter(isProductInvoiceImage);
  if(photos.length===itemCount)return photos;
  if(images.length===itemCount)return images;
  return null;
}
