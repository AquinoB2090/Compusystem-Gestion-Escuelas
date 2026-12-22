# Finanzas: decisiones de Fase 2

## Alcance confirmado

El dueño confirmó el mapeo A-F propuesto para esta rama. Fase 2 recolecta ingresos confirmados de **Escuela, Librería e Instalaciones**, crea asientos trazables e idempotentes, y soporta ejecución por evento y sincronización manual por rango. No se toca Taller, no se inicia Fase 3, no se fusiona ni se hace push, y no se aplicó SQL ni se escribieron datos de producción.

Fase 1 queda como base fija: moneda `GTQ`, orígenes `escuelas`, `libreria`, `instalacion` y `manual`, unicidad de `(origen_modulo, origen_id)`, asientos contabilizados inmutables y reversión exclusiva mediante `finanzas_revertir_asiento`.

## Fuentes y campos utilizados

| Módulo | Fuente | Campos usados | Regla de reconocimiento | Origen base |
| --- | --- | --- | --- | --- |
| Escuela | `liquidaciones_clientes` | `id`, `fecha`, `monto`, `descripcion`, `cliente_id` | Toda liquidación vigente; la fecha contable es `fecha` | `escuelas:liquidacion:<id>` |
| Librería | `libreria_ventas` | `id`, `numero`, `total`, `estado`, `creado_en` | Solo `estado = 'activa'`; la fecha contable es `creado_en` en zona `America/Guatemala` | `libreria:venta:<id>` |
| Instalaciones | `instalaciones_salidas` | `id`, `numero`, `fecha_fin`, `estado`, `cobrado` | Solo `estado = 'finalizada'` y `cobrado > 0`; la fecha contable es `fecha_fin` | `instalacion:salida:<id>` |

No se usan `consumos`, `cheques`, `asignaciones`, `saldo_maestro` ni `consumos_clientes` como cobro. En Instalaciones no se contabilizan `invertido` ni `ganancia`: son costo/resultado interno, no ingreso bruto. En Librería, `subtotal`, `descuento` y `metodo_pago` no cambian el importe cobrado porque la fuente no expone desglose fiscal ni distingue caja de banco para Finanzas. Los importes de instalaciones se tratan como GTQ.

## Regla contable aplicada

Para cada ingreso confirmado:

- Debe: `1.01` Caja y bancos.
- Haber: `4.01` Ingresos operativos.
- Moneda: `GTQ`.
- Partidas balanceadas por el importe exacto de la fuente, redondeado a centavos.

El catálogo de Fase 1 es orientativo y sigue pendiente de validación por contador colegiado.

### IVA

No se separa IVA. Ninguna de las tres fuentes de cobro expone base imponible, porcentaje, exenciones o un campo de impuesto confiable; las cotizaciones de Instalaciones pueden tener impuesto, pero el cobro se guarda agregado en la salida y no puede vincularse de forma segura a la transacción contabilizada. Cada ingreso queda marcado con `tratamientoIva: 'no-separable'`. La determinación de base, exención y régimen fiscal queda **pendiente de validación contable/fiscal**; no se inventó tasa ni supuesto.

## Idempotencia, cambios y cancelaciones

- El identificador lógico es `(origen_modulo, origen_id)`. El identificador versionado es `<origen_base>:v<n>:<firma>`, donde la firma resume base, fecha, importe y descripción.
- La firma usa FNV-1a de 64 bits (16 hex) para reducir riesgo de colisión; se mantiene compatibilidad de lectura con versiones previas de 8 hex. Riesgo residual: colisión teórica extremadamente improbable. No se usa comparación exacta por contenido porque el asiento original es inmutable y la RPC solo expone `origen_id`.
- Si el origen no cambia, una segunda ejecución detecta el asiento contabilizado vigente y lo omite: no crea duplicados.
- Si cambia fecha, importe o descripción, se revierte el asiento vigente con `finanzas_revertir_asiento` y se registra una nueva versión. La reversión queda como asiento `manual` con `origen_id = 'reversa:<asiento_id>'`.
- Si la fuente desaparece o deja de aplicar (por ejemplo, venta `anulada`, salida que deja de estar `finalizada` con cobro, o liquidación eliminada), se revierte el asiento vigente y no se crea uno nuevo.
- Nunca se edita ni se elimina un asiento contabilizado ni sus partidas. Las reversiones se detectan tanto por `reversa_de_id` como por el origen manual `reversa:<id>`.
- Si un asiento quedó en borrador por una publicación incompleta, la siguiente sincronización lo publica en lugar de crear un duplicado.
- Si dos ejecuciones chocan por unicidad (`23505`), el adaptador trata el conflicto como idempotente: reutiliza el asiento existente y lo publica solo si quedó en borrador.

