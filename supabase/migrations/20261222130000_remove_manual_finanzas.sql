-- Purga irreversible de asientos con origen_modulo = 'manual' y sus reversas.
-- También elimina los registros fuente vinculados que impedirían borrar el asiento.
-- Ejecutar solo en una ventana de mantenimiento: la purga elimina el historial contable.

begin;

lock table public.finanzas_asientos,
           public.finanzas_partidas,
           public.finanzas_ingresos_manuales,
           public.finanzas_costos,
           public.finanzas_gastos_esperados,
           public.finanzas_ahorros_apartados
  in access exclusive mode;

create temporary table finanzas_asientos_a_purgar
on commit drop
as
with recursive objetivos(asiento_id) as (
  select a.id
  from public.finanzas_asientos a
  where a.origen_modulo = 'manual'

  union

  select i.asiento_id
  from public.finanzas_ingresos_manuales i
  where i.asiento_id is not null

  union

  select c.asiento_id
  from public.finanzas_costos c
  where c.origen_modulo = 'manual'
    and c.asiento_id is not null

  union

  select g.asiento_id
  from public.finanzas_gastos_esperados g
  where g.asiento_id is not null

  union

  select h.asiento_id
  from public.finanzas_ahorros_apartados h
  where h.asiento_id is not null

  union

  select reversa.id
  from public.finanzas_asientos reversa
  join objetivos original on original.asiento_id = reversa.reversa_de_id
)
select distinct asiento_id
from objetivos
where asiento_id is not null;

-- Ingresos manuales, costos manuales y gastos esperados pagados enlazados a los asientos.
delete from public.finanzas_ingresos_manuales
where asiento_id in (select asiento_id from finanzas_asientos_a_purgar);

delete from public.finanzas_costos
where origen_modulo = 'manual'
   or asiento_id in (select asiento_id from finanzas_asientos_a_purgar);

delete from public.finanzas_gastos_esperados
where asiento_id in (select asiento_id from finanzas_asientos_a_purgar);

delete from public.finanzas_ahorros_apartados
where asiento_id in (select asiento_id from finanzas_asientos_a_purgar);

-- La contabilidad protege asientos publicados contra borrado ordinario.
-- Se retiran temporalmente esos triggers solo dentro de esta transacción de purga.
drop trigger if exists finanzas_partidas_inmutables on public.finanzas_partidas;
drop trigger if exists finanzas_asientos_inmutables on public.finanzas_asientos;

delete from public.finanzas_partidas
where asiento_id in (select asiento_id from finanzas_asientos_a_purgar);

delete from public.finanzas_asientos
where id in (select asiento_id from finanzas_asientos_a_purgar);

create trigger finanzas_asientos_inmutables
before update or delete on public.finanzas_asientos
for each row execute function public.finanzas_proteger_asiento_contabilizado();

create trigger finanzas_partidas_inmutables
before insert or update or delete on public.finanzas_partidas
for each row execute function public.finanzas_proteger_asiento_contabilizado();

commit;
