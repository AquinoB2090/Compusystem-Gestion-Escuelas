-- Migration: 20261227120000_finanzas_cierres_caja
-- Cierre de caja (cash closing) — one row per date with balance snapshots,
-- expected vs counted, difference, open/closed state, user and timestamps.
-- Mutations are handled via the server API with service_role.

CREATE TABLE IF NOT EXISTS public.finanzas_cierres_caja (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fecha DATE NOT NULL UNIQUE,
    saldo_inicial NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (saldo_inicial >= 0),
    ingresos NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (ingresos >= 0),
    egresos NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (egresos >= 0),
    saldo_esperado NUMERIC(14,2) GENERATED ALWAYS AS (saldo_inicial + ingresos - egresos) STORED,
    saldo_contado NUMERIC(14,2) CHECK (saldo_contado IS NULL OR saldo_contado >= 0),
    diferencia NUMERIC(14,2) GENERATED ALWAYS AS (saldo_contado - (saldo_inicial + ingresos - egresos)) STORED,
    estado TEXT NOT NULL CHECK (estado IN ('abierto', 'cerrado')),
    abierto_por UUID NOT NULL REFERENCES public.perfiles(id) ON DELETE RESTRICT,
    cerrado_por UUID REFERENCES public.perfiles(id) ON DELETE RESTRICT,
    fecha_apertura TIMESTAMPTZ NOT NULL DEFAULT now(),
    fecha_cierre TIMESTAMPTZ,
    observaciones TEXT CHECK (char_length(observaciones) <= 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT estado_check CHECK (
        (estado = 'abierto' AND saldo_contado IS NULL AND fecha_cierre IS NULL AND cerrado_por IS NULL)
        OR
        (estado = 'cerrado' AND saldo_contado IS NOT NULL AND fecha_cierre IS NOT NULL AND cerrado_por IS NOT NULL)
    )
);

-- Enable row-level security
ALTER TABLE public.finanzas_cierres_caja ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS finanzas_cierres_caja_admin_read
    ON public.finanzas_cierres_caja;

-- SELECT is allowed only for active admin profiles
CREATE POLICY finanzas_cierres_caja_admin_read ON public.finanzas_cierres_caja
    FOR SELECT TO authenticated
    USING ( EXISTS (
        SELECT 1 FROM public.perfiles
        WHERE public.perfiles.id = auth.uid()
        AND public.perfiles.rol = 'admin'
        AND public.perfiles.activo = true
    ));

-- Grant SELECT to all authenticated users (as required by the specification)
GRANT SELECT ON public.finanzas_cierres_caja TO authenticated;
