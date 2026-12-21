# Análisis del sistema actual para el módulo Finanzas

**Fase:** 0 — inspección de solo lectura
**Rama inspeccionada:** `feat/finanzas-analisis-codex`
**Alcance:** repositorio local; no se consultó una base desplegada. Los hechos provienen de archivos versionados. Las recomendaciones e inferencias se identifican como tales.

## 1. Stack y arquitectura

### Hechos observados

- **Lenguaje:** TypeScript (5.8.x), JavaScript/Node para scripts y configuración, SQL para esquema y lógica de datos. `tsconfig.json` activa `strict`, resolución `bundler` y alias `@/*` hacia `src/*`.
- **Interfaz y servidor web:** Next.js 15 (App Router) y React 19. Las páginas viven en `src/app/**/page.tsx`, los layouts en `layout.tsx` y los endpoints HTTP en `src/app/api/**/route.ts`.
- **Persistencia y cliente de datos:** Supabase JS (`@supabase/supabase-js`), SSR (`@supabase/ssr`) y PostgreSQL. No aparece un ORM en `package.json`; el código usa directamente `.from(...)` y `.rpc(...)`.
- **Migraciones:** archivos SQL en `supabase/migrations/`, nombrados con fecha y descripción. También existe `supabase/base_de_datos.sql`, un esquema autónomo de referencia. README.md advierte explícitamente que ese SQL de base es anterior al esquema desplegado y que no debe ejecutarse sobre la base existente. En el repositorio no se observan migraciones down emparejadas.
- **Autenticación:** Supabase Auth con sesión/cookies SSR. `src/middleware.ts` llama `auth.getUser()`, verifica perfil activo y exige inicio de sesión para rutas no públicas.
- **Roles observados en el código/migraciones:** `admin`, `ventas`, `director` y `cliente`. El SQL base inicial solo declara `admin`/`director`; migraciones posteriores modifican el conjunto, por lo que la referencia inicial no representa por sí sola la evolución completa.
- **Autorización de datos:** controles en middleware, layouts, endpoints y políticas RLS PostgreSQL. Para algunas operaciones de administración y Storage se construye un cliente servidor con `SUPABASE_SECRET_KEY` o `SUPABASE_SERVICE_ROLE_KEY` (`src/lib/supabase/admin.ts`).

### Referencias

`package.json`, `tsconfig.json`, `README.md`, `src/middleware.ts`, `src/lib/supabase/{client,server,admin,storageAdmin}.ts`, `supabase/base_de_datos.sql` y `supabase/migrations/*.sql`.

## 2. Navbar de control y accesos

### Selector de módulos global

`src/app/ui/ModuleNavbar.tsx` declara el registro `MODULES`:

| Clave | Etiqueta | Ruta |
|---|---|---|
| `escuela` | Escuela | `/` |
| `instalaciones` | Instalaciones | `/instalaciones` |
| `taller` | Taller | `/taller` |
| `libreria` | Librería | `/libreria` |
| `control` | Control | `/control` |

El componente recibe `active` y `available`, filtra los ítems y presenta enlaces. **El navbar solo muestra/oculta enlaces: no es la autorización.**

### Registro de ítems y controles de acceso

- `src/app/control/page.tsx` renderiza el selector con los cinco módulos, pero primero requiere usuario autenticado y perfil activo con `rol === 'admin'`; de otro modo redirige a `/login` o `/`.
- `src/app/instalaciones/layout.tsx` llama `requireInstallationRole()` (`src/app/instalaciones/access.ts`), que permite `admin` y `ventas`. Admin ve Escuela, Instalaciones, Taller, Librería y Control; ventas ve Instalaciones, Taller y Librería.
- `src/app/libreria/layout.tsx` admite `admin` y `ventas`. Admin ve también Escuela y Control; ventas ve Instalaciones, Taller y Librería.
- `src/middleware.ts` valida sesión y perfil activo. Restringe `/instalaciones/**` y `/taller/**` a admin/ventas; al rol ventas lo conduce a Instalaciones y limita rutas internas permitidas. Librería refuerza `admin`/`ventas` en su layout y APIs. La página `/control` refuerza admin.
- El módulo Escuela se sirve desde `/` (`src/app/page.tsx`); perfiles cliente ven el portal de cliente. El selector global no valida roles por sí mismo.

