export const IMAGE_COMPRESSION={
  maxInputBytes:10*1024*1024,
  maxSide:1200,
  thumbnailSide:300,
  quality:0.8,
  outputFormat:'image/webp' as const,
  formats:['image/jpeg','image/png','image/webp'] as const,
};

export type CompressedImage={main:Blob;thumbnail:Blob;mimeType:'image/webp'|'image/jpeg';width:number;height:number;mainWidth:number;mainHeight:number};

function canvasBlob(canvas:HTMLCanvasElement,type:'image/webp'|'image/jpeg',quality:number){
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('El navegador no pudo comprimir la imagen.')),type,quality));
}

function resizedCanvas(bitmap:ImageBitmap,maxSide:number){
  const scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d');if(!context)throw new Error('No se pudo preparar la imagen.');
  context.drawImage(bitmap,0,0,canvas.width,canvas.height);return canvas;
}

export async function compressImage(file:File):Promise<CompressedImage>{
  if(file.size>IMAGE_COMPRESSION.maxInputBytes)throw new Error('La imagen supera el máximo de 10 MB.');
  if(!IMAGE_COMPRESSION.formats.includes(file.type as typeof IMAGE_COMPRESSION.formats[number]))throw new Error('Usa una imagen JPG, PNG o WebP. HEIC no está habilitado en este navegador.');
  let bitmap:ImageBitmap;
  try{bitmap=await createImageBitmap(file);}catch{throw new Error('El navegador no pudo abrir esta imagen. Verifica el formato.');}
  try{
    const mainCanvas=resizedCanvas(bitmap,IMAGE_COMPRESSION.maxSide),thumbnailCanvas=resizedCanvas(bitmap,IMAGE_COMPRESSION.thumbnailSide);
    let mimeType:'image/webp'|'image/jpeg'='image/webp';let main=await canvasBlob(mainCanvas,mimeType,IMAGE_COMPRESSION.quality);
    if(main.type!=='image/webp'){mimeType='image/jpeg';main=await canvasBlob(mainCanvas,mimeType,IMAGE_COMPRESSION.quality);}
    const thumbnail=await canvasBlob(thumbnailCanvas,mimeType,IMAGE_COMPRESSION.quality);
    if(thumbnail.type!==mimeType)throw new Error('El navegador no pudo generar la miniatura.');
    return{main,thumbnail,mimeType,width:bitmap.width,height:bitmap.height,mainWidth:mainCanvas.width,mainHeight:mainCanvas.height};
  }finally{bitmap.close();}
}
