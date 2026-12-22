import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createStorageAdminClient } from '@/lib/supabase/storageAdmin';
import { isLibraryImagePair, isLibraryImagePath } from '@/lib/libreriaImages';
import { ejecutarEventoFinanzasServidor, type SesionLike } from '@/lib/finanzasEventoServidor';
import { createServiceRoleClient } from '@/lib/supabase/service';
import type { ClienteSupabaseFinanzas } from '@/lib/finanzasIngresosSupabase';

async function authorize() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: 'Inicia sesión.' }, { status: 401 }) };
  const { data: profile } = await supabase.from('perfiles').select('rol').eq('id', user.id).eq('activo', true).maybeSingle();
  if (!profile || !['admin', 'ventas'].includes(profile.rol)) return { error: NextResponse.json({ error: 'No tienes acceso a Librería.' }, { status: 403 }) };
  return { supabase, user, role:profile.rol };
}

const cleanText=(value:unknown,max=500)=>typeof value==='string'?value.trim().slice(0,max):'';
const parseMoney=(value:unknown)=>{const amount=Number(value);return Number.isFinite(amount)&&amount>=0&&amount<=9999999999.99?Math.round(amount*100)/100:null;};
const parsePage=(value:string|null,fallback:number,maximum=100000)=>{if(!value)return fallback;const n=Number(value);return Number.isSafeInteger(n)?Math.min(maximum,Math.max(1,n)):fallback;};
const validDate=(value:string|null)=>{if(!value)return true;if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const parsed=new Date(`${value}T00:00:00Z`);return Number.isFinite(parsed.valueOf())&&parsed.toISOString().slice(0,10)===value;};

