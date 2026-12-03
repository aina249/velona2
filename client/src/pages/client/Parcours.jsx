import React from 'react';
import { post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime } from '../../lib/util';
import { Button, ButtonLink, Card, Notice, useSubmit } from '../../ui/kit';
import { Icon } from '../../ui/icons';

// Parcours client : prospect → client actif (programme) → ancien client.
// Le serveur applique les mêmes règles : ces écrans expliquent, ils ne protègent pas.

export function EmailBanner() {
  const { user } = useAuth();
  const resend = useSubmit(() => post('/auth/resend-verification'), { success: 'Lien envoyé : regardez votre boîte de réception (et les indésirables).' });
  if (!user || user.role !== 'client' || user.email_verified) return null;
  return (
    <Notice tone="warn" icon="alert" className="email-banner">
      <strong>Confirmez votre adresse e-mail</strong> pour réserver votre bilan. Le lien a été envoyé à {user.email}.
      <div className="mt"><Button size="sm" variant="secondary" loading={resend.busy} onClick={() => resend.run()}>Renvoyer le lien</Button></div>
    </Notice>
  );
}

// Les trois étapes avant le programme, sur l'accueil du prospect
export function ProspectSteps({ access, nextAppointment }) {
  const steps = [
    { done: access.email_verified, title: 'Confirmez votre e-mail', text: access.email_verified ? 'Adresse confirmée.' : 'Ouvrez le lien reçu à l\'inscription.' },
    { done: !!nextAppointment, title: 'Réservez votre bilan', text: nextAppointment ? `Prévu le ${fmtDateTime(nextAppointment.starts_at)}.` : 'Une heure avec Annick, au cabinet ou en visio.' },
    { done: false, title: 'Annick crée votre programme', text: 'Objectif, menus et suivi chaque semaine s\'ouvrent alors dans votre espace.' },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <Card className="fade-up prospect-steps">
      <p className="eyebrow">{access.stage === 'ancien' ? 'Envie de repartir ?' : 'Pour commencer'}</p>
      <h2>{access.stage === 'ancien' ? 'Votre programme est terminé' : 'Votre parcours Vélona'}</h2>
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? 'done' : i === current ? 'current' : ''}>
            <span className="step-dot">{s.done ? <Icon name="check" size={16} /> : i + 1}</span>
            <div><strong>{s.title}</strong><p className="muted small">{s.text}</p></div>
          </li>
        ))}
      </ol>
      {access.email_verified && !nextAppointment ? <ButtonLink to="/app/rdv" icon="calendar" className="block">Réserver mon bilan</ButtonLink> : null}
    </Card>
  );
}

const LOCKED = {
  checkin: ['Le suivi commence avec votre programme', 'Après votre bilan, Annick fixe avec vous un objectif. Vous noterez alors vos mesures chaque semaine ici.'],
  meals: ['Les repas livrés accompagnent votre programme', 'Annick compose vos menus après votre bilan. Vous pourrez alors choisir votre formule et vos jours de livraison.'],
  menus: ['Vos menus arrivent avec votre programme', 'Annick les prépare après votre bilan, selon votre objectif et vos goûts.'],
};

export function ProgramLocked({ what }) {
  const { user } = useAuth();
  const [title, text] = LOCKED[what];
  return (
    <Card className="program-locked fade-up">
      <span className="locked-icon"><Icon name="star" size={26} /></span>
      <h2>{title}</h2>
      <p className="muted">{text}</p>
      {user && user.stage === 'ancien' ? <p className="muted small">Votre programme précédent est terminé : un nouveau bilan permet de repartir.</p> : null}
      <ButtonLink to="/app/rdv" icon="calendar">Réserver mon bilan</ButtonLink>
    </Card>
  );
}
