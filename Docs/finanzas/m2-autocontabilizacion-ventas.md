# M2: autocontabilizaci?n de eventos de ventas/instalaciones (rol ventas)

## Problema
Las RPC de Finanzas de Fase 1 (`finanzas_registrar_asiento`, `finanzas_publicar_asiento`, `finanzas_revertir_asiento`) exig?an un perfil activo con rol `admin`. Los eventos operativos disparados por usuarios con rol `ventas` (venta/confirmaci?n/anulaci?n en Librer?a, cobros/consumos/liquidaciones de Escuelas, finalizar/cobrar/cambiar/eliminar salida de Instalaciones) llamaban estas RPC desde cliente y fallaban silenciosamente, dejando el ingreso/costo confirmado sin asiento contable (solo aviso en UI).

## Correcci?n aplicada (c?digo, en esta rama)
- Nuevo endpoint servidor `POST /api/finanzas/evento` (`src/app/api/finanzas/evento/route.ts`) + helper `src/lib/finanzasEventoServidor.ts`:
  - Autentica la sesi?n y autoriza solo roles `admin` o `ventas` activos.
  - Acepta ?nicamente `{ modulo, id }` (m?dulo permitido + id entero positivo). **Nunca acepta importes/montos/fechas contables del cliente**.
  - Verifica existencia/acceso del registro origen con la sesi?n del usuario (RLS) en `liquidaciones_clientes` / `libreria_ventas` / `instalaciones_salidas`. Un usuario `ventas` no puede disparar IDs inexistentes/no visibles; `admin` s? puede (caso regularizaci?n/reversi?n hu?rfana).
  - Calcula y registra/revierte el asiento leyendo la BD por evento (`sincronizarIngresoPorEvento` / `sincronizarCostoInstalacionPorEvento`) usando la sesi?n autenticada (no service role) para preservar `auth.uid()`/auditor?a y RLS.
  - Devuelve aviso estructurado; **no lanza error bloqueante para la operaci?n fuente**.
- `src/lib/finanzasEventos.ts`: ahora notifica v?a `fetch('/api/finanzas/evento')` (sin credenciales de servicio en cliente, sin montos). Captura errores y devuelve aviso de regularizaci?n; no bloquea la operaci?n original.
- `src/app/api/libreria/route.ts`: las confirmaciones/anulaciones de venta de Librer?a (flujo servidor) usan `ejecutarEventoFinanzasServidor` y mantienen la respuesta con `finanzas` aviso sin bloquear la venta.
- Los disparadores de UI existentes (`AdminClients.tsx`, `AdminExtras.tsx`, `instalaciones/salidas/salidas-manager.tsx`) siguen usando `notificarIngresoFinanzas` (misma firma) y ya no dependen de privilegio RPC admin en cliente.

## Migraci?n requerida (debe aplicar el due?o; NO aplicada)
Aplicar:
- `supabase/migrations/20261222120000_finanzas_rpc_roles_ventas.sql`

Qu? hace:
- Reemplaza `finanzas_registrar_asiento`, `finanzas_publicar_asiento`, `finanzas_revertir_asiento` para permitir ejecuci?n a `admin` o `ventas` **solo cuando `origen_modulo` es `escuelas|libreria|instalacion`**. Los asientos manuales siguen siendo admin-only.
- Permite tambi?n `service_role` solo para esos or?genes operativos (defensa en profundidad).
- Agrega pol?ticas RLS de **lectura** (`select`) para `ventas` (y admin) sobre `finanzas_cuentas`, `finanzas_asientos`, `finanzas_partidas`, necesarias para que la sincronizaci?n autom?tica lea cat?logo/asientos existentes. No otorga insert/update/delete directo.

Rollback (NO aplicar salvo incidente; revierte al estado Fase 1 admin-only):
- `supabase/migrations/20261222120000_finanzas_rpc_roles_ventas.rollback.sql`

Orden sugerido de aplicaci?n:
1. Revisar diff SQL.
2. Aplicar `20261222120000_finanzas_rpc_roles_ventas.sql` en Supabase (SQL editor/migraciones del proyecto) en ventana controlada.
3. Validar con un usuario `ventas`: confirmar venta Librer?a / cobrar liquidaci?n / finalizar instalaci?n con invertido y verificar en Finanzas que se gener? el asiento (y que anulaci?n/eliminaci?n lo revierte).

## Limitaciones / notas concretas
- **Sin migraci?n aplicada, el rol `ventas` seguir? sin poder contabilizar** (la RPC actual rechaza). El c?digo nuevo mostrar? aviso de regularizaci?n pero la operaci?n fuente no se bloquea.
- La sincronizaci?n server-side usa la **sesi?n autenticada** (requiere cookies/sesi?n v?lida). No usa `SUPABASE_SERVICE_ROLE_KEY` para preservar auditor?a (`creado_por`/`contabilizado_por` = usuario real).
- Sigue existiendo la regla contable de periodo abierto: si el periodo est? cerrado, el asiento queda pendiente y se informa aviso para regularizaci?n manual por admin (sin retrofecha ni alteraci?n del asiento original).
- No se modific? Taller ni se ejecutaron escrituras en Supabase/Vercel. No se aplicaron migraciones.
- Validaci?n contable/fiscal del mapeo de cuentas/IVA sigue pendiente de contador (fuera de alcance).
