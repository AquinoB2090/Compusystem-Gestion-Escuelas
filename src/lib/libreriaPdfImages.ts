import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';
import { IMAGE_COMPRESSION } from '@/lib/imageCompression';
import { matchInvoiceImages } from '@/lib/libreriaInvoiceImages';
import type { ParsedInvoiceLine } from '@/lib/libreriaInvoiceParsing';
import { createStorageAdminClient } from '@/lib/supabase/storageAdmin';

const STORAGE_BUCKET='libreria-articulos';
const MAX_IMAGES=60;
const UPLOAD_CONCURRENCY=5;

type StorageClient=ReturnType<typeof createStorageAdminClient>;

type ExtractedImage={
  page:number;
  name:string;
  width:number;
  height:number;
  kind:number;
  data:Uint8ClampedArray|Uint8Array;
};

type PdfImageObject={
  width:number;
  height:number;
  kind?:number;
  data:Uint8ClampedArray|Uint8Array;
};

function channelsFor(kind:number){
  if(kind===3)return 4;
  if(kind===2)return 3;
  return 0;
}

function imageFromObject(page:number,name:string,value:PdfImageObject):ExtractedImage|null{
  if(!value?.data||!value.width||!value.height)return null;
  return{page,name,width:value.width,height:value.height,kind:Number(value.kind),data:value.data};
}

function readObject(store:{get(name:string,callback:(value:unknown)=>void):unknown},name:string,timeoutMs=8000){
  return new Promise<PdfImageObject|null>(resolve=>{
    let settled=false;
    const finish=(value:PdfImageObject|null)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer=setTimeout(()=>finish(null),timeoutMs);
    try{store.get(name,(value)=>finish(value as PdfImageObject|null));}catch{finish(null);}
  });
}

/**
 * Extrae las imágenes incrustadas del PDF en el orden en que se pintan.
 * Las imágenes repetidas se conservan porque cada producto puede reutilizar la misma foto.
 */
export async function extractInvoiceImages(bytes:Uint8Array){
  const document=await pdfjs.getDocument({data:new Uint8Array(bytes),useWorkerFetch:false,isEvalSupported:false}).promise;
  const images:ExtractedImage[]=[];
  try{
    for(let pageNumber=1;pageNumber<=document.numPages;pageNumber++){
      const page=await document.getPage(pageNumber);
      const operators=await page.getOperatorList();
      const cache=new Map<string,ExtractedImage|null>();
      for(let index=0;index<operators.fnArray.length;index++){
        const fn=operators.fnArray[index];
        if(fn===pdfjs.OPS.paintInlineImageXObject){
          const inline=operators.argsArray[index]?.[0] as PdfImageObject|undefined;
          if(!inline)continue;
          const image=imageFromObject(pageNumber,`inline_${pageNumber}_${index}`,inline);
          if(image)images.push(image);
          continue;
        }
        if(fn!==pdfjs.OPS.paintImageXObject)continue;
        const name=operators.argsArray[index]?.[0];
        if(typeof name!=='string')continue;
        if(!cache.has(name)){
          const stores=[];
          if(page.objs.has(name))stores.push(page.objs);
          if(page.commonObjs.has(name))stores.push(page.commonObjs);
          if(!stores.length)stores.push(page.objs,page.commonObjs);
          let value=null;
          for(const store of stores){
            value=await readObject(store,name,3000);
            if(value)break;
          }
          cache.set(name,value?imageFromObject(pageNumber,name,value):null);
        }
        const image=cache.get(name);
        if(image)images.push(image);
      }
    }
  }finally{
    try{await document.destroy();}catch{}
  }
  return images;
}

async function encodeImage(image:ExtractedImage){
  const channels=channelsFor(image.kind);
  if(!channels)throw new Error('Formato de imagen del PDF no compatible.');
  const raw=Buffer.from(image.data.buffer,image.data.byteOffset,image.data.byteLength);
  const quality=Math.round(IMAGE_COMPRESSION.quality*100);
  const source=()=>sharp(raw,{raw:{width:image.width,height:image.height,channels},limitInputPixels:40_000_000});
  const [main,thumbnail]=await Promise.all([
    source().resize(IMAGE_COMPRESSION.maxSide,IMAGE_COMPRESSION.maxSide,{fit:'inside',withoutEnlargement:true}).webp({quality,effort:4}).toBuffer(),
    source().resize(IMAGE_COMPRESSION.thumbnailSide,IMAGE_COMPRESSION.thumbnailSide,{fit:'inside',withoutEnlargement:true}).webp({quality,effort:4}).toBuffer(),
  ]);
  if(main.length>5*1024*1024||thumbnail.length>5*1024*1024)throw new Error('La imagen del PDF es demasiado grande.');
  return{main,thumbnail};
}

async function attachOne(storage:StorageClient,item:ParsedInvoiceLine,image:ExtractedImage){
  const {main,thumbnail}=await encodeImage(image);
  const folder=`libreria/articulos/${crypto.randomUUID()}`;
  const mainPath=`${folder}/principal.webp`,thumbnailPath=`${folder}/miniatura.webp`;
  const first=await storage.storage.from(STORAGE_BUCKET).upload(mainPath,main,{contentType:'image/webp',upsert:false,cacheControl:'31536000'});
  if(first.error)return false;
  const second=await storage.storage.from(STORAGE_BUCKET).upload(thumbnailPath,thumbnail,{contentType:'image/webp',upsert:false,cacheControl:'31536000'});
  if(second.error){await storage.storage.from(STORAGE_BUCKET).remove([mainPath]);return false;}
  item.imagen_path=mainPath;
  item.imagen_thumb_path=thumbnailPath;
  return true;
}

export async function attachInvoiceImages(storage:StorageClient,items:ParsedInvoiceLine[],images:ExtractedImage[]){
  const total=Math.min(items.length,images.length,MAX_IMAGES);
  const pending=Array.from({length:total},(_,index)=>index);
  let attached=0;
  const workers=Array.from({length:Math.min(UPLOAD_CONCURRENCY,total)},async()=>{
    while(pending.length){
      const index=pending.shift();
      if(index===undefined)break;
      try{if(await attachOne(storage,items[index],images[index]))attached++;}
      catch(error){console.error('No se pudo importar una imagen de la factura',error);}
    }
  });
  await Promise.all(workers);
  return attached;
}