export async function GET(request:Request) {
  const auth=await authorize();if('error' in auth)return auth.error;
  const params=new URL(request.url).searchParams;
  if(params.get('vista')==='reportes'){
    const from=params.get('desde'),to=params.get('hasta'),group=params.get('agrupacion')||'day';
    if(!validDate(from)||!validDate(to)||!from||!to||from>to)return NextResponse.json({error:'Selecciona un rango de fechas válido.'},{status:400});
    if(!['day','week','month'].includes(group))return NextResponse.json({error:'Selecciona una agrupación válida.'},{status:400});
    const {data,error}=await auth.supabase.rpc('libreria_reportes',{p_desde:from,p_hasta:to,p_agrupacion:group});
    if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({reporte:data,desde:from,hasta:to,agrupacion:group});
  }
  if(params.get('vista')==='ventas'){
    const page=parsePage(params.get('page'),1),pageSize=parsePage(params.get('pageSize'),25,100);
    let salesQuery=auth.supabase.from('libreria_ventas').select('*,libreria_venta_detalles(*)',{count:'exact'}).order('creado_en',{ascending:false}).range((page-1)*pageSize,page*pageSize-1);
    if(['activa','anulada'].includes(params.get('estado')||''))salesQuery=salesQuery.eq('estado',params.get('estado'));
    if(['efectivo','tarjeta','transferencia'].includes(params.get('metodo')||''))salesQuery=salesQuery.eq('metodo_pago',params.get('metodo'));
    const vendor=params.get('vendedor');if(vendor&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(vendor))salesQuery=salesQuery.eq('creado_por',vendor);
    if(!validDate(params.get('desde'))||!validDate(params.get('hasta'))||(params.get('desde')&&params.get('hasta')&&params.get('desde')!>params.get('hasta')!))return NextResponse.json({error:'El rango de fechas no es válido.'},{status:400});
    if(params.get('desde'))salesQuery=salesQuery.gte('creado_en',`${params.get('desde')}T00:00:00-06:00`);
    if(params.get('hasta'))salesQuery=salesQuery.lt('creado_en',`${params.get('hasta')}T00:00:00-06:00`);
    const [result,sellers,config]=await Promise.all([salesQuery,auth.supabase.rpc('libreria_listar_vendedores'),auth.supabase.from('libreria_configuracion').select('descuento_maximo_porcentaje').eq('id',true).maybeSingle()]);
    if(result.error||sellers.error||config.error)return NextResponse.json({error:result.error?.message||sellers.error?.message||config.error?.message},{status:500});
    const names=new Map((sellers.data||[]).map((person:{id:string;nombre:string})=>[person.id,person.nombre]));
    return NextResponse.json({ventas:(result.data||[]).map(sale=>({...sale,vendedor_nombre:names.get(sale.creado_por)||'Usuario'})),vendedores:sellers.data||[],total:result.count||0,pagina:page,tamano:pageSize,rol:auth.role,descuento_maximo_porcentaje:config.data?.descuento_maximo_porcentaje??50});
  }
  if(params.get('vista')==='movimientos'){
    const page=parsePage(params.get('page'),1),pageSize=parsePage(params.get('pageSize'),50,100);
    if(!validDate(params.get('desde'))||!validDate(params.get('hasta'))||(params.get('desde')&&params.get('hasta')&&params.get('desde')!>params.get('hasta')!))return NextResponse.json({error:'El rango de fechas no es válido.'},{status:400});
    let movementsQuery=auth.supabase.from('libreria_movimientos_stock').select('id,articulo_id,tipo,cantidad,cantidad_presentacion,presentacion_id,stock_anterior,stock_nuevo,motivo,venta_id,usuario_id,creado_en,libreria_articulos(nombre,codigo,unidad_base),libreria_presentaciones(nombre,factor)',{count:'exact'}).order('creado_en',{ascending:false}).range((page-1)*pageSize,page*pageSize-1);
    const articleId=Number(params.get('articulo'));if(Number.isSafeInteger(articleId)&&articleId>0)movementsQuery=movementsQuery.eq('articulo_id',articleId);
    if(['entrada','salida_venta','ajuste','devolucion'].includes(params.get('tipo')||''))movementsQuery=movementsQuery.eq('tipo',params.get('tipo'));
    if(params.get('desde'))movementsQuery=movementsQuery.gte('creado_en',`${params.get('desde')}T00:00:00-06:00`);
    if(params.get('hasta'))movementsQuery=movementsQuery.lt('creado_en',`${params.get('hasta')}T00:00:00-06:00`);
    const [movements,items,sellers]=await Promise.all([movementsQuery,auth.supabase.from('libreria_articulos').select('id,codigo,nombre,stock_actual,activo,unidad_base,libreria_presentaciones(*)').order('nombre').limit(5000),auth.supabase.rpc('libreria_listar_vendedores')]);
    if(movements.error||items.error||sellers.error)return NextResponse.json({error:movements.error?.message||items.error?.message||sellers.error?.message},{status:500});
    const names=new Map((sellers.data||[]).map((person:{id:string;nombre:string})=>[person.id,person.nombre]));
    return NextResponse.json({movimientos:(movements.data||[]).map(row=>({...row,usuario_nombre:names.get(row.usuario_id)||'Usuario'})),articulos:items.data??[],total:movements.count??0,pagina:page,tamano:pageSize});
  }
  const page=parsePage(params.get('page'),1),pageSize=parsePage(params.get('pageSize'),20,100);
  const allowedSort=['nombre','codigo','precio_venta','stock_actual','creado_en','actualizado_en'];
  const sort=params.get('sort')||'nombre',ascending=params.get('direction')!=='desc';
  let query=auth.supabase.from('libreria_articulos').select('*,libreria_categorias(id,nombre),libreria_presentaciones(*)',{count:'exact'}).order(allowedSort.includes(sort)?sort:'nombre',{ascending}).range((page-1)*pageSize,page*pageSize-1);
  const search=cleanText(params.get('q'),100).replace(/[%,()]/g,' ').trim();
  let scannedPresentation:number|null=null;
  if(search){
    const {data:barcodeMatch}=await auth.supabase.from('libreria_presentaciones').select('id,articulo_id').eq('codigo_barras',search).eq('activa',true).maybeSingle();
    if(barcodeMatch){query=query.eq('id',barcodeMatch.articulo_id);scannedPresentation=barcodeMatch.id;}
    else query=query.or(`nombre.ilike.%${search}%,codigo.ilike.%${search}%`);
  }
  if(params.get('categoria')){const categoryId=Number(params.get('categoria'));if(!Number.isSafeInteger(categoryId)||categoryId<1)return NextResponse.json({error:'El filtro de categoría no es válido.'},{status:400});query=query.eq('categoria_id',categoryId);}
  if(params.get('estado')==='activo')query=query.eq('activo',true);else if(params.get('estado')==='inactivo')query=query.eq('activo',false);
  if(params.get('stock')==='bajo')query=query.eq('stock_bajo',true);else if(params.get('stock')==='agotado')query=query.eq('agotado',true);
  const [articles,categories,sales,config]=await Promise.all([
    query,
    auth.supabase.from('libreria_categorias').select('id,nombre,descripcion,activo').order('nombre'),
    auth.supabase.from('libreria_ventas').select('id,numero,total,notas,creado_en,libreria_venta_detalles(nombre_articulo,cantidad,precio_unitario,subtotal)').order('creado_en',{ascending:false}).limit(100),
    auth.supabase.from('libreria_configuracion').select('descuento_maximo_porcentaje').eq('id',true).maybeSingle(),
  ]);
  if(articles.error||categories.error||sales.error||config.error)return NextResponse.json({error:articles.error?.message||categories.error?.message||sales.error?.message||config.error?.message},{status:500});
  return NextResponse.json({articulos:(articles.data??[]).map(article=>({...article,presentacion_escaneada_id:scannedPresentation})),total:articles.count??0,pagina:page,tamano:pageSize,categorias:categories.data??[],ventas:sales.data??[],descuento_maximo_porcentaje:config.data?.descuento_maximo_porcentaje??50});
}

