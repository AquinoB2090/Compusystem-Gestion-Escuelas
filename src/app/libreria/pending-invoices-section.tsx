'use client';

import Image from 'next/image';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useLibraryFeedback } from './feedback';
import { toast } from '../ui/Toaster';

type InvoiceItem={codigo:string;nombre:string;codigo_barras:string;precio_costo:number;precio_venta:number|null;tipo_presentacion:'unidad'|'caja';unidades_por_caja:number|null;precio_venta_caja:number|null;stock_actual:number;imagen_path:string|null;imagen_thumb_path:string|null};
type PendingInvoice={id:number;nombre_archivo:string;texto_extraido:string;articulos:InvoiceItem[];creado_en:string;source_url:string|null};

const emptyItem:InvoiceItem={codigo:'',nombre:'',codigo_barras:'',precio_costo:0,precio_venta:null,tipo_presentacion:'unidad',unidades_por_caja:null,precio_venta_caja:null,stock_actual:1,imagen_path:null,imagen_thumb_path:null};
const dateFormat=new Intl.DateTimeFormat('es-GT',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Guatemala'});

export default function PendingInvoicesSection({onDone}:{onDone:()=>void}){
  const supabase=useMemo(()=>createClient(),[]);
  const [invoices,setInvoices]=useState<PendingInvoice[]>([]);const [file,setFile]=useState<File|null>(null);const [busy,setBusy]=useState(false);const [imageBusy,setImageBusy]=useState('');const {error,notice,setError,setNotice}=useLibraryFeedback();
  const imageUrl=(path:string|null)=>{if(!path)return null;if(path.startsWith('http'))return path;return supabase.storage.from('libreria-articulos').getPublicUrl(path).data.publicUrl;};
  const load=useCallback(async()=>{const response=await fetch('/api/libreria/facturas');const data=await response.json().catch(()=>({}));if(!response.ok){setError(data.error||'No se pudieron cargar las facturas.');return;}setInvoices(data.facturas||[]);},[setError]);
  useEffect(()=>{void load();},[load]);
  async function upload(){if(!file)return;if(file.size>20*1024*1024){setError('El PDF debe pesar como maximo 20 MB.');return;}setBusy(true);setError('');const user=(await supabase.auth.getUser()).data.user;if(!user){setBusy(false);setError('Inicia sesión para subir la factura.');return;}const path=`${user.id}/${crypto.randomUUID()}.pdf`;const uploaded=await supabase.storage.from('libreria-facturas').upload(path,file,{contentType:'application/pdf',upsert:false});if(uploaded.error){setBusy(false);setError('No se pudo subir el PDF.');return;}const response=await fetch('/api/libreria/facturas',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storage_path:path,nombre_archivo:file.name})});const data=await response.json().catch(()=>({}));setBusy(false);if(!response.ok){setError(data.error||`No se pudo procesar la factura (error ${response.status}).`);return;}setFile(null);setNotice(`Factura procesada: ${data.articulos_detectados} productos detectados${data.imagenes_importadas?` y ${data.imagenes_importadas} imágenes importadas del PDF`:''}. Revisa los datos antes de confirmar.`);await load();}
  function change(id:number,index:number,key:keyof InvoiceItem,value:string|number|null){setInvoices(current=>current.map(invoice=>invoice.id===id?{...invoice,articulos:invoice.articulos.map((item,i)=>i===index?{...item,[key]:value}:item)}:invoice));}
  function addItem(id:number){setInvoices(current=>current.map(invoice=>invoice.id===id?{...invoice,articulos:[...invoice.articulos,{...emptyItem}]}:invoice));toast.info('Producto agregado manualmente. Completa sus datos.');}
  function removeItem(id:number,index:number){setInvoices(current=>current.map(invoice=>invoice.id===id?{...invoice,articulos:invoice.articulos.filter((_,i)=>i!==index)}:invoice));toast.info('Producto quitado de la revisión.');}
  async function uploadImage(id:number,index:number,file?:File){if(!file)return;const marker=`${id}-${index}`;setImageBusy(marker);setError('');const body=new FormData();body.append('imagen',file,file.name);const response=await fetch('/api/libreria/imagenes',{method:'POST',body});const data=await response.json().catch(()=>({}));setImageBusy('');if(!response.ok){setError(data.error||'No se pudo subir la imagen.');return;}setInvoices(current=>current.map(invoice=>invoice.id===id?{...invoice,articulos:invoice.articulos.map((item,i)=>i===index?{...item,imagen_path:data.imagen_path,imagen_thumb_path:data.imagen_thumb_path}:item)}:invoice));toast.success('Imagen del producto lista.');}
  async function save(invoice:PendingInvoice){setBusy(true);setError('');const response=await fetch('/api/libreria/facturas',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({accion:'guardar',id:invoice.id,articulos:invoice.articulos})});const data=await response.json().catch(()=>({}));setBusy(false);if(!response.ok){setError(data.error||'No se pudo guardar la revisión.');return;}setNotice('Cambios guardados.');}
  const complete=(item:InvoiceItem)=>Boolean(item.nombre.trim()&&item.precio_venta!==null&&item.precio_venta>0&&item.imagen_path&&item.imagen_thumb_path&&(item.tipo_presentacion!=='caja'||Number.isSafeInteger(item.unidades_por_caja)&&Number(item.unidades_por_caja)>1&&item.precio_venta_caja!==null&&item.precio_venta_caja>=0));
  async function confirm(invoice:PendingInvoice){if(!invoice.articulos.length){setError('Agrega al menos un producto.');return;}if(invoice.articulos.some(item=>!complete(item))){setError('Completa precios, datos de caja cuando aplique e imagen para cada producto.');return;}setBusy(true);setError('');const response=await fetch('/api/libreria/facturas',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({accion:'confirmar',id:invoice.id,articulos:invoice.articulos})});const data=await response.json().catch(()=>({}));setBusy(false);if(!response.ok){setError(data.error||'No se pudo registrar. Revisa si hay códigos de barras duplicados.');return;}setNotice(`${data.registrados} productos agregados al inventario.`);await load();onDone();}
  async function confirmItem(invoice:PendingInvoice,index:number){const item=invoice.articulos[index];if(!item){setError('El producto seleccionado no existe.');return;}if(!complete(item)){setError('Completa precios, datos de caja cuando aplique e imagen del producto.');return;}setBusy(true);setError('');const response=await fetch('/api/libreria/facturas',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({accion:'confirmar_articulo',id:invoice.id,indice:index,articulos:invoice.articulos})});const data=await response.json().catch(()=>({}));setBusy(false);if(!response.ok){setError(data.error||'No se pudo registrar el producto.');return;}const restantes=Number(data.restantes)||0;setNotice(restantes>0?`Producto registrado. Quedan ${restantes} por confirmar.`:'Producto registrado. La factura quedó completa.');await load();onDone();}
  return <section className="workshop-panel library-inventory library-invoice-panel">
    <div className="library-section-heading">
      <div><h2>Inventario desde facturas</h2><p>Sube una factura PDF, revisa los productos detectados y completa precio de venta e imagen. Puedes confirmar producto por producto o registrar todo el inventario de una vez.</p></div>
      {Boolean(invoices.length)&&<span className="library-invoice-count">{invoices.length} {invoices.length===1?'factura pendiente':'facturas pendientes'}</span>}
    </div>
    {error&&<div className="installation-alert" role="alert">{error}</div>}{notice&&<div className="library-notice" role="status">{notice}</div>}
    <div className="library-invoice-upload"><label><span>Factura PDF</span><input type="file" accept="application/pdf,.pdf" onChange={event=>setFile(event.currentTarget.files?.[0]||null)}/></label><button className="installation-primary-link" disabled={!file||busy} onClick={()=>void upload()}>{busy?'Procesando PDF…':'Subir y extraer texto'}</button><small>Hasta 20 MB. Reconoce productos de varias líneas y precios de 2 a 4 decimales. El PDF debe contener texto seleccionable; los escaneos como imagen requieren OCR.</small></div>
    {!invoices.length&&<div className="workshop-empty"><b>No hay facturas pendientes.</b><span>Sube una factura para preparar los productos.</span></div>}
    <div className="library-pending-invoices">{invoices.map(invoice=><article key={invoice.id} className="library-pending-invoice">
      <header className="library-pending-head"><div><h3>{invoice.nombre_archivo}</h3><p>{invoice.articulos.length} productos detectados · {dateFormat.format(new Date(invoice.creado_en))}</p>{invoice.source_url&&<a href={invoice.source_url} target="_blank" rel="noreferrer">Abrir PDF original</a>}</div><div className="library-pending-actions"><button className="workshop-secondary" disabled={busy} onClick={()=>void save(invoice)}>Guardar revisión</button><button className="installation-primary-link" disabled={busy||Boolean(imageBusy)} onClick={()=>void confirm(invoice)}>Confirmar inventario</button></div></header>
      <div className="library-pending-items">{invoice.articulos.map((item,index)=><div className="library-pending-item" key={`${invoice.id}-${index}`}>
        <div className="library-pending-item-head"><b>Producto {index+1}</b><div className="library-pending-item-actions"><button className="library-pending-confirm" disabled={busy||Boolean(imageBusy)} onClick={()=>void confirmItem(invoice,index)}>Confirmar producto</button><button className="library-pending-remove" onClick={()=>removeItem(invoice.id,index)}>Quitar producto</button></div></div>
        <div className="library-pending-fields">
          <label>Código interno<input value={item.codigo} onChange={event=>change(invoice.id,index,'codigo',event.target.value)}/></label>
          <label className="library-pending-name">Nombre<input value={item.nombre} onChange={event=>change(invoice.id,index,'nombre',event.target.value)}/></label>
          <label>Código de barras<input value={item.codigo_barras} onChange={event=>change(invoice.id,index,'codigo_barras',event.target.value)}/></label>
          <label>Precio de compra {item.tipo_presentacion==='caja'?'por caja':'por unidad'} (Q)<input type="number" min="0" step="0.01" value={item.precio_costo} onChange={event=>change(invoice.id,index,'precio_costo',Number(event.target.value))}/></label>
          <label>Stock actual {item.tipo_presentacion==='caja'?'en cajas':'en unidades'}<input type="number" min="0" step="1" value={item.stock_actual} onChange={event=>change(invoice.id,index,'stock_actual',Number(event.target.value))}/></label>
          <label>Venta por<select value={item.tipo_presentacion||'unidad'} onChange={event=>change(invoice.id,index,'tipo_presentacion',event.target.value as 'unidad'|'caja') }><option value="unidad">Unidad</option><option value="caja">Caja y unidad</option></select></label>
          {item.tipo_presentacion==='caja'&&<label>Unidades por caja *<input type="number" min="2" step="1" value={item.unidades_por_caja??''} onChange={event=>change(invoice.id,index,'unidades_por_caja',event.target.value===''?null:Number(event.target.value))}/></label>}
          <label>Precio de venta por unidad (Q) *<input type="number" min="0.01" step="0.01" value={item.precio_venta??''} onChange={event=>change(invoice.id,index,'precio_venta',event.target.value===''?null:Number(event.target.value))}/></label>
          {item.tipo_presentacion==='caja'&&<label>Precio de venta por caja (Q) *<input type="number" min="0" step="0.01" value={item.precio_venta_caja??''} onChange={event=>change(invoice.id,index,'precio_venta_caja',event.target.value===''?null:Number(event.target.value))}/></label>}
          <label className="library-pending-image">Imagen del producto *
            <div className="library-pending-image-preview">
              {item.imagen_path
                ? <Image unoptimized width={800} height={600} src={imageUrl(item.imagen_thumb_path||item.imagen_path)||''} alt={`Miniatura de ${item.nombre||'producto'}`} loading="lazy"/>
                : <span className="library-pending-image-empty">Sin imagen</span>}
              <small>{item.imagen_path?(imageBusy===`${invoice.id}-${index}`?'Actualizando imagen…':'Imagen lista'):'Sube una foto para este producto.'}</small>
            </div>
            <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" disabled={imageBusy===`${invoice.id}-${index}`} onChange={event=>{const image=event.currentTarget.files?.[0];event.currentTarget.value='';void uploadImage(invoice.id,index,image);}}/>
          </label>
        </div>
      </div>)}</div>
      <div className="library-pending-footer"><button className="workshop-secondary" onClick={()=>addItem(invoice.id)}>＋ Agregar producto manualmente</button></div>
      <details className="library-invoice-text"><summary>Ver texto extraído del PDF</summary><pre>{invoice.texto_extraido||'No se extrajo texto.'}</pre></details>
    </article>)}</div>
  </section>;
}
