// Generación de libros .xlsx para los informes de Finanzas, sin dependencias nuevas.
// Construye un OOXML mínimo dentro de un ZIP almacenado (sin compresión) con CRC32 propio.
export interface HojaXlsx {
  nombre: string;
  encabezados: string[];
  filas: (string | number)[][];
}

interface EntradaZip {
  nombre: string;
  contenido: string;
}

const CABECERA_ZIP = 0x04034b50;
const CENTRAL_ZIP = 0x02014b50;
const FIN_ZIP = 0x06054b50;

const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256);
  for (let indice = 0; indice < 256; indice += 1) {
    let valor = indice;
    for (let bit = 0; bit < 8; bit += 1) valor = (valor & 1) ? (0xEDB88320 ^ (valor >>> 1)) : (valor >>> 1);
    tabla[indice] = valor >>> 0;
  }
  return tabla;
})();

export function crc32(datos: Uint8Array): number {
  let crc = 0xFFFFFFFF;
  for (let indice = 0; indice < datos.length; indice += 1) {
    crc = TABLA_CRC[(crc ^ datos[indice]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function aUtf8(texto: string): Uint8Array {
  const bytes: number[] = [];
  for (let indice = 0; indice < texto.length; indice += 1) {
    let codigo = texto.charCodeAt(indice);
    if (codigo >= 0xD800 && codigo <= 0xDBFF && indice + 1 < texto.length) {
      const siguiente = texto.charCodeAt(indice + 1);
      if (siguiente >= 0xDC00 && siguiente <= 0xDFFF) {
        codigo = 0x10000 + ((codigo - 0xD800) << 10) + (siguiente - 0xDC00);
        indice += 1;
      }
    }
    if (codigo < 0x80) bytes.push(codigo);
    else if (codigo < 0x800) bytes.push(0xC0 | (codigo >> 6), 0x80 | (codigo & 0x3F));
    else if (codigo < 0x10000) bytes.push(0xE0 | (codigo >> 12), 0x80 | ((codigo >> 6) & 0x3F), 0x80 | (codigo & 0x3F));
    else bytes.push(0xF0 | (codigo >> 18), 0x80 | ((codigo >> 12) & 0x3F), 0x80 | ((codigo >> 6) & 0x3F), 0x80 | (codigo & 0x3F));
  }
  return Uint8Array.from(bytes);
}

const u16 = (valor: number): number[] => [valor & 0xFF, (valor >>> 8) & 0xFF];
const u32 = (valor: number): number[] => [valor & 0xFF, (valor >>> 8) & 0xFF, (valor >>> 16) & 0xFF, (valor >>> 24) & 0xFF];

function agregar(destino: number[], valores: number[]): void {
  for (let indice = 0; indice < valores.length; indice += 1) destino.push(valores[indice]);
}

function agregarBytes(destino: number[], bytes: Uint8Array): void {
  for (let indice = 0; indice < bytes.length; indice += 1) destino.push(bytes[indice]);
}

function construirZip(entradas: EntradaZip[]): Uint8Array {
  const salida: number[] = [];
  const centrales: number[] = [];
  let offset = 0;
  for (const entrada of entradas) {
    const nombre = aUtf8(entrada.nombre);
    const contenido = aUtf8(entrada.contenido);
    const suma = crc32(contenido);
    agregar(salida, u32(CABECERA_ZIP));
    agregar(salida, u16(20));
    agregar(salida, u16(0x0800));
    agregar(salida, u16(0));
    agregar(salida, u16(0));
    agregar(salida, u16(0));
    agregar(salida, u32(suma));
    agregar(salida, u32(contenido.length));
    agregar(salida, u32(contenido.length));
    agregar(salida, u16(nombre.length));
    agregar(salida, u16(0));
    agregarBytes(salida, nombre);
    agregarBytes(salida, contenido);
    agregar(centrales, u32(CENTRAL_ZIP));
    agregar(centrales, u16(20));
    agregar(centrales, u16(20));
    agregar(centrales, u16(0x0800));
    agregar(centrales, u16(0));
    agregar(centrales, u16(0));
    agregar(centrales, u16(0));
    agregar(centrales, u32(suma));
    agregar(centrales, u32(contenido.length));
    agregar(centrales, u32(contenido.length));
    agregar(centrales, u16(nombre.length));
    agregar(centrales, u16(0));
    agregar(centrales, u16(0));
    agregar(centrales, u16(0));
    agregar(centrales, u16(0));
    agregar(centrales, u32(0));
    agregar(centrales, u32(offset));
    agregarBytes(centrales, nombre);
    offset += 30 + nombre.length + contenido.length;
  }
  agregarBytes(salida, Uint8Array.from(centrales));
  agregar(salida, u32(FIN_ZIP));
  agregar(salida, u16(0));
  agregar(salida, u16(0));
  agregar(salida, u16(entradas.length));
  agregar(salida, u16(entradas.length));
  agregar(salida, u32(centrales.length));
  agregar(salida, u32(offset));
  agregar(salida, u16(0));
  const bytes = new Uint8Array(new ArrayBuffer(salida.length));
  bytes.set(salida);
  return bytes;}

const escaparXml = (texto: string): string =>
  texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function letraColumna(indice: number): string {
  let letras = '';
  let resto = indice;
  while (resto >= 0) {
    letras = String.fromCharCode(65 + (resto % 26)) + letras;
    resto = Math.floor(resto / 26) - 1;
  }
  return letras;
}

function valorNumerico(valor: string | number): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (/^-?\d+(\.\d+)?$/.test(valor)) return Number(valor);
  return null;
}

function celda(valor: string | number, fila: number, columna: number): string {
  const referencia = `${letraColumna(columna)}${fila}`;
  const numero = valorNumerico(valor);
  if (numero !== null) return `<c r="${referencia}"><v>${numero}</v></c>`;
  return `<c r="${referencia}" t="inlineStr"><is><t xml:space="preserve">${escaparXml(String(valor))}</t></is></c>`;
}

function hojaXml(hoja: HojaXlsx): string {
  const filas: string[] = [];
  const encabezados = hoja.encabezados.map((titulo, columna) => celda(titulo, 1, columna)).join('');
  filas.push(`<row r="1">${encabezados}</row>`);
  hoja.filas.forEach((fila, indice) => {
    const numero = indice + 2;
    const celdas = fila.map((valor, columna) => celda(valor, numero, columna)).join('');
    filas.push(`<row r="${numero}">${celdas}</row>`);
  });
  const hojaDatos = filas.join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${hojaDatos}</sheetData></worksheet>`;
}

export function nombreHojaSeguro(nombre: string): string {
  const limpio = nombre.replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31);
  return limpio.length ? limpio : 'Informe';
}

export function construirXlsx(hoja: HojaXlsx): Uint8Array {
  const hojaNombre = nombreHojaSeguro(hoja.nombre);
  const entradas: EntradaZip[] = [
    {
      nombre: '[Content_Types].xml',
      contenido: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    },
    {
      nombre: '_rels/.rels',
      contenido: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    },
    {
      nombre: 'xl/workbook.xml',
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escaparXml(hojaNombre)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      nombre: 'xl/_rels/workbook.xml.rels',
      contenido: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    },
    {
      nombre: 'xl/worksheets/sheet1.xml',
      contenido: hojaXml(hoja),
    },
  ];
  return construirZip(entradas);
}