## 3. Esquema de datos observado

La lista siguiente se deriva del SQL local y de las consultas del código; **no certifica el estado de producción**. El README explica que `supabase/base_de_datos.sql` es una referencia antigua. Los nombres/campos mencionados son los que se observan en archivos versionados.

### Escuela y clientes individuales

- `escuelas`: el SQL base define `id`, `nombre`, `activo`, `creado_en`. El código actual consulta `activa` (por ejemplo, `src/app/control/page.tsx`) y también usa otras columnas/valores no reflejados fielmente en la base autónoma. Esto evidencia divergencia entre archivos, no permite afirmar el esquema actual desplegado.
- `perfiles`: el SQL base define `id` (referencia a `auth.users`), `nombre`, `rol`, `escuela_id`, `creado_en`. Migraciones agregan `usuario`, `activo` y `cliente_id`; la migración `20261028_liquidaciones_clientes_acceso.sql` incorpora rol `cliente` al constraint.
- `maestros`: en SQL base, `id`, `nombre`, `escuela_id`, `activo`, `creado_en`; migraciones agregan/ajustan `tipo_formato` y el código usa campos de esquema más reciente.
- `cheques`: el SQL base define `id`, `escuela_id`, `numero`, `banco`, `monto`, `fecha`, `anulado`, `motivo_anulacion`, `creado_por`, `creado_en`.
- `asignaciones`: el SQL base define cheque/maestro/escuela, `mes`, `monto`, `observacion`, `anulado`, `motivo_anulacion`, autor y fecha; migraciones agregan/usan `periodo`, `anulada` y unidad de entrada. `src/app/ui/AdminExtras.tsx` consulta `periodo` y `anulada`.
- `consumos`: el SQL base declara maestro, `fecha`, `responsable`, `descripcion`, `monto`, confirmación de recibido y anulación. El código más reciente usa `catedratico`, `periodo`, `unidad`, `anulado`, `recibido_conforme` y `recibido_por` (`src/app/api/movimientos/route.ts`, `src/app/ui/AdminExtras.tsx`).
- `ajustes_saldo`: registro de delta por maestro/escuela, motivo, autor y fecha. Existe una vista `saldo_maestro` que compone asignado + ajuste − consumo.
- `clientes_individuales`: `id`, `nombre`, `telefono`, `activo`, `creado_en` (`20261028_clientes_individuales.sql`).
- `consumos_clientes`: `cliente_id`, `fecha`, `descripcion`, `cantidad`, `unidad` (`fotocopias` o `quetzales`), autor y fecha de creación.
- `liquidaciones_clientes`: `cliente_id`, `fecha`, `monto`, `descripcion`, autor y fecha de creación. El código las trata como abonos/pagos del cliente y las resta del saldo pendiente; no se observa método de pago ni caja en esta tabla.

### Librería

Las migraciones `20261201`–`20261211` evolucionan el modelo; no debe tomarse la primera definición como final.

- `libreria_articulos`: producto/catálogo e inventario; campos iniciales `codigo`, `nombre`, `descripcion`, `categoria`, `precio_venta`, existencias, activo y autor. Migraciones reemplazan/añaden campos como `stock_actual`, `precio_costo`, `categoria_id`, `codigo_barras`, `stock_minimo`, `unidad_base`, imágenes y marcas de tiempo.
- `libreria_ventas`: encabezado con `id`, `numero`, `total`, notas, autor y fecha; `20261204_libreria_ventas_completas.sql` agrega `subtotal`, `descuento`, `metodo_pago`, `monto_recibido`, `cambio`, `cliente_nombre`, `cliente_nit`, `estado`, y metadatos/motivo de anulación. Los métodos permitidos en esa migración son `efectivo`, `tarjeta` y `transferencia`; estados `activa`/`anulada`.
- `libreria_venta_detalles`: venta, artículo, nombre snapshot, cantidad, precio unitario y subtotal; migraciones añaden costo, descuento, total de línea y datos de presentación/cantidad base.
- `libreria_movimientos_stock`: registro de movimiento de inventario, con artículo, tipo, cantidad, stock anterior/nuevo, motivo, posible referencia a venta/usuario, fecha y presentación según migraciones/código.
- `libreria_facturas_pendientes`: archivo y texto extraído, artículos en JSON, estado, autor, fechas de creación/procesamiento. Es una bandeja de documentos para ingresar inventario; la migración de la tabla no modela un pago a proveedor.
- `libreria_presentaciones`, categorías, configuración y cambios de precio complementan el catálogo/ventas. El precio de costo y la factura de proveedor se usan para registro de inventario/costos, pero no encontré un libro de pagos a proveedor.

