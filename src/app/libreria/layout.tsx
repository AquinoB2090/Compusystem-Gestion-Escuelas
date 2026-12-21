import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import ModuleNavbar from '../ui/ModuleNavbar';
import '../taller/taller.css';
import './libreria.css';
import './libreria-catalog.css';
import './libreria-movements.css';
import './libreria-sales.css';
import './libreria-discount-config.css';
import './libreria-images.css';
import './libreria-reports.css';
import { LibreriaNavigationProvider, LibraryNavigationMenu } from './navigation';

export const metadata = { title: 'Librería · Compusystem', description: 'Inventario de útiles escolares y control de ventas.' };

export default async function LibreriaLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('perfiles').select('nombre,rol').eq('id', user.id).eq('activo', true).maybeSingle();
  if (!profile || !['admin', 'ventas'].includes(profile.rol)) redirect('/');
  const roleName = profile.rol === 'admin' ? 'Administración' : 'Ventas';
  return <LibreriaNavigationProvider><div className="workshop-app installation-app library-app">
    <aside className="installation-sidebar">
      <a className="installation-brand-lockup" href="/libreria"><span className="installation-logo">C</span><span><b>Compusystem</b><small>LIBRERÍA ESCOLAR</small></span></a>
      <div className="installation-nav-label">ÚTILES ESCOLARES</div>
      <LibraryNavigationMenu />
      <div className="installation-sidebar-bottom"><div className="installation-user"><span>{profile.nombre.slice(0, 1).toUpperCase()}</span><div><b>{profile.nombre}</b><small>{roleName}</small></div></div><form action="/auth/signout" method="post"><button className="installation-logout">Cerrar sesión</button></form></div>
    </aside>
    <header className="installation-mobile-header"><a className="installation-brand-lockup" href="/libreria"><span className="installation-logo">C</span><span><b>Compusystem</b><small>LIBRERÍA ESCOLAR</small></span></a><form action="/auth/signout" method="post"><button className="installation-logout">Salir</button></form></header>
    <LibraryNavigationMenu mobile />
    <main className="installation-main"><ModuleNavbar active="libreria" available={profile.rol === 'admin' ? ['escuela', 'instalaciones', 'taller', 'libreria', 'control', 'finanzas'] : ['instalaciones', 'taller', 'libreria']} /><div className="installation-main-inner">{children}</div></main>
  </div></LibreriaNavigationProvider>;
}
