import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { modulosPorRol } from '@/lib/modulos';
import ModuleNavbar from '../ui/ModuleNavbar';
import '../instalaciones/instalaciones.css';
import './finanzas.css';

export const metadata: Metadata = { title: 'Finanzas · Compusystem', description: 'Contabilidad, costos, gastos y ahorro del negocio en quetzales.' };

const SECCIONES = [
  { href: '/finanzas', label: 'Resumen' },
  { href: '/finanzas/control-diario', label: 'Control diario' },
  { href: '/finanzas/otros-ingresos', label: 'Otros ingresos' },
  { href: '/finanzas/contabilidad', label: 'Contabilidad' },
  { href: '/finanzas/costos', label: 'Costos' },
  { href: '/finanzas/gastos-fijos', label: 'Gastos fijos' },
  { href: '/finanzas/gastos-esperados', label: 'Gastos esperados' },
];

export default async function FinanzasLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('perfiles').select('nombre,rol').eq('id', user.id).eq('activo', true).maybeSingle();
  if (!profile || profile.rol !== 'admin') redirect('/');
  return <div className="installation-app finanzas-app">
    <aside className="installation-sidebar">
      <Link className="installation-brand-lockup" href="/finanzas"><span className="installation-logo">C</span><span><b>Compusystem</b><small>FINANZAS</small></span></Link>
      <div className="installation-nav-label">ADMINISTRACIÓN FINANCIERA</div>
      <nav className="installation-nav fin-nav" aria-label="Navegación de Finanzas">
        {SECCIONES.map((seccion) => <Link key={seccion.href} href={seccion.href}><span aria-hidden="true">Q</span>{seccion.label}</Link>)}
      </nav>
      <div className="installation-sidebar-bottom">
        <div className="installation-user"><span>{profile.nombre.slice(0, 1).toUpperCase()}</span><div><b>{profile.nombre}</b><small>Administración</small></div></div>
        <form action="/auth/signout" method="post"><button className="installation-logout">Cerrar sesión</button></form>
      </div>
    </aside>
    <header className="installation-mobile-header">
      <Link className="installation-brand-lockup" href="/finanzas"><span className="installation-logo">C</span><span><b>Compusystem</b><small>FINANZAS</small></span></Link>
      <form action="/auth/signout" method="post"><button className="installation-logout">Salir</button></form>
    </header>
    <nav className="installation-mobile-nav fin-mobile-nav" aria-label="Secciones de Finanzas">
      {SECCIONES.map((seccion) => <Link key={seccion.href} href={seccion.href}>{seccion.label}</Link>)}
    </nav>
    <main className="installation-main">
      <ModuleNavbar active="finanzas" available={modulosPorRol('admin')} />
      <div className="installation-main-inner fin-main-inner">{children}</div>
    </main>
  </div>;
}
