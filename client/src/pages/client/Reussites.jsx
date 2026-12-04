import React, { useState } from 'react';
import { post } from '../../lib/api';
import { Link } from '../../lib/router';
import { useLoad, fmtDate } from '../../lib/util';
import { Async, Button, ButtonLink, PageHeader, Pills, useSubmit } from '../../ui/kit';
import { Icon } from '../../ui/icons';

// Réussites du client : étapes du parcours, badges (obtenus ou en cours, avec leur critère), historique.
// Tout est calculé côté serveur (lib/achievements.js) à partir des données réelles.

// Titre de la célébration, selon la réussite
const CELEBRATION_TITLES = {
  objectif_25: 'Un quart du chemin !', objectif_50: 'La moitié du chemin !', objectif_75: 'Plus que le dernier quart !', objectif_100: 'Objectif atteint !',
  serie_4: '4 semaines d’affilée !', serie_8: '8 semaines d’affilée !', serie_12: '12 semaines d’affilée !',
  mi_parcours: 'Mi-parcours !', programme_fini: 'Programme terminé !', energie: 'Votre énergie est revenue', sommeil: 'Vous dormez mieux',
  taille_5: '−5 cm de tour de taille !', semaine_journal: 'Une semaine complète de journal', habitude_semaine: 'Habitude tenue 7 jours sur 7', repas_50: '50 repas notés !',
};

/** Célébration d'un jalon, affichée une seule fois sur l'accueil. */
export function Celebration({ ach, onDone }) {
  const b = ach.celebrate;
  const [hidden, setHidden] = useState(false);
  const close = useSubmit(async () => { await post('/me/achievements/seen'); setHidden(true); if (onDone) onDone(); });
  const share = useSubmit(async () => { await post(`/me/achievements/${b.code}/share`); await post('/me/achievements/seen'); setHidden(true); if (onDone) onDone(); },
    { success: 'Partagé avec Annick dans votre conversation' });
  if (!b || hidden) return null;
  const others = ach.unseen_count - 1;
  return (
    <section className="celebration" aria-labelledby="celebration-title" role="status">
      <span className="celebration-dot d1" aria-hidden="true" /><span className="celebration-dot d2" aria-hidden="true" /><span className="celebration-dot d3" aria-hidden="true" />
      <span className="celebration-icon" aria-hidden="true"><Icon name={b.icon} size={34} /></span>
      <div className="grow">
        <p className="eyebrow">Nouvelle réussite</p>
        <h2 id="celebration-title">{CELEBRATION_TITLES[b.code] || b.name}</h2>
        <p>{b.rule}{ach.facts && ach.facts.length ? ` Avec ${ach.facts.join(' et ')}.` : ''}</p>
        {others > 0 ? <p className="celebration-more">Et {others} autre{others > 1 ? 's' : ''} réussite{others > 1 ? 's' : ''} à découvrir.</p> : null}
        <div className="row-actions">
          <Button variant="white" size="sm" icon="message" loading={share.busy} onClick={() => share.run()}>Partager avec Annick</Button>
          <ButtonLink to="/app/reussites" variant="ghost" size="sm" className="celebration-link">Voir mes réussites</ButtonLink>
          <Button variant="ghost" size="sm" className="celebration-link" loading={close.busy} onClick={() => close.run()}>Fermer</Button>
        </div>
      </div>
    </section>
  );
}

/** Résumé pour l'accueil : nombre de réussites, 3 dernières, la plus proche. */
export function AchievementsCard({ summary }) {
  return (
    <section className="card wins-card fade-up" aria-labelledby="wins-title">
      <div className="dash-row-head">
        <div><p className="eyebrow">{summary.stage ? `Étape ${summary.stage.n} · ${summary.stage.name}` : 'Parcours terminé'}</p><h2 id="wins-title">Mes réussites</h2></div>
        <Link to="/app/reussites" className="link">{summary.earned_count} sur {summary.total}</Link>
      </div>
      {summary.recent.length ? (
        <ul className="wins-list">
          {summary.recent.map((b) => (
            <li key={b.code}>
              <span className="badge-icon is-earned" aria-hidden="true"><Icon name={b.icon} size={20} /></span>
              <div className="grow"><strong>{b.name}</strong><span className="muted small">Obtenu le {fmtDate(b.unlocked_at, { day: 'numeric', month: 'long' })}</span></div>
            </li>
          ))}
        </ul>
      ) : <p className="muted">Vos premières réussites arrivent avec votre premier check-in et votre premier repas noté.</p>}
      {summary.next ? (
        <div className="wins-next">
          <div className="grow"><strong>Prochaine : {summary.next.name}</strong><span className="small">{summary.next.progress}</span></div>
          <div className="mini-bar" aria-hidden="true"><span style={{ width: `${summary.next.pct}%` }} /></div>
        </div>
      ) : null}
    </section>
  );
}

