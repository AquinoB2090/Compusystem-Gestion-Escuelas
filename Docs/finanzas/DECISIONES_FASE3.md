# Finanzas: decisiones de Fase 3

## Alcance cumplido

Fase 3 construye el flujo navegable de Finanzas para perfiles `admin` activos sobre la base de Fases 0–2. No se fusiona, no se hace push, no se aplica SQL y no se escriben datos de producción. El módulo Taller no se modifica: no se tocaron sus rutas, archivos ni datos.

## Rutas y permisos

| Ruta | Método | Acceso |
| --- | --- | --- |
| `/finanzas` | GET | `admin` activo (middleware + layout) |
| `/finanzas/otros-ingresos` | GET | `admin` activo |
| `/finanzas/contabilidad` | GET | `admin` activo |
| `/finanzas/costos` | GET | `admin` activo |
| `/finanzas/gastos-fijos` | GET | `admin` activo |
| `/finanzas/gastos-esperados` | GET | `admin` activo |
| `/api/finanzas/cuentas` | GET | `admin` activo |
| `/api/finanzas/contabilidad` | GET | `admin` activo |
| `/api/finanzas/periodos` | POST | `admin` activo (RPC de Fase 1) |
| `/api/finanzas/otros-ingresos` | GET, POST | `admin` activo |
| `/api/finanzas/costos` | GET, POST | `admin` activo |
| `/api/finanzas/gastos-fijos` | GET, POST, PATCH | `admin` activo |
| `/api/finanzas/gastos-esperados` | GET, POST, PATCH | `admin` activo |
| `/api/finanzas/configuracion` | GET, PATCH | `admin` activo |
| `/api/finanzas/ahorros` | GET, POST | `admin` activo |
| `/api/finanzas/ingresos` | POST | `admin` activo (Fase 2, sin cambios) |

La barra de módulos conserva los iconos originales de Escuela, Instalaciones, Taller, Librería y Control y agrega “Finanzas” con un icono propio; por alcance acordado, el ítem aparece solo en el navbar de Control y dentro del propio módulo Finanzas (las listas `available` de Instalaciones y Librería no lo incluyen). No se editó el layout de Taller por la regla de no tocar ese módulo, así que desde Taller el selector no muestra Finanzas; el acceso directo a `/finanzas` sigue funcionando para administración. La navbar no es autorización: el middleware rechaza `/finanzas/**` y `/api/finanzas/**` para roles distintos de `admin` (403 para API, redirección para páginas), el layout de Finanzas revalida la sesión y cada endpoint valida perfil activo por su cuenta.

## Decisiones de implementación

