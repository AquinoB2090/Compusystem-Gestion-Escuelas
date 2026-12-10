begin;

-- Trabajos ya terminados sin ningún cobro deben mostrarse en la bandeja pendiente.
update public.instalaciones_salidas
set estado = 'pendiente_cobro'
where estado = 'finalizada' and coalesce(cobrado, 0) = 0;

notify pgrst, 'reload schema';
commit;