## Reversiones y periodos (M1)

- `finanzas_revertir_asiento` exige periodo abierto en la fecha de reversión. La reversión no modifica el asiento original: crea una contrapartida en borrador y la publica dentro de la misma transacción de la RPC.
- Criterio conservador adoptado: **no se retrofecha** a un periodo cerrado ni se altera el asiento original.
- **Sincronización manual por rango** (`POST /api/finanzas/ingresos`) y **evento automático** usan como fecha de reversión la **fecha actual de Guatemala** (periodo vigente). Si no existe periodo abierto para hoy, la RPC rechaza la operación y no se modifica nada.
- En sincronización manual, el endpoint responde error operativo claro indicando que debe abrirse el periodo contable vigente antes de sincronizar/revertir y volver a ejecutar. En evento automático, la operación operativa original **no se bloquea** y la UI/API devuelve aviso de regularización pendiente con la misma indicación.
- Requisito previo: abrir el periodo contable vigente antes de sincronizar/revertir. La regularización queda disponible por sincronización manual admin cuando el periodo vigente esté abierto.

## Disparadores implementados

Se llama al servicio desde los puntos de escritura existentes, sin agregar triggers SQL ni interfaz de Fase 3:

- `src/app/ui/AdminClients.tsx`: alta, edición y eliminación de `liquidaciones_clientes`.
- `src/app/ui/AdminExtras.tsx`: edición y eliminación de liquidaciones de cliente.
- `src/app/api/libreria/route.ts`: registro de venta y anulación de venta.
- `src/app/instalaciones/salidas/salidas-manager.tsx`: finalización y cobro de salidas.

Los eventos son best-effort: si la operación financiera falla, la operación originaria continúa y se muestra un **aviso de Finanzas pendiente de regularización** (no un error fatal de la operación original). El mensaje indica que la operación original se guardó y que un administrador puede regularizar con la sincronización manual por rango.

Limitación operativa conocida (M2): las RPC de Fase 1 requieren administración activa. Un usuario con rol `ventas` puede completar la operación operativa (por ejemplo registrar venta), pero el asiento automático no se contabilizará y verá el aviso de regularización. La sincronización manual admin por rango (`POST /api/finanzas/ingresos`) permite regularizar esos casos.

La sincronización manual por rango queda en `POST /api/finanzas/ingresos` con cuerpo `{ "desde": "AAAA-MM-DD", "hasta": "AAAA-MM-DD" }`. Valida el rango, exige sesión de administración activa y usa únicamente las RPC de Fase 1. El rango se aplica por fecha de la fuente y también reconsidera asientos ya contabilizados dentro del rango para detectar bajas o anulaciones.

## Pruebas y verificación

Las pruebas usan adaptadores simulados, sin Supabase, SQL ni datos de producción. Cubren los tres módulos, doble ejecución sin duplicados, anulación de Librería con reversión trazable, cambio de importe con nueva versión, cambio solo de fecha/descripción, eliminación de liquidación, anulación de Librería por evento, salida de Instalaciones solo cuando está finalizada con cobro, exclusión de Taller, validación de rango, ventana semiabierta Guatemala para ventas/salidas (incluye último día local) y tratamiento idempotente de conflicto `23505`.

Comandos ejecutados en la rama:

- `npm run test:finanzas`
- `npm run lint`
- `npm run build`

## Pendiente

- Validación por contador colegiado del plan de cuentas (`1.01` / `4.01`) y del tratamiento de IVA/ISR antes de cualquier uso fiscal real.
- Definir el procedimiento oficial para periodos abiertos/cerrados y la regularización cuando un evento cae en periodo cerrado o lo ejecuta un rol sin permiso de contabilización.
- B4 (nota operacional): la migración de Fase 1 no es re-ejecutable tal cual; antes de reejecutarla debe aplicarse el rollback correspondiente en un entorno controlado.
- No se migraron ni contabilizaron datos históricos: cualquier regularización debe ejecutarse de forma explícita con el endpoint de sincronización manual por un administrador.
