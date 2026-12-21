export type ParsedInvoiceLine={
  codigo:string;
  codigo_barras:string;
  nombre:string;
  precio_costo:number;
  precio_venta:number|null;
  tipo_presentacion?:'unidad'|'caja';
  unidades_por_caja?:number|null;
  precio_venta_caja?:number|null;
  stock_actual:number;
  imagen_path:string|null;
  imagen_thumb_path:string|null;
};

type Token={value:string;start:number;end:number};
type BarcodeMatch={raw:string;digits:string;start:number;end:number};
type PriceMatch={raw:string;value:number;start:number;end:number;currency:boolean};
type QuantityMatch={raw:string;value:number;start:number;end:number};
type RowAnchor={kind:'code'|'barcode';token:string};

const MAX_ITEMS=300;
const TOKEN_PATTERN=/\S+/g;
const CURRENCY_PRICE=/\bQ\s*\.?\s*([0-9][0-9.,]*)/gi;
const BARE_PRICE=/(\d{1,7}[.,]\d{2,4})/g;

function tokensOf(text:string):Token[]{
  return [...text.matchAll(TOKEN_PATTERN)].map(match=>({value:match[0],start:match.index??0,end:(match.index??0)+match[0].length}));
}

function parseAmount(raw:string):number|null{
  let value=raw.trim().replace(/\s+/g,'').replace(/[.,]+$/,'');
  if(!value)return null;
  const commas=(value.match(/,/g)||[]).length;
  const dots=(value.match(/\./g)||[]).length;
  if(commas&&dots){
    const lastComma=value.lastIndexOf(','),lastDot=value.lastIndexOf('.');
    if(lastComma>lastDot)value=value.replace(/\./g,'').replace(/,/g,'.');
    else value=value.replace(/,/g,'');
  }else if(commas){
    const parts=value.split(',');
    if(parts.length>2)value=parts.slice(1).every(part=>part.length===3)?parts.join(''):parts.join('.');
    else{
      const [whole,fraction]=parts;
      value=fraction.length===3&&whole.length<=3?whole+fraction:`${whole}.${fraction}`;
    }
  }else if(dots){
    const parts=value.split('.');
    if(parts.length>2)value=parts.slice(1).every(part=>part.length===3)?parts.join(''):parts.join('.');
  }
  const amount=Number(value);
  if(!Number.isFinite(amount)||amount<0)return null;
  return Math.round(amount*10000)/10000;
}

function findBarcodes(text:string):BarcodeMatch[]{
  const matches:BarcodeMatch[]=[];
  for(const match of text.matchAll(/\b\d{8,14}\b/g)){
    const start=match.index??0;
    matches.push({raw:match[0],digits:match[0],start,end:start+match[0].length});
  }
  for(const match of text.matchAll(/\b\d{1,5}(?:-\d{1,7}){2,5}\b/g)){
    const digits=match[0].replace(/\D/g,'');
    if(digits.length<10||digits.length>14)continue;
    const start=match.index??0;
    if(matches.some(existing=>start<existing.end&&start+match[0].length>existing.start))continue;
    matches.push({raw:match[0],digits,start,end:start+match[0].length});
  }
  return matches.sort((a,b)=>a.start-b.start);
}

function chooseBarcode(matches:BarcodeMatch[]):BarcodeMatch|null{
  if(!matches.length)return null;
  return matches.find(match=>match.digits.length===13)||[...matches].sort((a,b)=>b.digits.length-a.digits.length||a.start-b.start)[0];
}

function isPriceToken(value:string){
  return /^Q\s*\.?\s*\d/i.test(value)||/^\d{1,7}[.,]\d{1,4}[.,;:]?$/.test(value);
}

function isCodeToken(value:string){
  const clean=value.replace(/[.,;:)]+$/,'');
  if(!clean||isPriceToken(clean))return false;
  if(/^[A-Za-z]{1,5}[-_.\/]?\d{2,12}$/.test(clean))return true;
  if(/^\d{3,14}$/.test(clean))return true;
  if(/^\d{1,4}[-_.\/]\d{1,8}(?:[-_.\/]\d{1,8})*$/.test(clean))return true;
  if(/^[A-Za-z0-9][A-Za-z0-9._\-\/]{2,15}$/.test(clean)&&/[A-Za-z]/.test(clean)&&(clean.match(/\d/g)||[]).length>=2)return true;
  return false;
}

