import React from 'react';
import { useThemePref } from '../../lib/theme';
import { Card, Pills } from '../../ui/kit';

// Réglage d'affichage, propre à cet appareil
export default function ThemeSettings() {
  const [pref, setPref] = useThemePref();
  return (
    <Card title="Affichage">
      <div className="stack">
        <Pills label="Thème" options={[['auto', 'Automatique'], ['clair', 'Clair'], ['sombre', 'Sombre']]} value={pref} onChange={(v) => setPref(v || 'auto')} />
        <p className="muted small">{pref === 'auto' ? 'Suit le réglage de votre téléphone ou ordinateur.' : 'Choix enregistré sur cet appareil uniquement.'}</p>
      </div>
    </Card>
  );
}
