import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

async function authorize() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: 'Inicia sesión.' }, { status: 401 }) };
  const { data: profile } = await supabase.from('perfiles').select('rol').eq('id', user.id).eq('activo', true).maybeSingle();
  if (!profile || !['admin', 'ventas'].includes(profile.rol)) return { error: NextResponse.json({ error: 'No tienes acceso a Librería.' }, { status: 403 }) };
  return { supabase, user };
}

const cleanText=(value:unknown,max=500)=>typeof value==='string'?value.trim().slice(0,max):'';
const parseMoney=(value:unknown)=>{const amount=Number(value);return Number.isFinite(amount)&&amount>=0&&amount<=9999999999.99?Math.round(amount*100)/100:null;};

export async function GET(request:Request) {
  const auth=await authorize();if('error' in auth)return auth.error;
  const params=new URL(request.url).searchParams;
  if(params.get('vista')==='movimientos'){
    const page=Math.max(1,Number(params.get('page'))||1),pageSize=Math.min(100,Math.max(1,Number(params.get('pageSize'))||50));
    let movementsQuery=auth.supabase.from('libreria_movimientos_stock').select('id,articulo_id,tipo,cantidad,stock_anterior,stock_nuevo,motivo,venta_id,creado_en,libreria_articulos(nombre,codigo),perfiles(nombre)',{count:'exact'}).order('creado_en',{ascending:false}).range((page-1)*pageSize,page*pageSize-1);
    const articleId=Number(params.get('articulo'));if(Number.isSafeInteger(articleId)&&articleId>0)movementsQuery=movementsQuery.eq('articulo_id',articleId);
    if(['entrada','salida_venta','ajuste','devolucion'].includes(params.get('tipo')||''))movementsQuery=movementsQuery.eq('tipo',params.get('tipo'));
    if(params.get('desde'))movementsQuery=movementsQuery.gte('creado_en',`${params.get('desde')}T00:00:00-06:00`);
    if(params.get('hasta'))movementsQuery=movementsQuery.lt('creado_en',`${params.get('hasta')}T00:00:00-06:00`);
    const [movements,items]=await Promise.all([movementsQuery,auth.supabase.from('libreria_articulos').select('id,codigo,nombre,stock_actual,activo').order('nombre').limit(5000)]);
    if(movements.error||items.error)return NextResponse.json({error:movements.error?.message||items.error?.message},{status:500});
    return NextResponse.json({movimientos:movements.data??[],articulos:items.data??[],total:movements.count??0,pagina:page,tamano:pageSize});
  }
  const page=Math.max(1,Number(params.get('page'))||1),pageSize=Math.min(100,Math.max(1,Number(params.get('pageSize'))||20));
  const allowedSort=['nombre','codigo','precio_venta','stock_actual','creado_en','actualizado_en'];
  const sort=params.get('sort')||'nombre',ascending=params.get('direction')!=='desc';
  let query=auth.supabase.from('libreria_articulos').select('*,libreria_categorias(id,nombre)',{count:'exact'}).order(allowedSort.includes(sort)?sort:'nombre',{ascending}).range((page-1)*pageSize,page*pageSize-1);
  const search=cleanText(params.get('q'),100).replace(/[%,()]/g,' ').trim();
  if(search)query=query.or(`nombre.ilike.%${search}%,codigo.ilike.%${search}%,codigo_barras.ilike.%${search}%`);
  if(params.get('categoria'))query=query.eq('categoria_id',Number(params.get('categoria')));
  if(params.get('estado')==='activo')query=query.eq('activo',true);else if(params.get('estado')==='inactivo')query=query.eq('activo',false);
  if(params.get('stock')==='bajo')query=query.eq('stock_bajo',true);else if(params.get('stock')==='agotado')query=query.eq('agotado',true);
  const [articles,categories,sales]=await Promise.all([
    query,
    auth.supabase.from('libreria_categorias').select('id,nombre,descripcion,activo').order('nombre'),
    auth.supabase.from('libreria_ventas').select('id,numero,total,notas,creado_en,libreria_venta_detalles(nombre_articulo,cantidad,precio_unitario,subtotal)').order('creado_en',{ascending:false}).limit(100),
  ]);
  if(articles.error||categories.error||sales.error)return NextResponse.json({error:articles.error?.message||categories.error?.message||sales.error?.message},{status:500});
  return NextResponse.json({articulos:articles.data??[],total:articles.count??0,pagina:page,tamano:pageSize,categorias:categories.data??[],ventas:sales.data??[]});
}