### Instalaciones

- `instalaciones_salidas` representa trabajos/salidas u órdenes: la migración `20261127_instalaciones_salidas.sql` inicializa `lugar`, fechas, trabajo realizado, `cobrado`, `invertido`, `ganancia` calculada y autor. Las siguientes migraciones alteran su flujo, estados y campos; `20261213` contempla `activa`, `pendiente_cobro`, `finalizada`, y exige datos de cierre para las órdenes terminadas. `20261218_instalaciones_operacion.sql` agrega, entre otros, `numero`, `nombre_cliente` (migración anterior), descripción/notas/técnico/descuento, referencias de cadena, y estructuras de equipos, items y auditoría.
- `instalaciones_cotizaciones`: número, cliente/NIT, moneda (`GTQ`/`USD`), artículos JSON, total, estado y datos de autor/fechas. Migraciones posteriores agregan subtotal, descuentos e impuestos.
- `instalaciones_orden_items`: orden, descripción, cantidad/unidad, `costo_unitario`, `moneda` (`GTQ`/`USD`), `asumido_por` (`cliente`/`empresa`) y autor/fechas; es detalle de costos asociado a la orden, no un asiento de gasto pagado.
- En las migraciones examinadas no aparece una tabla de abonos/cobros parciales de Instalaciones. Hay un flujo de orden pendiente de cobro; `instalaciones_salidas.cobrado` resume lo cobrado y las consultas de Control suman órdenes finalizadas. No se halló en esos archivos un historial de pagos individuales.

## 4. Dónde se registran hoy ingresos y movimientos de dinero

### Escuela

- Los cheques son fondos asignados a escuela (`cheques.monto`); las asignaciones trasladan saldo presupuestado a maestros (`asignaciones.monto`), mientras `consumos.monto` y `ajustes_saldo.saldo_delta` componen el saldo. Estas tablas representan fondos/saldo y consumo, no una caja central.
- Para clientes individuales, el UI `src/app/ui/AdminClients.tsx` inserta `consumos_clientes` y `liquidaciones_clientes` directamente con el cliente Supabase de sesión. No se encontró una ruta API exclusiva para alta de abonos. `src/app/ui/AdminExtras.tsx` actualiza/elimina esos registros y `/api/clientes` ofrece consulta administrativa. `src/app/ui/ClientPortal.tsx` solo consulta movimientos propios; RLS también permite lectura propia.
- Control suma pagos mensuales de clientes con `liquidaciones_clientes.monto`; calcula deuda con consumos menos liquidaciones en `src/app/control/page.tsx`.

### Librería

- La venta se registra mediante RPC PostgreSQL `libreria_registrar_venta_completa` (`20261204_libreria_ventas_completas.sql`), llamada desde `src/app/api/libreria/route.ts` (acción de venta). La RPC crea `libreria_ventas` y `libreria_venta_detalles`, guarda método/recibido/cambio, aplica salida de stock y valida rol `admin`/`ventas`.
- La API `GET /api/libreria?vista=ventas` lee ventas, filtros por periodo/método/vendedor/estado y detalles; `src/app/libreria/libreria-manager.tsx` presenta historial y ticket. La anulación admin usa RPC `libreria_cancelar_venta`, con motivo y devolución al inventario.
- Una factura de proveedor se sube/procesa desde `src/app/api/libreria/facturas/route.ts`; al confirmar una factura, RPCs ingresan/actualizan artículos y generan movimientos de stock de tipo entrada. Eso registra recepción/costo de inventario, no un desembolso.

