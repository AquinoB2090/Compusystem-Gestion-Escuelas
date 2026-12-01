const IMAGE_PATH=/^libreria\/articulos\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/(principal|miniatura)\.webp$/i;
const LEGACY_IMAGE_PATH=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/i;
export function isLibraryImagePath(value:unknown):value is string{return typeof value==='string'&&(IMAGE_PATH.test(value)||LEGACY_IMAGE_PATH.test(value));}
export function isLibraryImagePair(main:unknown,thumbnail:unknown){return(!main&&!thumbnail)||(typeof main==='string'&&LEGACY_IMAGE_PATH.test(main)&&!thumbnail)||(isLibraryImagePath(main)&&isLibraryImagePath(thumbnail)&&main.replace('/principal.webp','/miniatura.webp')===thumbnail);}
