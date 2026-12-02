import { NextResponse } from 'next/server';
import { PDFParse } from 'pdf-parse';
import { createClient } from '@/lib/supabase/server';
import { createStorageAdminClient } from '@/lib/supabase/storageAdmin';
import { isLibraryImagePair } from '@/lib/libreriaImages';

export const runtime='nodejs';
const BUCKET='libreria-facturas';
type InvoiceItem={nombre:string;codigo_barras:string;precio_costo:number;precio_venta:number|null;stock_actual:number;imagen_path:string|null;imagen_thumb_path:string|null};

async function authorize(){
  const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();
  if(!user)return{error:NextResponse.json({error:'Inicia sesión.'},{status:401})};
  const {data:profile}=await supabase.from('perfiles').select('rol').eq('id',user.id).eq('activo',true).maybeSingle();
  if(!profile||!['admin','ventas'].includes(profile.rol))return{error:NextResponse.json({error:'No tienes acceso a Librería.'},{status:403})};
  return{supabase,user};
}
const text=(value:unknown,max=200)=>typeof value==='string'?value.trim().slice(0,max):'';
function parseItems(content:string):InvoiceItem[]{
  const result:InvoiceItem[]=[];const seen=new Set<string>();
  for(const raw of content.split(/\r?\n/)){
    const line=raw.replace(/\s+/g,' ').trim();if(line.length<8)continue;
    const barcode=line.match(/\b\d{8,14}\b/)?.[0]||'';
    const pricePattern=/(?:Q\s*)?\b\d{1,7}(?:,\d{3})*(?:[.,]\d{2})\b/g;
    const matches=[...line.matchAll(pricePattern)];
    const amounts=matches.map(match=>{let value=match[0].replace(/Q\s*/i,'');if(value.includes('.')&&value.includes(','))value=value.replace(/,/g,'');else if(value.includes(','))value=value.replace(',','.');return Number(value);}).filter(Number.isFinite);
    if(!amounts.length)continue;
    const key=`${barcode}|${line.toLowerCase()}`;if(seen.has(key))continue;seen.add(key);
    const prefix=line.slice(0,matches[0].index??0);
    const quantityTokens=[...prefix.replace(barcode,' ').matchAll(/\b\d{1,6}\b/g)];
    const quantity=quantityTokens.length?Number(quantityTokens[quantityTokens.length-1][0]):1;
    let name=prefix.replace(barcode,' ').replace(/\b\d{1,6}\b\s*$/,' ').replace(/\s+/g,' ').trim();
    if(name.length<2)continue;
    result.push({nombre:name.slice(0,160),codigo_barras:barcode,precio_costo:amounts.length>1?amounts[amounts.length-2]:amounts[amounts.length-1],precio_venta:null,stock_actual:Number.isSafeInteger(quantity)&&quantity>=0?quantity:1,imagen_path:null,imagen_thumb_path:null});
    if(result.length>=300)break;
  }
  return result;
}

export async function GET(){
  const auth=await authorize();if('error' in auth)return auth.error;
  const {data,error}=await auth.supabase.from('libreria_facturas_pendientes').select('id,nombre_archivo,storage_path,texto_extraido,articulos,estado,creado_en,procesado_en').eq('estado','pendiente').order('creado_en',{ascending:false}).limit(100);
  if(error)return NextResponse.json({error:error.message},{status:500});
  try{const storage=createStorageAdminClient();const facturas=await Promise.all((data||[]).map(async invoice=>{const {data:signed}=await storage.storage.from(BUCKET).createSignedUrl(invoice.storage_path,300);return{...invoice,source_url:signed?.signedUrl||null};}));return NextResponse.json({facturas});}
  catch{return NextResponse.json({facturas:(data||[]).map(invoice=>({...invoice,source_url:null}))});}
}

export async function POST(request:Request){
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
  let extracted='';const parser=new PDFParse({data:bytes});
  try{const parsed=await parser.getText();extracted=parsed.text.slice(0,500000);}catch{await storage.storage.from(BUCKET).remove([path]);return NextResponse.json({error:'No se pudo leer el texto. El archivo puede estar protegido o da?ado.'},{status:422});}finally{await parser.destroy();}
  if(!extracted.trim()){await storage.storage.from(BUCKET).remove([path]);return NextResponse.json({error:'El PDF no tiene texto seleccionable. Los escaneos requieren OCR.'},{status:422});}
  const items=parseItems(extracted);
  const {data,error}=await auth.supabase.from('libreria_facturas_pendientes').insert({nombre_archivo:name,storage_path:path,texto_extraido:extracted,articulos:items,creado_por:auth.user.id}).select('id,nombre_archivo,texto_extraido,articulos,estado,creado_en').single();
  if(error){await storage.storage.from(BUCKET).remove([path]);return NextResponse.json({error:error.message},{status:500});}
  return NextResponse.json({factura:data,articulos_detectados:items.length},{status:201});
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
    const items:InvoiceItem[]=[];
    for(const value of body.articulos){
      if(!value||typeof value!=='object')return NextResponse.json({error:'Hay un producto inválido.'},{status:400});
      const item=value as Record<string,unknown>,cost=Number(item.precio_costo),sale=item.precio_venta===null||item.precio_venta===''?null:Number(item.precio_venta),stock=Number(item.stock_actual);
      if(!text(item.nombre,160)||!Number.isFinite(cost)||cost<0||cost>9999999999.99||sale!==null&&(!Number.isFinite(sale)||sale<0||sale>9999999999.99)||!Number.isSafeInteger(stock)||stock<0)return NextResponse.json({error:'Revisa nombre, costo y stock de los productos.'},{status:400});
      const imagePath=text(item.imagen_path,500)||null,thumbnailPath=text(item.imagen_thumb_path,500)||null;
      if(!isLibraryImagePair(imagePath,thumbnailPath))return NextResponse.json({error:'Cada producto debe tener una imagen válida.'},{status:400});
      items.push({nombre:text(item.nombre,160),codigo_barras:text(item.codigo_barras,80),precio_costo:Math.round(cost*100)/100,precio_venta:sale===null?null:Math.round(sale*100)/100,stock_actual:stock,imagen_path:imagePath,imagen_thumb_path:thumbnailPath});
    }
    const {data,error}=await auth.supabase.from('libreria_facturas_pendientes').update({articulos:items}).eq('id',id).eq('estado','pendiente').select('id').maybeSingle();
    if(error||!data)return NextResponse.json({error:error?.message||'No se encontró la factura pendiente.'},{status:400});return NextResponse.json({ok:true});
  }
  return NextResponse.json({error:'Acción no válida.'},{status:400});
}
