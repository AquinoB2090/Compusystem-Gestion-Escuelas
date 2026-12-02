import { NextResponse } from 'next/server';
import { PDFParse } from 'pdf-parse';
import { createClient } from '@/lib/supabase/server';
import { createStorageAdminClient } from '@/lib/supabase/storageAdmin';
import { isLibraryImagePair } from '@/lib/libreriaImages';
import { parseLibraryInvoiceItems, type ParsedInvoiceLine } from '@/lib/libreriaInvoiceParsing';

export const runtime='nodejs';
const BUCKET='libreria-facturas';

async function authorize(){
  const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();
  if(!user)return{error:NextResponse.json({error:'Inicia sesión.'},{status:401})};
  const {data:profile}=await supabase.from('perfiles').select('rol').eq('id',user.id).eq('activo',true).maybeSingle();
  if(!profile||!['admin','ventas'].includes(profile.rol))return{error:NextResponse.json({error:'No tienes acceso a Librería.'},{status:403})};
  return{supabase,user};
}
const text=(value:unknown,max=200)=>typeof value==='string'?value.trim().slice(0,max):'';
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
  let extracted='';
  try{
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
  const {data,error}=await auth.supabase.from('libreria_facturas_pendientes').insert({nombre_archivo:name,storage_path:path,texto_extraido:extracted,articulos:items,creado_por:auth.user.id}).select('id,nombre_archivo,texto_extraido,articulos,estado,creado_en').single();
  if(error){await storage.storage.from(BUCKET).remove([path]);return NextResponse.json({error:error.message},{status:500});}
  return NextResponse.json({factura:data,articulos_detectados:items.length},{status:201});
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
    const {data,error}=await auth.supabase.rpc('libreria_confirmar_factura_pendiente',{p_id:id,p_articulos:body.articulos});
    if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({registrados:data});
  }
  if(body?.accion==='guardar'){
    if(!Array.isArray(body.articulos)||body.articulos.length>300)return NextResponse.json({error:'La lista de productos no es válida.'},{status:400});
    const items:ParsedInvoiceLine[]=[];
    for(const value of body.articulos){
      if(!value||typeof value!=='object')return NextResponse.json({error:'Hay un producto inválido.'},{status:400});
      const item=value as Record<string,unknown>,cost=Number(item.precio_costo),sale=item.precio_venta===null||item.precio_venta===''?null:Number(item.precio_venta),stock=Number(item.stock_actual);
      if(!text(item.nombre,160)||!Number.isFinite(cost)||cost<0||cost>9999999999.99||sale!==null&&(!Number.isFinite(sale)||sale<0||sale>9999999999.99)||!Number.isSafeInteger(stock)||stock<0)return NextResponse.json({error:'Revisa nombre, costo y stock de los productos.'},{status:400});
      const imagePath=text(item.imagen_path,500)||null,thumbnailPath=text(item.imagen_thumb_path,500)||null;
      if(!isLibraryImagePair(imagePath,thumbnailPath))return NextResponse.json({error:'Cada producto debe tener una imagen válida.'},{status:400});
      items.push({codigo:text(item.codigo,80),codigo_barras:text(item.codigo_barras,80),nombre:text(item.nombre,160),precio_costo:Math.round(cost*100)/100,precio_venta:sale===null?null:Math.round(sale*100)/100,stock_actual:stock,imagen_path:imagePath,imagen_thumb_path:thumbnailPath});
    }
    const {data,error}=await auth.supabase.from('libreria_facturas_pendientes').update({articulos:items}).eq('id',id).eq('estado','pendiente').select('id').maybeSingle();
    if(error||!data)return NextResponse.json({error:error?.message||'No se encontró la factura pendiente.'},{status:400});return NextResponse.json({ok:true});
  }
  return NextResponse.json({error:'Acción no válida.'},{status:400});
}