### Instalaciones

- Se ingresan trabajos en `instalaciones_salidas`; el cierre guarda `cobrado` e `invertido`, con `ganancia = cobrado - invertido` en el esquema inicial. La consulta de precios (`src/app/api/instalaciones/precios/route.ts`) mantiene precios de compra/venta en `precios`, moneda explícita `GTQ`; no registra cobros de cliente.
- Hay cotizaciones y órdenes con detalle de costo. La bandeja de cobro pendiente hace explícito que un trabajo puede estar terminado y sin registrar cobro; el registro documentado disponible es agregado a la orden/salida.
- El endpoint específico `/api/instalaciones/precios` gestiona catálogo de precios, no caja. En las fuentes inspeccionadas no se encontró endpoint o tabla de abonos de Instalaciones.

## 5. Funciones financieras/contables ya presentes

### Hechos

- Saldos de maestros: cheques, asignaciones, consumos, ajustes y vistas de saldo (`supabase/base_de_datos.sql`, `20261027_formato_unico_y_ajustes_saldo.sql` y migraciones posteriores).
- Cuentas por cobrar simples para clientes individuales: consumos y liquidaciones en tablas separadas; historial/estado de cuenta y reportes PDF en `src/lib/clientStatement.ts`, `src/lib/clientStatementPdf.ts` y APIs de clientes.
- Librería registra ventas, métodos de pago, descuentos, monto recibido/cambio, anulaciones, costos por detalle y movimientos de stock; reportes agregados mediante RPC `libreria_reportes` (`src/app/api/libreria/route.ts`).
- Instalaciones registra montos cobrados/invertidos por orden y costos estimados/detallados. El dashboard Control agrega indicadores mensuales de consumo, liquidaciones, cobros/ganancia de instalaciones y cobros de Taller (`src/app/control/page.tsx`).
- Existe `ajustes_saldo` para ajustar saldos de maestros. Existen campos de pago en la venta y cobro en la orden, pero no constituyen por sí solos un mayor contable ni un registro de caja/cierre.

### Búsqueda negativa acotada

En las migraciones y rutas de Escuela, Librería e Instalaciones revisadas no se encontró una tabla común de `gastos`, `caja`, `caja_movimientos`, `asientos` o pagos a proveedores. No se afirma que no exista fuera de este repositorio o en la instancia desplegada.

## 6. Convenciones y calidad del proyecto

- **Rutas/código:** App Router; endpoints nombrados `route.ts`; componentes y utilidades TypeScript. Hay una mezcla de estilo espaciado y archivos muy compactos, por lo que conviene seguir el estilo del archivo cercano.
- **Idioma y formatos:** UI y mensajes en español; no se observa una biblioteca/framework i18n dedicado. Se usa `Intl` con locale `es-GT`, zona `America/Guatemala`, símbolo `Q` y montos con dos decimales. Hay moneda explícita `GTQ` en precios/órdenes y conversión de fotocopias a quetzales (migración `20261027_conversion_fotocopias_a_quetzales.sql`). Cotizaciones admiten también USD.
- **Migraciones:** SQL versionado por fecha. README advierte que la base SQL autónoma no es el esquema actual desplegado; antes de diseñar una migración deben contrastarse definiciones con la instancia objetivo y planear reversión compatible con datos existentes. La carpeta no muestra archivos down equivalentes.
- **Pruebas:** `npm run test:clientes` y `npm run test:libreria`; ambos compilan subset con `tsconfig.test.json` y ejecutan pruebas Node (`tests/clientStatement.test.ts`, `tests/libreriaRules.test.ts`). Hay pruebas auxiliares de funciones Supabase en `supabase/functions/_shared/*_test.ts`, pero `package.json` no define script para ejecutarlas.
- **Lint/build:** scripts disponibles `npm run lint` (`next lint`) y `npm run build` (`next build`). No se observa configuración dedicada ESLint en el nivel raíz del listado inspeccionado; debe reportarse la salida real del comando, sin inferir éxito por la existencia del script.
- **Moneda:** mantener el importe monetario en GTQ cuando corresponda al sistema local; no convertir silenciosamente cifras históricas. Las tablas de instalaciones cotizan en GTQ/USD, así que Finanzas debe preservar moneda y exigir conversión/tipo de cambio explícito si consolida valores.

