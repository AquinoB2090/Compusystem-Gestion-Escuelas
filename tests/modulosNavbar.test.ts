import assert from "node:assert/strict";
import test from "node:test";
import { MODULOS, MODULOS_ADMIN, modulosPorRol, navbarMuestraFinanzas } from "../src/lib/modulos";

test("el módulo Finanzas existe en la línea principal de navegación", () => {
  assert.ok(MODULOS.finanzas);
  assert.equal(MODULOS.finanzas.href, "/finanzas");
  assert.equal(MODULOS.finanzas.label, "Finanzas");
});

test("admin ve Finanzas en la navbar de todos los módulos", () => {
  const disponibles = modulosPorRol("admin");
  assert.deepEqual(disponibles, MODULOS_ADMIN);
  assert.ok(disponibles.includes("finanzas"));
  for (const activo of ["escuela", "instalaciones", "taller", "libreria", "control", "finanzas"] as const) {
    assert.ok(navbarMuestraFinanzas(activo, disponibles), `Finanzas debe verse con módulo activo ${activo}`);
  }
});

test("ventas y director no ven Finanzas ni Control", () => {
  const ventas = modulosPorRol("ventas");
  assert.deepEqual(ventas, ["instalaciones", "taller", "libreria"]);
  assert.ok(!ventas.includes("finanzas"));
  assert.ok(!ventas.includes("control"));
  const director = modulosPorRol("director");
  assert.deepEqual(director, ["escuela"]);
  assert.ok(!director.includes("finanzas"));
});

test("roles desconocidos no reciben módulos", () => {
  assert.deepEqual(modulosPorRol("cliente"), []);
  assert.deepEqual(modulosPorRol(""), []);
});
