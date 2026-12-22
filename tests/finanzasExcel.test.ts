import assert from "node:assert/strict";
import test from "node:test";
import { construirXlsx, crc32, letraColumna, nombreHojaSeguro } from "../src/lib/finanzasExcel";

const ascii = (texto: string) => Uint8Array.from(texto.split("").map((caracter) => caracter.charCodeAt(0)));

test("crc32 coincide con el vector conocido", () => {
  assert.equal(crc32(ascii("123456789")), 0xCBF43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test("las referencias de columna siguen el alfabeto de hoja de cálculo", () => {
  assert.equal(letraColumna(0), "A");
  assert.equal(letraColumna(25), "Z");
  assert.equal(letraColumna(26), "AA");
  assert.equal(letraColumna(701), "ZZ");
});

test("el nombre de hoja se limpia y se acota a 31 caracteres", () => {
  assert.equal(nombreHojaSeguro("Balance general"), "Balance general");
  const depurado = nombreHojaSeguro("Estado*de?resultados/con:amplos[nombres]");
  assert.ok(depurado.length <= 31);
  assert.ok(depurado.startsWith("Estado de resultados"));
  assert.ok(!/[\[\]:*?/\\]/.test(depurado));
  assert.equal(nombreHojaSeguro(""), "Informe");
});

test("el libro xlsx es un zip válido con la hoja y sus celdas", () => {
  const libro = construirXlsx({
    nombre: "Informe",
    encabezados: ["Concepto", "Monto"],
    filas: [["Ingresos operativos", 1500], ["Utilidad <neta>", "1,234.50"]],
  });
  const contenido = Buffer.from(libro).toString("latin1");
  assert.equal(libro[0], 0x50);
  assert.equal(libro[1], 0x4B);
  assert.equal(libro[2], 0x03);
  assert.equal(libro[3], 0x04);
  assert.ok(contenido.includes("xl/worksheets/sheet1.xml"));
  assert.ok(contenido.includes("xl/workbook.xml"));
  assert.ok(contenido.includes('<sheet name="Informe" sheetId="1"'));
  assert.ok(contenido.includes("Ingresos operativos"));
  assert.ok(contenido.includes("<v>1500</v>"));
  assert.ok(contenido.includes("Utilidad &lt;neta&gt;"));
  assert.ok(contenido.includes(String.fromCharCode(0x50, 0x4B, 0x05, 0x06)));
});
