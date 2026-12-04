import React from 'react';
import { Link, useRoute } from '../../lib/router';
import { Icon } from '../../ui/icons';

// Navigation commune des pages « Repas » : menus, livraisons, journal, liste de courses
const TABS = [
  ['/app/menus', 'menu', 'Menus de la semaine'],
  ['/app/repas', 'bike', 'Livraisons'],
  ['/app/journal', 'camera', 'Journal'],
  ['/app/courses', 'cart', 'Liste de courses'],
];

export default function RepasTabs() {
  const { path } = useRoute();
  return (
    <nav className="repas-tabs" aria-label="Repas">
      {TABS.map(([to, icon, label]) => {
        const on = path === to;
        return (
          <Link key={to} to={to} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>
            <Icon name={icon} size={18} />{label}
          </Link>
        );
      })}
    </nav>
  );
}
