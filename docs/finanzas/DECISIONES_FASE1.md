# Finanzas: decisiones de Fase 1

## Contexto inspeccionado

La rama incluye `ANALISIS.md` (Fase 0), que documenta que el repositorio no acredita el estado de producción y que `supabase/base_de_datos.sql` es una referencia antigua. Las migraciones del repo muestran PostgreSQL/Supabase, RLS, perfiles activos y roles `admin`, `ventas`, `director` y `cliente`. Las operaciones financieras actuales son parciales y viven en módulos distintos; las ventas de Librería tienen RPC y anulaciones, mientras Instalaciones conserva importes agregados por orden. No se mezclan ni se migran esos datos a Finanzas en esta fase.

No se encontró `PLAN.md` en el worktree ni entre los archivos versionados. Las decisiones de este cambio se basan por tanto en el alcance de Fase 1 recibido y en `ANALISIS.md`; no se presume contenido ausente del plan.

## Modelo aplicado

- Se crean exclusivamente tablas `finanzas_*`, vistas derivadas, funciones y políticas nuevas. No se alteran objetos operativos previos y no se referencia Taller.
- GTQ es la única moneda de estos objetos. Los orígenes permitidos son `escuelas`, `libreria`, `instalacion` y `manual`; `(origen_modulo, origen_id)` es único.
- El catálogo semilla es un punto de partida no fiscal. La selección y presentación de cuentas, la política contable y cualquier tratamiento de IVA/ISR requieren validación de contador colegiado antes de producción.
- La configuración comienza con ahorro de 20 % y marco `NIIF para las PYMES`. El ahorro debe calcularse sobre utilidad neta; este esquema registra el porcentaje y apartados, pero no calcula utilidad ni mueve fondos automáticamente.
- La semilla ubica `Reserva para ahorro` (3.02) bajo Capital, no como gasto: separar utilidad neta para ahorro no debe reducir el resultado del periodo como un gasto operativo. La denominación/presentación final de esta reserva queda sujeta a validación del contador colegiado.
- Los asientos borrador solo pasan a contabilizados por RPC cuando pertenecen a un periodo abierto, tienen dos o más partidas y cuadran en centavos. Los asientos y partidas contabilizados no se editan; se genera un asiento inverso con referencia y motivo.
- Libro Mayor y Balance de Saldos son vistas de asientos contabilizados y no admiten escritura.
- Lecturas disponibles solo para perfiles activos `admin`; altas/cambios deben ocurrir desde servidor/RPC con sesión autenticada. Las funciones de publicar/revertir vuelven a verificar el rol. No se habilita escritura directa de tablas a clientes.

## Diferencias y límites respecto al análisis y alcance

- El análisis observa que Librería registra venta/cobro, Escuela registra saldos y abonos, e Instalaciones puede resumir cobros/costos; no se contabiliza nada automáticamente porque no hay reglas confirmadas de reconocimiento, conciliación, moneda y duplicación entre facturación/cobro.
- Instalaciones admite GTQ y USD en algunos detalles, pero Finanzas exige GTQ; no se agrega una conversión sin tipo de cambio y fecha autorizados.
- El alcance pide apertura/cierre de periodos; se modela estado mensual/anual, pero el alta/cierre administrativo completo queda sujeto al flujo de servidor que se construya en Fase 2.
- Aún no existe UI ni API financiera en Fase 1. Las tablas nuevas no se despliegan ni se aplican a una instancia remota como parte de este trabajo.

## Reversión

`supabase/migrations/20261221120000_finanzas_fase1_rollback.sql` elimina solo vistas, triggers, funciones y tablas creados por la migración de Fase 1, en orden inverso de dependencias. La reversión elimina también cualquier registro nuevo guardado en esas tablas; exportar primero lo que deba conservarse. No ejecutarla en este cambio ni contra producción.
