// Disponibilidad de módulos por rol para la línea principal de navegación.
// Finanzas y Control son módulos administrativos: solo el rol admin los ve.
export type ModuloClave = 'escuela' | 'instalaciones' | 'taller' | 'libreria' | 'control' | 'finanzas';

export const MODULOS: Record<ModuloClave, { label: string; href: string; icon: string }> = {
  escuela: { label: 'Escuela', href: '/', icon: '▦' },
  instalaciones: { label: 'Instalaciones', href: '/instalaciones', icon: '◈' },
  taller: { label: 'Taller', href: '/taller', icon: '⚒' },
  libreria: { label: 'Librería', href: '/libreria', icon: '▤' },
  control: { label: 'Control', href: '/control', icon: '◉' },
  finanzas: { label: 'Finanzas', href: '/finanzas', icon: '◎' },
};

export const MODULOS_ADMIN: ModuloClave[] = ['escuela', 'instalaciones', 'taller', 'libreria', 'control', 'finanzas'];
export const MODULOS_VENTAS: ModuloClave[] = ['instalaciones', 'taller', 'libreria'];
export const MODULOS_DIRECTOR: ModuloClave[] = ['escuela'];

export function modulosPorRol(rol: string): ModuloClave[] {
  if (rol === 'admin') return MODULOS_ADMIN;
  if (rol === 'ventas') return MODULOS_VENTAS;
  if (rol === 'director') return MODULOS_DIRECTOR;
  return [];
}

export function navbarMuestraFinanzas(active: ModuloClave | undefined, available: readonly string[]): boolean {
  return active === 'finanzas' || available.includes('finanzas');
}
