import React, { useState } from 'react';
import { Link } from '../../lib/router';
import { Card, Progress } from '../../ui/kit';
import { Icon } from '../../ui/icons';

// Parcours de démarrage : guide le nouveau client vers ce qui rend son espace utile.
// Chaque étape est vérifiée par le serveur (/me/dashboard → onboarding). La carte disparaît une fois
// tout terminé ; le client peut aussi la masquer (choix mémorisé sur cet appareil).
const STEPS = [
  { key: 'profile', to: '/app/fiche', icon: 'user', title: 'Compléter ma fiche de renseignements', text: 'Vos habitudes et vos objectifs aident Annick à préparer votre bilan.' },
  { key: 'booked', to: '/app/rdv', icon: 'calendar', title: 'Réserver mon bilan', text: '60 minutes avec Annick, au cabinet ou en visio.' },
  { key: 'checkin', to: '/app/checkin', icon: 'check', title: 'Faire mon premier check-in', text: '2 minutes pour noter votre point de départ : poids, énergie, sommeil.' },
  { key: 'push', to: '/app/profil', icon: 'bell', title: 'Activer les notifications', text: 'Pour ne manquer ni un rappel, ni une réponse d’Annick.' },
  { key: 'journal', to: '/app/journal', icon: 'camera', title: 'Noter un premier repas', text: 'Une photo de votre assiette suffit : Annick vous conseille.' },
];

const hiddenKey = (userId) => `velona-onboarding-hidden-${userId}`;

export function useOnboarding(status, userId) {
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(hiddenKey(userId)) === '1'; } catch (_) { return false; }
  });
  // Étape « notifications » masquée si le serveur ne les propose pas (status.push === null)
  const steps = status ? STEPS.filter((s) => status[s.key] !== null && status[s.key] !== undefined) : [];
  const done = steps.filter((s) => status[s.key]).length;
  const visible = !!status && !hidden && steps.length > 0 && done < steps.length;
  const hide = () => {
    try { localStorage.setItem(hiddenKey(userId), '1'); } catch (_) { /* navigation privée : masqué pour cette visite */ }
    setHidden(true);
  };
  return { steps, done, visible, hide };
}

export default function Onboarding({ status, onboarding }) {
  const { steps, done, visible, hide } = onboarding;
  if (!visible) return null;
  const next = steps.find((s) => !status[s.key]);
  return (
    <Card className="onboarding fade-up">
      <div className="onboarding-head">
        <div className="grow">
          <p className="eyebrow">Bien démarrer</p>
          <h2>Vos premiers pas chez Vélona</h2>
          <p className="muted small">{done} étape{done > 1 ? 's' : ''} sur {steps.length}</p>
        </div>
        <button type="button" className="link small" onClick={hide}>Masquer</button>
      </div>
      <Progress value={Math.round((done / steps.length) * 100)} />
      <ol className="onboarding-steps">
        {steps.map((s, i) => {
          const isDone = !!status[s.key];
          const isNext = s === next;
          return (
            <li key={s.key}>
              <Link to={s.to} className={`onboarding-step${isDone ? ' is-done' : ''}${isNext ? ' is-next' : ''}`}
                aria-label={`${s.title}${isDone ? ' (fait)' : ''}`}>
                <span className="onboarding-mark" aria-hidden="true">{isDone ? <Icon name="check" size={16} /> : i + 1}</span>
                <span className="grow">
                  <strong>{s.title}</strong>
                  {!isDone ? <span className="muted small">{s.text}</span> : <span className="muted small">Fait</span>}
                </span>
                {!isDone ? <Icon name="chevron" size={18} /> : null}
              </Link>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