- **Sin migración nueva.** Toda la escritura usa objetos de Fase 1: los asientos se crean y publican solo con `finanzas_registrar_asiento` / `finanzas_publicar_asiento`, la reversión sigue siendo `finanzas_revertir_asiento` y los periodos usan `finanzas_abrir_periodo` / `finanzas_cerrar_periodo`. Las filas de registro (`finanzas_ingresos_manuales`, `finanzas_costos`, `finanzas_gastos_fijos`, `finanzas_gastos_esperados`, `finanzas_configuracion`, `finanzas_ahorros_apartados`) no tienen RPC de escritura en Fase 1, así que los endpoints autorizados las insertan o actualizan con el cliente de servidor con clave secreta, igual que ya hace `/api/usuarios` con `perfiles`. Nunca se escriben `finanzas_asientos` ni `finanzas_partidas` de forma directa.
- **Reglas de asiento.** Otro ingreso: Debe `1.01` Caja / Haber cuenta de ingreso elegida. Costo: Debe cuenta de costo / Haber `1.01`. Gasto esperado pagado: Debe cuenta de gasto / Haber `1.01`, con fecha de pago en zona `America/Guatemala`. Gastos fijos y apartados de ahorro no generan asiento: son compromiso y registro documental. Si el asiento falla (por ejemplo, falta periodo abierto), el alta se revierte para no dejar registros huérfanos y el endpoint explica el motivo.
- **Inmutabilidad conservada.** Los asientos contabilizados siguen siendo inmutables y solo se corrigen con reversión. El endpoint de gastos esperados bloquea cambios de estado cuando ya existe asiento y remite a la reversión contable.
- **Origen de cada asiento manual:** `otro-ingreso:<id>`, `costo-asiento:<id>` y `gasto-esperado:<id>`, con `origen_modulo = 'manual'`, para que el libro diario mantenga trazabilidad sin chocar con los orígenes idempotentes de Fase 2.
- **Resumen.** Los ingresos por módulo, costos, gastos y utilidad neta se calculan solo desde asientos contabilizados (vista `finanzas_libro_mayor`) dentro del rango elegido, con rango por defecto del mes actual en Guatemala. Tras una sincronización de ingresos exitosa la interfaz refresca el resumen para mostrar los asientos recién contabilizados. El apartado de ahorro muestra el porcentaje configurable (valor inicial 20 %, tabla `finanzas_configuracion`), el monto sugerido sobre la utilidad neta positiva y el acumulado de apartados registrados.
- **Ahorro sin asiento.** La reserva `3.02` sigue perteneciendo a capital y no se gasta. Registrar un apartado no mueve fondos ni crea contrapartida de capital porque falta la cuenta de resultado del ejercicio acordada por el contador; la UI lo declara pendiente.
- **IVA.** No se separa y no se calcula tasa. Cada informe muestra el aviso de validación contable/fiscal pendiente, heredando `tratamientoIva: 'no-separable'` de Fase 2.
- **Contabilidad.** Plan de cuentas, libro diario, libro mayor, balance de saldos, estado de resultados, balance general y periodos. Mayor y saldos provienen de las vistas de Fase 1 (solo lectura); resultados y balance se calculan en `src/lib/finanzasReportes.ts` con pruebas propias. La exportación genera PDF con jsPDF/autoTable ya usados por el proyecto y un libro `.xlsx` real construido en `src/lib/finanzasExcel.ts` (OOXML mínimo dentro de un ZIP almacenado con CRC32 propio, sin dependencias nuevas); el CSV provisional se retiró, el generador tiene pruebas de estructura y celdas, y ambas exportaciones usan exactamente el rango aplicado: si el usuario cambió fechas sin actualizar la vista, se recarga antes de exportar y el PDF imprime ese mismo rango.
- **Vencimientos de gastos fijos.** `mensual`: día `dia_pago` del mes en curso o del siguiente, ajustado al último día del mes. `quincenal`: días `dia_pago` y `dia_pago + 15` del mes, con el siguiente que aplique. `semanal`: `dia_pago` mapea 1=lunes a 7=domingo y se calcula la próxima fecha. `anual`: mes de `creado_en` con el día indicado, este año o el siguiente.
- **Gastos esperados.** El presupuesto es el monto registrado; el real se deduce de las partidas de la cuenta de gasto del asiento pagado, así no se agregan columnas ni migraciones. El pago acepta un monto real distinto y la tabla muestra presupuesto, real y diferencia con totales. Marcar pagado es idempotente: antes de contabilizar se busca un asiento contabilizado vigente con origen `gasto-esperado:<id>` y, si existe (por ejemplo tras un fallo parcial previo), se vincula en lugar de crear uno nuevo; después de contabilizar se actualiza el registro a `pagado` con su `asiento_id`, y si ese enlace falla se revierte el asiento recién creado o se instruye la reversión manual para impedir un segundo asiento.
- **Formatos.** Montos en GTQ con `Intl` `es-GT`, dos decimales y prefijo `Q`; fechas ISO y etiquetas en español, igual que el resto del sistema. Los formularios de gastos fijos y gastos esperados conservan lo escrito cuando el guardado falla, para corregir y reintentar sin reingresar datos.

## Verificación ejecutada

- `npm run test:finanzas`: 35 pruebas, 35 aprobadas, 0 fallidas (incluye `tests/finanzasReportes.test.ts` y `tests/finanzasExcel.test.ts`).
- `npm run test:clientes`: 10 aprobadas, 0 fallidas.
- `npm run test:libreria`: 13 aprobadas, 0 fallidas.
- `npm run lint`: exitoso; solo advertencias preexistentes de archivos ajenos a Finanzas.
- `npm run build`: exitoso; compila, valida tipos y genera las rutas nuevas de `/finanzas` y `/api/finanzas/*`.

## Pendiente

- Validación de contador colegiado para el plan de cuentas, la presentación de la reserva de ahorro y el tratamiento de IVA/ISR antes de uso fiscal.
- Definir la contrapartida de capital de los apartados de ahorro antes de contabilizarlos.
- Agregar “Finanzas” al selector visible desde Taller cuando ese módulo pueda modificarse.
- Confirmar el flujo oficial de apertura y cierre de periodos con el dueño; hoy la UI permite abrir el mes en curso y cerrar periodos abiertos con confirmación.