export async function POST(request:Request) {
  const auth=await authorize();if('error' in auth)return auth.error;
  let body:Record<string,unknown>;try{body=await request.json();}catch{return NextResponse.json({error:'Datos inválidos.'},{status:400});}
  if(body.accion==='venta'){
    if(!Array.isArray(body.items))return NextResponse.json({error:'Agrega artículos a la venta.'},{status:400});
    const {data,error}=await auth.supabase.rpc('libreria_registrar_venta',{p_items:body.items,p_notas:cleanText(body.notas,500)||null});
    if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({venta:data},{status:201});
  }
  if(body.accion==='movimiento'){
    const articleId=Number(body.articulo_id),quantity=Number(body.cantidad),type=cleanText(body.tipo,20),reason=cleanText(body.motivo,500);
    if(!Number.isSafeInteger(articleId)||articleId<1||!Number.isSafeInteger(quantity)||quantity===0||!['entrada','ajuste','devolucion'].includes(type))return NextResponse.json({error:'Revisa el artículo, tipo y cantidad del movimiento.'},{status:400});
    const {data,error}=await auth.supabase.rpc('libreria_mover_stock',{p_articulo_id:articleId,p_tipo:type,p_cantidad:quantity,p_motivo:reason||null});
    if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({movimiento:data},{status:201});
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
  const unit=cleanText(body.unidad_medida,20)||'unidad';if(!['unidad','paquete','caja','docena'].includes(unit))return NextResponse.json({error:'Selecciona una unidad de medida válida.'},{status:400});
  const stockMinimo=Number(body.stock_minimo??0);if(!Number.isSafeInteger(stockMinimo)||stockMinimo<0)return NextResponse.json({error:'El stock mínimo debe ser un entero igual o mayor a cero.'},{status:400});
  const categoriaId=body.categoria_id?Number(body.categoria_id):null;
  const values={codigo:cleanText(body.codigo,80)||null,codigo_barras:cleanText(body.codigo_barras,80)||null,nombre,descripcion:cleanText(body.descripcion,1000)||null,categoria_id:categoriaId,marca:cleanText(body.marca,100)||null,unidad_medida:unit,precio_costo:precioCosto,precio_venta:precioVenta,stock_minimo:stockMinimo,imagen_url:cleanText(body.imagen_url,1000)||null,actualizado_en:new Date().toISOString()};
  if(body.categoria_id&&!Number.isSafeInteger(values.categoria_id))return NextResponse.json({error:'La categoría seleccionada no es válida.'},{status:400});
  if(categoriaId){const {data:category}=await auth.supabase.from('libreria_categorias').select('id,activo').eq('id',categoriaId).maybeSingle();if(!category?.activo)return NextResponse.json({error:'Selecciona una categoría activa.'},{status:400});}
  const id=Number(body.id);
  const query=Number.isSafeInteger(id)&&id>0?auth.supabase.from('libreria_articulos').update(values).eq('id',id):auth.supabase.from('libreria_articulos').insert({...values,activo:true,creado_por:auth.user.id});
  const {data,error}=await query.select('*,libreria_categorias(id,nombre)').single();
  if(error)return NextResponse.json({error:error.code==='23505'?'El SKU o código de barras ya está registrado.':error.message},{status:400});
  return NextResponse.json({articulo:data},{status:201});
}

export async function PATCH(request:Request){
  const auth=await authorize();if('error' in auth)return auth.error;
  let body:Record<string,unknown>;try{body=await request.json();}catch{return NextResponse.json({error:'Datos inválidos.'},{status:400});}
  const id=Number(body.id);if(!Number.isSafeInteger(id)||id<1)return NextResponse.json({error:'Identificador inválido.'},{status:400});
  if(body.tipo==='categoria'){
    const {data,error}=await auth.supabase.from('libreria_categorias').update({activo:body.activo===true,actualizado_en:new Date().toISOString()}).eq('id',id).select().single();
    if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({categoria:data});
  }
  const {data,error}=await auth.supabase.from('libreria_articulos').update({activo:body.activo===true,actualizado_en:new Date().toISOString()}).eq('id',id).select().single();
  if(error)return NextResponse.json({error:error.message},{status:400});return NextResponse.json({articulo:data});
}