## 7. Riesgos y recomendaciones de diseño para fases posteriores

### Riesgos observados

1. **Esquema fuente divergente:** SQL base, migraciones históricas y consultas actuales muestran diferencias de nombres y evolución. Un DDL basado solo en `base_de_datos.sql` puede fallar o clasificar mal datos existentes.
2. **Fuentes con semánticas distintas:** Escuela usa fondos/saldos y abonos de clientes; Librería usa venta y movimientos de inventario; Instalaciones mezcla cobro agregado con costos de orden. Sumar montos distintos como “ingreso” sin una regla única puede duplicar o confundir facturación, cobro, costo y margen.
3. **Grado de detalle desigual:** pagos de clientes y ventas de Librería tienen filas por operación, mientras Instalaciones guarda `cobrado` agregado por orden; no asumir que ese campo admite cobros parciales/históricos.
4. **Borrado/anulación:** clientes permite borrar movimientos desde `AdminExtras.tsx`; las ventas tienen anulación con motivo; ajustes y saldos son sensibles a auditoría. Un nuevo libro debe definir reversión/corrección sin reescribir el origen.
5. **Moneda:** cotizaciones/items pueden ser USD o GTQ. Un total consolidado requiere tratamiento de moneda documentado, fecha/tipo de cambio y redondeo.
6. **Permisos/RLS:** las operaciones actuales distribuyen la autorización entre middleware, UI/API y RLS/RPC. La interfaz/navbar no debe considerarse control de seguridad; cualquier endpoint y política de datos necesita autorización propia.
7. **Conciliación:** la venta Librería captura método, recibido y cambio, pero no se observa corte de caja ni conciliación contra depósitos, terminal o banco; una forma de pago no demuestra por sí misma el ingreso conciliado.

### Recomendaciones (inferencias de diseño, no estado actual)

- Antes de migrar, verificar esquema real en la base destino (catálogo PostgreSQL y políticas) y elaborar mapa de origen/campo/fecha/moneda/estado; conservar registros históricos y dar reversión compatible.
- Definir primero un modelo financiero mínimo con movimientos inmutables o corregibles mediante reversos: fecha efectiva, fecha de registro, módulo/origen e ID fuente, tipo (ingreso/egreso/ajuste), monto decimal en moneda declarada, método/cuenta, estado, actor y motivo/auditoría. Establecer unicidad por origen para evitar doble contabilización.
- Distinguir explícitamente venta/facturación, cobro, costo, gasto, margen, transferencia y saldo. Integrar desde fuentes mediante referencias, no duplicar importes manualmente. Diseñar una estrategia de captura de abonos para Instalaciones si ese requisito se confirma.
- Declarar moneda en cada movimiento; manejar GTQ como moneda funcional si así se confirma como regla del negocio y exigir tasa/fecha cuando entre USD. Definir cómo tratar ventas anuladas, órdenes pendientes y saldos anteriores.
- Mantener autorización en servidor y RLS/RPC con permisos mínimos, respetar roles existentes (`admin`/`ventas`/`director`/`cliente`) y verificar acceso por módulo. No basar acceso en el navbar.
- Agregar migraciones pequeñas, revisables y con reversión probada que no alteren datos existentes; escribir pruebas de cálculo/duplicados/anulación/moneda y ejecutar test, lint y build en cada fase.

## Fuentes principales revisadas

`package.json`, `README.md`, `src/middleware.ts`, `src/app/ui/ModuleNavbar.tsx`, `src/app/control/page.tsx`, layouts y APIs de Escuela/Librería/Instalaciones, `src/app/ui/AdminClients.tsx`, `AdminExtras.tsx`, `ClientPortal.tsx`, `src/lib/clientStatement.ts`, `supabase/base_de_datos.sql` y las migraciones relacionadas con escuela/clientes (20261027–20261028), Instalaciones (20261127–20261218) y Librería (20261201–20261211).
