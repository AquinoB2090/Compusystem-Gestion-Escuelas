'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

export type LibraryView = 'dashboard' | 'articulos' | 'pendientes' | 'ventas' | 'movimientos' | 'reportes';

const LibraryNavigationContext = createContext<{ view: LibraryView; setView: (view: LibraryView) => void } | null>(null);
const entries: Array<{ view: LibraryView; label: string; icon: string }> = [
  { view: 'dashboard', label: 'Dashboard', icon: '⌂' },
  { view: 'articulos', label: 'Artículos', icon: '▤' },
  { view: 'pendientes', label: 'Facturas pendientes', icon: 'PDF' },
  { view: 'ventas', label: 'Ventas', icon: 'Ｑ' },
  { view: 'movimientos', label: 'Movimientos de stock', icon: '↕' },
  { view: 'reportes', label: 'Reportes', icon: '▥' },
];

export function LibreriaNavigationProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<LibraryView>('dashboard');
  return <LibraryNavigationContext.Provider value={{ view, setView }}>{children}</LibraryNavigationContext.Provider>;
}

export function useLibraryNavigation() {
  const context = useContext(LibraryNavigationContext);
  if (!context) throw new Error('La navegación de Librería debe usarse dentro de su proveedor.');
  return context;
}

export function LibraryNavigationMenu({ mobile = false }: { mobile?: boolean }) {
  const { view, setView } = useLibraryNavigation();
  return <nav className={mobile ? 'library-mobile-nav' : 'installation-nav'} aria-label={mobile ? 'Secciones de Librería' : 'Navegación de Librería'}>
    {entries.map(entry => <button key={entry.view} type="button" className={`library-side-link${view === entry.view ? ' active' : ''}`} aria-current={view === entry.view ? 'page' : undefined} onClick={() => setView(entry.view)}><span aria-hidden="true">{entry.icon}</span>{entry.label}</button>)}
  </nav>;
}
