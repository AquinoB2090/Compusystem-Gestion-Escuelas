import Link from 'next/link';
import { MODULOS, type ModuloClave } from '@/lib/modulos';

export type ModuleKey = ModuloClave;

export default function ModuleNavbar({ active, available = [active] }: { active: ModuleKey; available?: ModuleKey[] }) {
  const keys = (Object.keys(MODULOS) as ModuleKey[]).filter((key) => key === active || available.includes(key));

  return <nav className="module-navbar" data-active={active} aria-label="Cambiar de módulo">
    <span className="module-navbar-caption">Módulo activo</span>
    <div className="module-navbar-options">
      {keys.map((key) => {
        const item = MODULOS[key];
        const isActive = key === active;
        return <Link
          key={key}
          href={item.href}
          className={`module-navbar-link${isActive ? ' active' : ''}`}
          aria-current={isActive ? 'page' : undefined}
        >
          <span className="module-navbar-icon" aria-hidden="true">{item.icon}</span>
          <span>{item.label}</span>
        </Link>;
      })}
    </div>
  </nav>;
}
