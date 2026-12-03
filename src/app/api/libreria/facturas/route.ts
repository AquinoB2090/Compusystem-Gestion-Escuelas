import { NextResponse } from 'next/server';
import { DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas';
import { createClient } from '@/lib/supabase/server';
import { createStorageAdminClient } from '@/lib/supabase/storageAdmin';
import { isLibraryImagePair } from '@/lib/libreriaImages';
import { parseLibraryInvoiceItems, type ParsedInvoiceLine } from '@/lib/libreriaInvoiceParsing';
import { attachInvoiceImages, extractInvoiceImages } from '@/lib/libreriaPdfImages';
import { matchInvoiceImages } from '@/lib/libreriaInvoiceImages';

export const runtime='nodejs';
export const maxDuration=60;
const BUCKET='libreria-facturas';

async function authorize(){
  const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();
  if(!user)return{error:NextResponse.json({error:'Inicia sesión.'},{status:401})};
  const {data:profile}=await supabase.from('perfiles').select('rol').eq('id',user.id).eq('activo',true).maybeSingle();
  if(!profile||!['admin','ventas'].includes(profile.rol))return{error:NextResponse.json({error:'No tienes acceso a Librería.'},{status:403})};
  return{supabase,user};
}
const text=(value:unknown,max=200)=>typeof value==='string'?value.trim().slice(0,max):'';

function normalizeInvoiceItem(value:unknown):{item:ParsedInvoiceLine}|{error:string}{
  if(!value||typeof value!=='object')return{error:'Hay un producto inválido.'};
  const item=value as Record<string,unknown>,cost=Number(item.precio_costo),sale=item.precio_venta===null||item.precio_venta===''?null:Number(item.precio_venta),stock=Number(item.stock_actual),mode=item.tipo_presentacion==='caja'?'caja':'unidad',boxUnits=item.unidades_por_caja===''||item.unidades_por_caja==null?null:Number(item.unidades_por_caja),boxPrice=item.precio_venta_caja===''||item.precio_venta_caja==null?null:Number(item.precio_venta_caja);
  if(!text(item.nombre,160)||!Number.isFinite(cost)||cost<0||cost>9999999999.99||sale!==null&&(!Number.isFinite(sale)||sale<0||sale>9999999999.99)||!Number.isSafeInteger(stock)||stock<0||mode==='caja'&&(!Number.isSafeInteger(boxUnits)||Number(boxUnits)<2||boxPrice===null||!Number.isFinite(boxPrice)||boxPrice<0||boxPrice>9999999999.99||stock*Number(boxUnits)>2147483647))return{error:'Revisa nombre, costos, stock y los datos de caja.'};
  const imagePath=text(item.imagen_path,500)||null,thumbnailPath=text(item.imagen_thumb_path,500)||null;
  if(!isLibraryImagePair(imagePath,thumbnailPath))return{error:'Cada producto debe tener una imagen válida.'};
  return{item:{codigo:text(item.codigo,80),codigo_barras:text(item.codigo_barras,80),nombre:text(item.nombre,160),precio_costo:Math.round((mode==='caja'?cost/Number(boxUnits):cost)*10000)/10000,precio_venta:sale===null?null:Math.round(sale*100)/100,tipo_presentacion:mode,unidades_por_caja:mode==='caja'?Number(boxUnits):null,precio_venta_caja:mode==='caja'?Math.round(Number(boxPrice)*100)/100:null,stock_actual:mode==='caja'?stock*Number(boxUnits):stock,imagen_path:imagePath,imagen_thumb_path:thumbnailPath}};
}

function normalizeInvoiceItems(value:unknown):{items:ParsedInvoiceLine[]}|{error:string}{
  if(!Array.isArray(value)||value.length>300)return{error:'La lista de productos no es válida.'};
  const items:ParsedInvoiceLine[]=[];
  for(const item of value){const normalized=normalizeInvoiceItem(item);if('error' in normalized)return normalized;items.push(normalized.item);}
  return{items};
}

export async function GET(){
  const auth=await authorize();if('error' in auth)return auth.error;
  const {data,error}=await auth.supabase.from('libreria_facturas_pendientes').select('id,nombre_archivo,storage_path,texto_extraido,articulos,estado,creado_en,procesado_en').eq('estado','pendiente').order('creado_en',{ascending:false}).limit(100);
  if(error)return NextResponse.json({error:error.message},{status:500});
  try{const storage=createStorageAdminClient();const facturas=await Promise.all((data||[]).map(async invoice=>{const {data:signed}=await storage.storage.from(BUCKET).createSignedUrl(invoice.storage_path,300);return{...invoice,source_url:signed?.signedUrl||null};}));return NextResponse.json({facturas});}
  catch{return NextResponse.json({facturas:(data||[]).map(invoice=>({...invoice,source_url:null}))});}
}

async function processInvoice(request:Request){
  const auth=await authorize();if('error' in auth)return auth.error;
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  const path=text(body?.storage_path,200),name=text(body?.nombre_archivo,180)||'factura.pdf';
  const ownerPrefix=`${auth.user.id}/`;
  if(!path.startsWith(ownerPrefix)||!/^[0-9a-f-]{36}\.pdf$/i.test(path.slice(ownerPrefix.length)))return NextResponse.json({error:'Archivo de factura invalido.'},{status:400});
  let storage:ReturnType<typeof createStorageAdminClient>;
  try{storage=createStorageAdminClient();}catch{return NextResponse.json({error:'Falta configurar la clave secreta de Supabase.'},{status:503});}
  const {data:file,error:fileError}=await storage.storage.from(BUCKET).download(path);
  if(fileError||!file)return NextResponse.json({error:'No se pudo leer el PDF subido.'},{status:404});
  if(!file.size||file.size>20*1024*1024){await storage.storage.from(BUCKET).remove([path]);return NextResponse.json({error:'El PDF debe pesar como maximo 20 MB.'},{status:413});}
  const bytes=Buffer.from(await file.arrayBuffer());
  if(bytes.subarray(0,5).toString('ascii')!=='%PDF-'){await storage.storage.from(BUCKET).remove([path]);return NextResponse.json({error:'El archivo no parece un PDF valido.'},{status:415});}
  const imageBytes=Buffer.from(bytes);
  let extracted='';
  try{
    const globals=globalThis as unknown as Record<string,unknown>;
    globals.DOMMatrix??=DOMMatrix;globals.ImageData??=ImageData;globals.Path2D??=Path2D;
    const {PDFParse}=await import('pdf-parse');
    const parser=new PDFParse({data:bytes});
    try{const parsed=await parser.getText();extracted=parsed.text.slice(0,500000);}
    finally{try{await parser.destroy();}catch{}}
  }catch(error){
    console.error('No se pudo leer el PDF de la factura',error);
    await storage.storage.from(BUCKET).remove([path]);
    return NextResponse.json({error:'No se pudo leer el texto. El archivo puede estar protegido o danado.'},{status:422});
  }
  if(!extracted.trim()){await storage.storage.from(BUCKET).remove([path]);return NextResponse.json({error:'El PDF no tiene texto seleccionable. Los escaneos requieren OCR.'},{status:422});}
  let items:ParsedInvoiceLine[]=[];
  try{items=parseLibraryInvoiceItems(extracted);}
  catch(error){console.error('No se pudieron interpretar los productos de la factura',error);}
  let importedImages=0;
  if(items.length){
    try{
      const images=await extractInvoiceImages(new Uint8Array(imageBytes));
      const matched=matchInvoiceImages(images,items.length);
      if(matched)importedImages=await attachInvoiceImages(storage,items,matched);
    }catch(error){console.error('No se pudieron importar las imágenes de la factura',error);}
  }
  const {data,error}=await auth.supabase.from('libreria_facturas_pendientes').insert({nombre_archivo:name,storage_path:path,texto_extraido:extracted,articulos:items,creado_por:auth.user.id}).select('id,nombre_archivo,texto_extraido,articulos,estado,creado_en').single();
  if(error){
    const imagePaths=items.flatMap(item=>[item.imagen_path,item.imagen_thumb_path]).filter((value):value is string=>Boolean(value));
    if(imagePaths.length)await storage.storage.from('libreria-articulos').remove(imagePaths);
    await storage.storage.from(BUCKET).remove([path]);
    return NextResponse.json({error:error.message},{status:500});
  }
  return NextResponse.json({factura:data,articulos_detectados:items.length,imagenes_importadas:importedImages},{status:201});
}

export async function POST(request:Request){
  try{return await processInvoice(request);}
  catch(error){
    console.error('Error inesperado al procesar la factura',error);
    const detail=error instanceof Error?error.message:'Error inesperado del servidor.';
    return NextResponse.json({error:`No se pudo procesar la factura: ${detail}`},{status:500});
  }
}

export async function PATCH(request:Request){
  const auth=await authorize();if('error' in auth)return auth.error;
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  const id=Number(body?.id);if(!Number.isSafeInteger(id)||id<1)return NextResponse.json({error:'Factura inválida.'},{status:400});
  if(body?.accion==='confirmar'){
    const normalized=normalizeInvoiceItems(body.articulos);if('error' in normalized)return NextResponse.json({error:normalized.error},{status:400});
    const {data,error}=await auth.supabase.rpc('libreria_confirmar_factura_con_presentaciones',{p_id:id,p_articulos:normalized.items});
    if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({registrados:data});
  }
  if(body?.accion==='confirmar_articulo'){
    const raw=body.articulos;
    if(!Array.isArray(raw)||raw.length<1||raw.length>300)return NextResponse.json({error:'La lista de productos no es válida.'},{status:400});
    const index=Number(body.indice);
    if(!Number.isSafeInteger(index)||index<0||index>=raw.length)return NextResponse.json({error:'El producto seleccionado no es válido.'},{status:400});
    const normalized=normalizeInvoiceItem(raw[index]);
    if('error' in normalized)return NextResponse.json({error:normalized.error},{status:400});
    const items=raw.map((value,position)=>position===index?normalized.item:value);
    const {data,error}=await auth.supabase.rpc('libreria_confirmar_articulo_factura_con_presentacion',{p_id:id,p_indice:index,p_articulos:items});
    if(error)return NextResponse.json({error:error.message},{status:400});
    return NextResponse.json({restantes:data});
  }
  if(body?.accion==='guardar'){
    const normalized=normalizeInvoiceItems(body.articulos);
    if('error' in normalized)return NextResponse.json({error:normalized.error},{status:400});
    const {data,error}=await auth.supabase.from('libreria_facturas_pendientes').update({articulos:normalized.items}).eq('id',id).eq('estado','pendiente').select('id').maybeSingle();
    if(error||!data)return NextResponse.json({error:error?.message||'No se encontró la factura pendiente.'},{status:400});return NextResponse.json({ok:true});
  }
  return NextResponse.json({error:'Acción no válida.'},{status:400});
}
