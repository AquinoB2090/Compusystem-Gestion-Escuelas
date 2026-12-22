# M2: autocontabilizacion segura de eventos (rol ventas)

## Problema

Las operaciones hechas por usuarios con rol `ventas` deben generar los asientos de Finanzas sin bloquear la operacion original. Las RPC generales de Finanzas siguen siendo solo para administradores autenticados. No se permite que un cliente invoque las RPC de registro con importes elegidos por el usuario.

## Correccion aplicada

- `POST /api/finanzas/evento` recibe unicamente `{ modulo, id }`, autentica al usuario, valida que tenga perfil activo `admin` o `ventas` y comprueba acceso al origen con la sesion del usuario y sus politicas RLS.
- El servidor lee importes, fechas y estado desde Supabase. Cuando existe la clave secreta del servidor, usa un cliente `service_role` privado solo para la lectura/registro financiero; nunca se envia al navegador.
- Las RPC `finanzas_*_evento` solo aceptan `service_role`, verifican que el actor indicado tenga perfil activo y sea `admin` o `ventas`, y fijan `auth.uid()` al actor ya validado para conservar `creado_por` y `contabilizado_por`.
- Las RPC generales `finanzas_registrar_asiento`, `finanzas_publicar_asiento` y `finanzas_revertir_asiento` permanecen admin-only para clientes autenticados. Un usuario `ventas` no tiene lectura directa de cuentas, asientos o partidas.
- La ruta de Libreria tambien usa la operacion de servidor para contabilizar ventas/anulaciones. Los avisos de Finanzas no bloquean la venta.
- Los eventos de Escuelas e Instalaciones usan el endpoint del servidor. Las reversiones se registran por RPC sin editar el asiento original.

## Migracion requerida (no aplicada)

Aplicar manualmente en Supabase:

- `supabase/migrations/20261222120000_finanzas_rpc_roles_ventas.sql`

La migracion actualiza permisos de las RPC generales, agrega tres RPC de evento restringidas a `service_role` y elimina cualquier politica de lectura adicional para ventas. No cambia tablas ni datos operativos.

Rollback manual, solo si se necesita restaurar el estado admin-only de Fase 1:

- `supabase/migrations/20261222120000_finanzas_rpc_roles_ventas.rollback.sql`

## Validacion operativa

Despues de aplicar la migracion y desplegar el codigo, probar con un usuario `ventas`: confirmar una venta de Libreria y finalizar una salida de Instalaciones con cobro e invertido. Verificar los asientos de ingreso/costo, y que anular o modificar el origen cree reversiones. Si no hay periodo contable abierto, el evento muestra un aviso y la regularizacion queda pendiente para un administrador.

## Limites

- Sin la migracion, el rol `ventas` no puede ejecutar las nuevas RPC protegidas. El codigo muestra un aviso y conserva la operacion original; un administrador puede regularizarla luego.
- Si falta `SUPABASE_SECRET_KEY` o `SUPABASE_SERVICE_ROLE_KEY`, el evento intenta usar la sesion autenticada; para `ventas` la RPC lo rechazara y se mostrara el aviso de regularizacion.
- Los periodos contables deben estar abiertos para publicar/revertir. No hay retrofechado automatico.
- No se aplicaron migraciones ni se escribieron datos en Supabase/Vercel. No se modifico Taller.
- El plan de cuentas y el tratamiento fiscal siguen pendientes de validacion por contador.