function isBarcodeToken(value:string){
  const clean=value.replace(/[.,;:)]+$/,'');
  if(!/^[\d-]+$/.test(clean))return false;
  const digits=clean.replace(/-/g,'');
  return digits.length>=8&&digits.length<=14&&(clean===digits||digits.length>=10);
}

function isStrongCodeToken(value:string){
  const clean=value.replace(/[.,;:)]+$/,'');
  if(!clean||isPriceToken(clean))return false;
  return /^[A-Za-z]\d{4,6}$/.test(clean)||/^[A-Za-z]{2}\d{4,5}$/.test(clean)||/^[A-Za-z]{1,4}[-_.\/]\d{3,8}$/.test(clean);
}

function rowAnchor(line:string,broad:boolean):RowAnchor|null{
  const tokens=tokensOf(line);
  if(!tokens.length)return null;
  let index=0;
  while(index<tokens.length-1&&/^\d{1,3}[.)-]?$/.test(tokens[index].value)){
    const next=tokens[index+1].value;
    if(isBarcodeToken(next)||(broad?isCodeToken(next):isStrongCodeToken(next)))index++;
    else break;
  }
  const candidate=tokens[index].value.replace(/[.,;:)]+$/,'');
  if(isBarcodeToken(candidate))return{kind:'barcode',token:candidate};
  if((broad?isCodeToken(candidate):isStrongCodeToken(candidate)))return{kind:'code',token:candidate};
  return null;
}

function isNoiseLine(line:string){
  const value=line.trim().toLowerCase();
  if(!value)return true;
  if(/^(p[aá]gina|page)\b/.test(value)&&/\d/.test(value))return true;
  if(/^(c[oó]digo|descripci[oó]n|cantidad|precio|barras)\b/.test(value))return true;
  if(/^(sub\s*total|gran\s*total|total\b|iva\b|impuesto|descuento|suma\b|saldo|observaciones|firma|recibido|nota\b|nit\b|cliente|proveedor|direcci[oó]n|tel[eé]fono|correo|fecha\b|pedido\b|orden\b|factura\b|www\.|https?:)/.test(value)&&!/\d{8,14}/.test(value))return true;
  return false;
}

function findPriceMatches(text:string):PriceMatch[]{
  const matches:PriceMatch[]=[];
  for(const match of text.matchAll(CURRENCY_PRICE)){
    const value=parseAmount(match[1]);
    if(value===null)continue;
    const start=match.index??0;
    matches.push({raw:match[0],value,start,end:start+match[0].length,currency:true});
  }
  if(matches.length)return matches.sort((a,b)=>a.start-b.start);
  for(const match of text.matchAll(BARE_PRICE)){
    const start=match.index??0,end=start+match[0].length;
    if(/[\d.,]/.test(text[start-1]??'')||/[\d.,]/.test(text[end]??''))continue;
    const value=parseAmount(match[1]);
    if(value===null||value<=0)continue;
    matches.push({raw:match[0],value,start,end,currency:false});
  }
  return matches.sort((a,b)=>a.start-b.start);
}

function findQuantity(text:string,priceStart:number):QuantityMatch|null{
  const before=text.slice(0,priceStart);
  const match=before.match(/(?:^|[\s|;])(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:UN|UND|UNI|UNIDAD(?:ES)?|PZA(?:S)?|PIEZAS?|CAJAS?|DOCENAS?)?\s*$/i);
  if(!match||match.index===undefined)return null;
  const raw=match[1],value=Number(raw.replace(',','.'));
  if(!Number.isFinite(value)||value<=0||!Number.isInteger(value))return null;
  const start=match.index+match[0].indexOf(raw);
  return{raw,value,start,end:start+raw.length};
}

function findCode(text:string,barcode:BarcodeMatch|null):Token|null{
  const tokens=tokensOf(text);
  let index=0;
  while(index<tokens.length-1&&/^\d{1,3}[.)-]?$/.test(tokens[index].value)){
    const next=tokens[index+1].value;
    if(isBarcodeToken(next)||isCodeToken(next))index++;
    else break;
  }
  for(let i=index;i<Math.min(tokens.length,index+1);i++){
    const token=tokens[i],clean=token.value.replace(/[.,;:)]+$/,'');
    if(barcode&&/^[\d-]+$/.test(clean)&&clean.replace(/\D/g,'')===barcode.digits)continue;
    if(isCodeToken(clean))return{value:clean,start:token.start,end:token.start+clean.length};
  }
  return null;
}