export async function POST(request:Request) {
  const auth=await authorize();if('error' in auth)return auth.error;
  let body:Record<string,unknown>;try{body=await request.json();}catch{return NextResponse.json({error:'Datos inválidos.'},{status:400});}
  if(body.accion==='config_descuento'){
    if(auth.role!=='admin')return NextResponse.json({error:'Solo administración puede cambiar este límite.'},{status:403});
    const maximum=Number(body.porcentaje);if(!Number.isFinite(maximum)||maximum<0||maximum>100)return NextResponse.json({error:'El límite debe estar entre 0 y 100 por ciento.'},{status:400});
    const {data,error}=await auth.supabase.rpc('libreria_configurar_descuento',{p_porcentaje:maximum});if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({descuento_maximo_porcentaje:data});
  }
  if(body.accion==='venta'){
    if(!Array.isArray(body.items)||body.items.length<1||body.items.length>100)return NextResponse.json({error:'Agrega entre 1 y 100 artículos a la venta.'},{status:400});
    const items=[] as Array<{articulo_id:number;presentacion_id:number;cantidad:number;descuento_tipo:string;descuento_valor:number}>;
    for(const value of body.items){
      if(!value||typeof value!=='object')return NextResponse.json({error:'Hay una línea de venta inválida.'},{status:400});
      const line=value as Record<string,unknown>,articleId=Number(line.articulo_id),presentationId=Number(line.presentacion_id),quantity=Number(line.cantidad),discountType=cleanText(line.descuento_tipo,20)||'ninguno',discountValue=Number(line.descuento_valor??0);
      if(!Number.isSafeInteger(articleId)||articleId<1||!Number.isSafeInteger(presentationId)||presentationId<1||!Number.isSafeInteger(quantity)||quantity<1||!['ninguno','porcentaje','monto'].includes(discountType)||!Number.isFinite(discountValue)||discountValue<0||discountValue>9999999999.99)return NextResponse.json({error:'Revisa los artículos, presentaciones, cantidades y descuentos de la venta.'},{status:400});
      items.push({articulo_id:articleId,presentacion_id:presentationId,cantidad:quantity,descuento_tipo:discountType,descuento_valor:discountValue});
    }
    const customer=cleanText(body.cliente_nombre,140),nit=cleanText(body.cliente_nit,30),notes=cleanText(body.notas,500);
    const method=cleanText(body.metodo_pago,20);if(!['efectivo','tarjeta','transferencia'].includes(method))return NextResponse.json({error:'Selecciona un método de pago.'},{status:400});
    const orderDiscountType=cleanText(body.descuento_tipo,20)||'ninguno',orderDiscountValue=Number(body.descuento_valor??0),amountReceived=parseMoney(body.monto_recibido??0);
    if(!['ninguno','porcentaje','monto'].includes(orderDiscountType)||!Number.isFinite(orderDiscountValue)||orderDiscountValue<0||orderDiscountValue>9999999999.99||amountReceived===null)return NextResponse.json({error:'Revisa el descuento y el monto recibido.'},{status:400});
    const dataPayload={metodo_pago:method,cliente_nombre:customer||null,cliente_nit:nit||null,notas:notes||null,descuento_tipo:orderDiscountType,descuento_valor:orderDiscountValue,monto_recibido:amountReceived};
    const {data,error}=await auth.supabase.rpc('libreria_registrar_venta_completa',{p_items:items,p_datos:dataPayload});
    if(error)return NextResponse.json({error:error.message},{status:400});
    const [{data:fullSale,error:readError},{data:profile}]=await Promise.all([
      auth.supabase.from('libreria_ventas').select('*,libreria_venta_detalles(*)').eq('id',data.id).single(),
      auth.supabase.from('perfiles').select('nombre').eq('id',auth.user.id).maybeSingle(),
    ]);
    if(readError)return NextResponse.json({error:readError.message},{status:500});
    const clienteFinanzas=createServiceRoleClient();
    const dependencias=clienteFinanzas?{clienteFinanzas:clienteFinanzas as unknown as ClienteSupabaseFinanzas}:{};
    const r=await ejecutarEventoFinanzasServidor(auth.supabase as unknown as SesionLike,'libreria',Number(data?.id),dependencias);
    const aviso=!r.ok ? r.aviso : null;
    return NextResponse.json({venta:{...fullSale,vendedor_nombre:profile?.nombre||'Usuario'},finanzas:aviso},{status:201});
  }
  if(body.accion==='anular_venta'){
    if(auth.role!=='admin')return NextResponse.json({error:'Solo administración puede anular ventas.'},{status:403});
    const id=Number(body.venta_id),motivo=cleanText(body.motivo,500);if(!Number.isSafeInteger(id)||id<1||!motivo)return NextResponse.json({error:'Selecciona la venta e indica el motivo de anulación.'},{status:400});
    const {data,error}=await auth.supabase.rpc('libreria_cancelar_venta',{p_venta_id:id,p_motivo:motivo});
    if(error)return NextResponse.json({error:error.message},{status:400});
    const clienteFinanzas=createServiceRoleClient();
    const dependencias=clienteFinanzas?{clienteFinanzas:clienteFinanzas as unknown as ClienteSupabaseFinanzas}:{};
    const r=await ejecutarEventoFinanzasServidor(auth.supabase as unknown as SesionLike,'libreria',id,dependencias);
    const aviso=!r.ok ? r.aviso : null;
    return NextResponse.json({venta:data,finanzas:aviso});
  }
  if(body.accion==='movimiento'){
    const articleId=Number(body.articulo_id),quantity=Number(body.cantidad),presentationId=Number(body.presentacion_id),reason=cleanText(body.motivo,500),costTotal=body.costo_total==null?null:parseMoney(body.costo_total);
    if(!Number.isSafeInteger(articleId)||articleId<1||!Number.isSafeInteger(presentationId)||presentationId<1||!Number.isSafeInteger(quantity)||quantity===0||costTotal===null&&body.costo_total!=null||body.tipo==='entrada'&&costTotal===null)return NextResponse.json({error:'Revisa el artículo, presentación, cantidad y costo total de entrada.'},{status:400});
    const {data,error}=await auth.supabase.rpc('libreria_mover_stock_presentacion',{p_articulo_id:articleId,p_presentacion_id:presentationId,p_tipo:cleanText(body.tipo,20),p_cantidad:quantity,p_motivo:reason||null,p_costo_total:costTotal});
    if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({movimiento:data},{status:201});
  }
  if(body.accion==='presentacion'){
    const articleId=Number(body.articulo_id),id=Number(body.id),nombre=cleanText(body.nombre,80),factor=Number(body.factor),price=parseMoney(body.precio_venta),barcode=cleanText(body.codigo_barras,80)||null;
    if(!Number.isSafeInteger(articleId)||articleId<1||!nombre||!Number.isSafeInteger(factor)||factor<2||price===null)return NextResponse.json({error:'Indica nombre, factor entero mayor que uno y precio válido.'},{status:400});
    const values={articulo_id:articleId,nombre,factor,precio_venta:price,codigo_barras:barcode};
    const query=Number.isSafeInteger(id)&&id>0?auth.supabase.from('libreria_presentaciones').update(values).eq('id',id).eq('es_base',false):auth.supabase.from('libreria_presentaciones').insert(values);
    const {data,error}=await query.select().single();if(error)return NextResponse.json({error:error.code==='23505'?'El nombre o código de barras ya está registrado.':error.message},{status:400});
    return NextResponse.json({presentacion:data},{status:201});
  }
  if(body.accion==='categoria'){
    const nombre=cleanText(body.nombre,100);if(!nombre)return NextResponse.json({error:'Escribe el nombre de la categoría.'},{status:400});
    const id=Number(body.id),values={nombre,descripcion:cleanText(body.descripcion,300)||null,actualizado_en:new Date().toISOString()};
    const query=Number.isSafeInteger(id)&&id>0?auth.supabase.from('libreria_categorias').update(values).eq('id',id):auth.supabase.from('libreria_categorias').insert({...values,creado_por:auth.user.id});
    const {data,error}=await query.select().single();if(error)return NextResponse.json({error:error.code==='23505'?'Ya existe una categoría con ese nombre.':error.message},{status:400});
    return NextResponse.json({categoria:data},{status:201});
  }
  const nombre=cleanText(body.nombre,160),precioVenta=parseMoney(body.precio_venta),precioCosto=parseMoney(body.precio_costo);
  if(!nombre||precioVenta===null||precioCosto===null)return NextResponse.json({error:'Revisa el nombre y los precios del artículo.'},{status:400});
  const unit=cleanText(body.unidad_base,40)||'unidad';if(!unit||unit.length>40)return NextResponse.json({error:'Escribe una unidad base válida.'},{status:400});
  const stockMinimo=Number(body.stock_minimo??0);if(!Number.isSafeInteger(stockMinimo)||stockMinimo<0)return NextResponse.json({error:'El stock mínimo debe ser un entero igual o mayor a cero.'},{status:400});
  const categoriaId=body.categoria_id?Number(body.categoria_id):null;
  const imagePath=cleanText(body.imagen_path,500)||null,thumbnailPath=cleanText(body.imagen_thumb_path,500)||null;
  if(!isLibraryImagePair(imagePath,thumbnailPath))return NextResponse.json({error:'Las rutas de imagen no son válidas.'},{status:400});
  const id=Number(body.id);
  const isUpdate=Number.isSafeInteger(id)&&id>0;
  let initialPresentation:{nombre:string;factor:number;precio_venta:number}|null=null;
  if(body.presentacion_adicional!=null){
    if(isUpdate||!body.presentacion_adicional||typeof body.presentacion_adicional!=='object')return NextResponse.json({error:'La presentación inicial solo se agrega al crear un artículo.'},{status:400});
    const requested=body.presentacion_adicional as Record<string,unknown>,factor=Number(requested.factor),boxPrice=parseMoney(requested.precio_venta);
    if(cleanText(requested.nombre,80).toLowerCase()!=='caja'||!Number.isSafeInteger(factor)||factor<2||boxPrice===null)return NextResponse.json({error:'Para vender por caja, indica cuántas unidades contiene y su precio.'},{status:400});
    initialPresentation={nombre:'Caja',factor,precio_venta:boxPrice};
  }
  const values={codigo:cleanText(body.codigo,80)||null,codigo_barras:null,nombre,descripcion:cleanText(body.descripcion,1000)||null,categoria_id:categoriaId,marca:cleanText(body.marca,100)||null,unidad_base:unit,precio_costo:precioCosto,precio_venta:precioVenta,stock_minimo:stockMinimo,imagen_path:imagePath,imagen_thumb_path:thumbnailPath,actualizado_en:new Date().toISOString()};
  if(body.categoria_id&&!Number.isSafeInteger(values.categoria_id))return NextResponse.json({error:'La categoría seleccionada no es válida.'},{status:400});
  if(categoriaId){const {data:category}=await auth.supabase.from('libreria_categorias').select('id,activo').eq('id',categoriaId).maybeSingle();if(!category?.activo)return NextResponse.json({error:'Selecciona una categoría activa.'},{status:400});}
  const {data:previous}=isUpdate?await auth.supabase.from('libreria_articulos').select('imagen_path,imagen_thumb_path').eq('id',id).maybeSingle():{data:null};
  const oldPaths=[previous?.imagen_path,previous?.imagen_thumb_path].filter(isLibraryImagePath);
  const newPaths=[imagePath,thumbnailPath].filter(isLibraryImagePath);
  const removedPaths=oldPaths.filter(path=>!newPaths.includes(path));
  let storageAdmin:ReturnType<typeof createStorageAdminClient>|null=null;
  if(removedPaths.length){try{storageAdmin=createStorageAdminClient();}catch{return NextResponse.json({error:'Falta configurar la clave secreta de Supabase para reemplazar o quitar imágenes.'},{status:503});}}
  const query=isUpdate?auth.supabase.from('libreria_articulos').update(values).eq('id',id):auth.supabase.from('libreria_articulos').insert({...values,activo:true,creado_por:auth.user.id});
  const {data,error}=await query.select('*,libreria_categorias(id,nombre)').single();
  if(error)return NextResponse.json({error:error.code==='23505'?'El SKU o código de barras ya está registrado.':error.message},{status:400});
  const {data:base,error:baseError}=await auth.supabase.from('libreria_presentaciones').update({nombre:unit,precio_venta:precioVenta,codigo_barras:cleanText(body.codigo_barras,80)||null}).eq('articulo_id',data.id).eq('es_base',true).select().single();
  if(baseError)return NextResponse.json({error:baseError.message},{status:400});
  if(initialPresentation){const {error:additionalError}=await auth.supabase.from('libreria_presentaciones').insert({articulo_id:data.id,...initialPresentation});if(additionalError)return NextResponse.json({error:additionalError.message},{status:400});}
  let cleanupWarning:string|undefined;
  if(storageAdmin&&removedPaths.length){const {error:removeError}=await storageAdmin.storage.from('libreria-articulos').remove(removedPaths);if(removeError)cleanupWarning='El artículo se guardó, pero no se pudo borrar la imagen anterior.';}
  return NextResponse.json({articulo:{...data,libreria_presentaciones:[base]},warning:cleanupWarning},{status:201});
}

export async function PATCH(request:Request){
  const auth=await authorize();if('error' in auth)return auth.error;
  let body:Record<string,unknown>;try{body=await request.json();}catch{return NextResponse.json({error:'Datos inválidos.'},{status:400});}
  const id=Number(body.id);if(!Number.isSafeInteger(id)||id<1)return NextResponse.json({error:'Identificador inválido.'},{status:400});
  if(body.tipo==='presentacion'){
    const {data,error}=await auth.supabase.from('libreria_presentaciones').update({activa:body.activo===true}).eq('id',id).eq('es_base',false).select().single();
    if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({presentacion:data});
  }
  if(body.tipo==='categoria'){
    const {data,error}=await auth.supabase.from('libreria_categorias').update({activo:body.activo===true,actualizado_en:new Date().toISOString()}).eq('id',id).select().single();
    if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({categoria:data});
  }
  const {data,error}=await auth.supabase.from('libreria_articulos').update({activo:body.activo===true,actualizado_en:new Date().toISOString()}).eq('id',id).select().single();
  if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({articulo:data});
}
