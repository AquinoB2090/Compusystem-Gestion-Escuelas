import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { createClient } from '@/lib/supabase/server';
import { createStorageAdminClient } from '@/lib/supabase/storageAdmin';
import { IMAGE_COMPRESSION } from '@/lib/imageCompression';
import { isLibraryImagePath } from '@/lib/libreriaImages';

export const runtime='nodejs';
const BUCKET='libreria-articulos';

async function authorize(){
  const session=await createClient();const {data:{user}}=await session.auth.getUser();
  if(!user)return{error:NextResponse.json({error:'Inicia sesión.'},{status:401})};
  const {data:profile}=await session.from('perfiles').select('rol').eq('id',user.id).eq('activo',true).maybeSingle();
  if(!profile||!['admin','ventas'].includes(profile.rol))return{error:NextResponse.json({error:'No tienes acceso a Librería.'},{status:403})};
  return{user};
}

function sniffMime(bytes:Buffer){
  if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return'image/jpeg';
  if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return'image/png';
  if(bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return'image/webp';
  return null;
}

export async function POST(request:Request){
  const access=await authorize();if('error' in access)return access.error;
  const length=Number(request.headers.get('content-length')||0);if(length>IMAGE_COMPRESSION.maxInputBytes+64*1024)return NextResponse.json({error:'La imagen supera el máximo de 10 MB.'},{status:413});
  const form=await request.formData().catch(()=>null),file=form?.get('imagen');
  if(!(file instanceof File))return NextResponse.json({error:'Selecciona un archivo de imagen.'},{status:400});
  if(!file.size||file.size>IMAGE_COMPRESSION.maxInputBytes)return NextResponse.json({error:'La imagen debe pesar como máximo 10 MB.'},{status:413});
  const input=Buffer.from(await file.arrayBuffer()),mime=sniffMime(input);
  if(!mime)return NextResponse.json({error:'El archivo no es una imagen JPG, PNG o WebP válida.'},{status:415});
  const metadata=await sharp(input,{limitInputPixels:40_000_000}).metadata().catch(()=>null);
  if(!metadata)return NextResponse.json({error:'No se pudo validar la imagen. El archivo está dañado o no es compatible.'},{status:415});
  if(metadata.format!==({ 'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'} as Record<string,string>)[mime]||!metadata.width||!metadata.height)return NextResponse.json({error:'El contenido real de la imagen no coincide con un formato permitido.'},{status:415});
  try{
    const main=await sharp(input,{limitInputPixels:40_000_000}).rotate().resize(IMAGE_COMPRESSION.maxSide,IMAGE_COMPRESSION.maxSide,{fit:'inside',withoutEnlargement:true}).webp({quality:Math.round(IMAGE_COMPRESSION.quality*100),effort:4}).toBuffer();
    const thumb=await sharp(input,{limitInputPixels:40_000_000}).rotate().resize(IMAGE_COMPRESSION.thumbnailSide,IMAGE_COMPRESSION.thumbnailSide,{fit:'inside',withoutEnlargement:true}).webp({quality:Math.round(IMAGE_COMPRESSION.quality*100),effort:4}).toBuffer();
    if(main.length>5*1024*1024||thumb.length>5*1024*1024)return NextResponse.json({error:'La imagen procesada supera el límite de almacenamiento.'},{status:413});
    const admin=createStorageAdminClient(),folder=`libreria/articulos/${crypto.randomUUID()}`,mainPath=`${folder}/principal.webp`,thumbPath=`${folder}/miniatura.webp`;
    const first=await admin.storage.from(BUCKET).upload(mainPath,main,{contentType:'image/webp',upsert:false,cacheControl:'31536000'});
    if(first.error)return NextResponse.json({error:'No se pudo guardar la imagen.'},{status:502});
    const second=await admin.storage.from(BUCKET).upload(thumbPath,thumb,{contentType:'image/webp',upsert:false,cacheControl:'31536000'});
    if(second.error){await admin.storage.from(BUCKET).remove([mainPath]);return NextResponse.json({error:'No se pudo guardar la miniatura.'},{status:502});}
    const scale=Math.min(1,IMAGE_COMPRESSION.maxSide/Math.max(metadata.width,metadata.height));
    return NextResponse.json({imagen_path:mainPath,imagen_thumb_path:thumbPath,mime_type:IMAGE_COMPRESSION.outputFormat,width:metadata.width,height:metadata.height,ancho:Math.round(metadata.width*scale),alto:Math.round(metadata.height*scale),bytes_original:file.size,bytes_comprimido:main.length,bytes_miniatura:thumb.length});
  }catch(error){const message=error instanceof Error?error.message:'No se pudo procesar la imagen.';const status=message.includes('clave secreta')?503:500;return NextResponse.json({error:status===503?message:'No se pudo procesar la imagen en el servidor.'},{status});}
}

export async function DELETE(request:Request){
  const access=await authorize();if('error' in access)return access.error;
  let body:Record<string,unknown>;try{body=await request.json();}catch{return NextResponse.json({error:'Datos inválidos.'},{status:400});}
  const paths=[body.imagen_path,body.imagen_thumb_path].filter(isLibraryImagePath);if(!paths.length)return NextResponse.json({ok:true});
  try{const {error}=await createStorageAdminClient().storage.from(BUCKET).remove(paths);if(error)return NextResponse.json({error:'No se pudieron eliminar los archivos de imagen.'},{status:502});return NextResponse.json({ok:true});}
  catch(error){const message=error instanceof Error?error.message:'No se pudieron borrar las imágenes.';return NextResponse.json({error:message.includes('clave secreta')?message:'No se pudieron borrar las imágenes.'},{status:503});}
}