function cleanDescription(raw:string){
  const value=raw
    .replace(/^[\s|;:\-–—]+/,'')
    .replace(/[\s|;:\-–—]+$/,'')
    .replace(/^GE[\s.:-]*/i,'')
    .replace(/^(?:UN|UND|UNI|UNIDAD(?:ES)?|PZA(?:S)?|PIEZAS?|CAJAS?|DOCENAS?|U\/M|UM)\b[\s.:-]*/i,'')
    .replace(/[\s.:-]*\b(?:UN|UND|UNI|UNIDAD(?:ES)?|PZA(?:S)?|PIEZAS?|CAJAS?|DOCENAS?|U\/M|UM)$/i,'')
    .replace(/\s+/g,' ')
    .trim();
  return value;
}

function parseBlock(lines:string[]):ParsedInvoiceLine|null{
  const block=lines.join(' ').replace(/\s+/g,' ').trim();
  if(!block)return null;
  const prices=findPriceMatches(block);
  if(!prices.length)return null;
  const price=prices[0];
  const quantity=findQuantity(block,price.start);
  const barcode=chooseBarcode(findBarcodes(block));
  const code=findCode(block,barcode);
  if(!code&&!barcode)return null;
  const start=Math.max(code?.end??0,barcode?.end??0);
  const end=quantity&&quantity.start>start?quantity.start:price.start;
  if(end<=start)return null;
  const name=cleanDescription(block.slice(start,end));
  if(name.length<2)return null;
  return{
    codigo:code?.value.slice(0,80)??'',
    codigo_barras:barcode?.digits.slice(0,80)??'',
    nombre:name.slice(0,160),
    precio_costo:price.value,
    precio_venta:null,
    tipo_presentacion:'unidad',
    unidades_por_caja:null,
    precio_venta_caja:null,
    stock_actual:quantity?.value??1,
    imagen_path:null,
    imagen_thumb_path:null,
  };
}

function fallbackParse(lines:string[]):ParsedInvoiceLine[]{
  const blocks:string[][]=[];
  let buffer:string[]=[];
  for(const line of lines){
    if(isNoiseLine(line)){buffer=[];continue;}
    buffer.push(line);
    if(findPriceMatches(line).length){
      blocks.push(buffer);
      buffer=[];
    }
    if(buffer.length>15)buffer.shift();
  }
  if(buffer.length&&findPriceMatches(buffer.join(' ')).length)blocks.push(buffer);
  return blocks.map(parseBlock).filter((item):item is ParsedInvoiceLine=>item!==null);
}

function groupBlocks(lines:string[],broad:boolean):string[][]{
  const blocks:string[][]=[];
  let current:string[]|null=null;

  for(const line of lines){
    const anchor=rowAnchor(line,broad);
    if(isNoiseLine(line)&&!anchor){
      if(current){blocks.push(current);current=null;}
      continue;
    }
    if(anchor){
      const currentText=current?.join(' ')??'';
      const appendBarcode=anchor.kind==='barcode'&&current&&!findBarcodes(currentText).length&&!findPriceMatches(currentText).length;
      if(current&&appendBarcode){current.push(line);continue;}
      if(current)blocks.push(current);
      current=[line];
    }else if(current){
      current.push(line);
    }
  }
  if(current)blocks.push(current);
  return blocks;
}

function itemsFromBlocks(blocks:string[][]):ParsedInvoiceLine[]{
  const items:ParsedInvoiceLine[]=[];
  const seen=new Set<string>();
  for(const block of blocks){
    const item=parseBlock(block);
    if(!item)continue;
    const key=item.codigo_barras||item.codigo||item.nombre.toLowerCase();
    if(seen.has(key))continue;
    seen.add(key);
    items.push(item);
  }
  return items.slice(0,MAX_ITEMS);
}

export function parseLibraryInvoiceItems(text:string):ParsedInvoiceLine[]{
  const lines=text.replace(/\r\n?/g,'\n').replace(/\u00a0/g,' ').split('\n').map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean);
  const strict=itemsFromBlocks(groupBlocks(lines,false));
  const broad=itemsFromBlocks(groupBlocks(lines,true));
  const coded=(items:ParsedInvoiceLine[])=>items.filter(item=>item.codigo).length;
  if(strict.length&&coded(strict)>=coded(broad))return strict;
  if(broad.length)return broad;
  const items:ParsedInvoiceLine[]=[];
  const seen=new Set<string>();
  for(const item of fallbackParse(lines)){
    const key=item.codigo_barras||item.codigo||item.nombre.toLowerCase();
    if(seen.has(key))continue;
    seen.add(key);
    items.push(item);
  }
  return items.slice(0,MAX_ITEMS);
}