const FILTERS = [['tous', 'Tous'], ['regularite', 'Régularité'], ['repas', 'Repas'], ['objectif', 'Objectif'], ['bienetre', 'Bien-être'], ['parcours', 'Parcours']];

export default function Reussites() {
  const state = useLoad('/me/achievements');
  const [filter, setFilter] = useState('tous');
  return (
    <div className="page wins-page">
      <PageHeader title="Mes réussites" subtitle="Chacune repose sur vos propres relevés" back="/app" />
      <Async state={state}>
        {(d) => {
          const earned = d.badges.filter((b) => b.earned).sort((a, b) => new Date(b.unlocked_at) - new Date(a.unlocked_at));
          const list = d.badges.filter((b) => filter === 'tous' || b.category === filter)
            .sort((a, b) => (b.earned ? 1 : 0) - (a.earned ? 1 : 0) || b.pct - a.pct);
          const current = d.stages.find((s) => s.state === 'now');
          const doneStages = d.stages.filter((s) => s.state === 'done').length;
          return (
            <div className="stack">
              <section className="card" aria-labelledby="stages-title">
                <p className="eyebrow">Les étapes de votre parcours</p>
                <h2 id="stages-title">{current ? `Étape ${current.n} sur ${d.stages.length} · ${current.name}` : 'Toutes les étapes sont franchies, bravo !'}</h2>
                <div className="mini-bar stages-bar" aria-hidden="true"><span style={{ width: `${Math.round(((doneStages + (current ? current.done_count / current.total : 0)) / d.stages.length) * 100)}%` }} /></div>
                <ol className="stages">
                  {d.stages.map((s) => (
                    <li key={s.n} className={`stage is-${s.state}`}>
                      <span className="stage-n" aria-hidden="true">{s.state === 'done' ? <Icon name="check" size={16} /> : s.n}</span>
                      <strong>{s.name}</strong>
                      <span className="muted small">{s.text}</span>
                      <span className="stage-state">{s.state === 'done' ? 'Franchie' : s.state === 'now' ? `En cours · ${s.done_count} sur ${s.total}` : 'À venir'}</span>
                    </li>
                  ))}
                </ol>
              </section>

              <section className="card" aria-labelledby="badges-title">
                <div className="dash-row-head">
                  <h2 id="badges-title">Mes badges · {earned.length} sur {d.badges.length}</h2>
                  <Pills label="Catégorie" options={FILTERS} value={filter} onChange={(v) => setFilter(v || 'tous')} />
                </div>
                <ul className="badges-grid">
                  {list.map((b) => (
                    <li key={b.code} className={`badge-tile${b.earned ? ' is-earned' : ''}`}>
                      <span className={`badge-icon${b.earned ? ' is-earned' : ''}`} aria-hidden="true"><Icon name={b.icon} size={22} /></span>
                      <strong>{b.name}</strong>
                      <span className="muted small">{b.rule}</span>
                      {b.earned
                        ? <span className="badge-date">Obtenu le {fmtDate(b.unlocked_at, { day: 'numeric', month: 'long' })}</span>
                        : <span className="badge-progress"><span className="mini-bar" aria-hidden="true"><span style={{ width: `${b.pct}%` }} /></span><span className="muted small">{b.progress}</span></span>}
                    </li>
                  ))}
                </ul>
              </section>

              {earned.length ? (
                <section className="card" aria-labelledby="history-title">
                  <h2 id="history-title">Historique</h2>
                  <ol className="wins-history">
                    {earned.map((b) => (
                      <li key={b.code}>
                        <span className="muted small">{fmtDate(b.unlocked_at, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                        <strong>{b.name}</strong>
                        {b.shared ? <span className="dash-chip wins-shared">Partagé avec Annick</span> : null}
                      </li>
                    ))}
                  </ol>
                </section>
              ) : null}
            </div>
          );
        }}
      </Async>
    </div>
  );
}
