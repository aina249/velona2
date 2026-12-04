import React from 'react';
import { Link } from '../../lib/router';
import { useLoad, fmtDate, fmtDateTime, num, METRICS } from '../../lib/util';
import { Async, ButtonLink, Card, PageHeader } from '../../ui/kit';
import { Icon } from '../../ui/icons';
import { GoalCard, Recos } from './Home';
import HabitsCard from './Habits';
import { TipList } from './Conseils';

// Mon programme : frise et jalons, objectif, prochaine étape, synthèse du bilan, habitudes,
// recommandations, fiches, programmes précédents. Données réelles (/me/program).
// De la fiche de consultation, seuls la conclusion, le programme et les repas proposés sont reçus.

const STATUS_LABEL = { actif: 'En cours', pause: 'En pause', termine: 'Terminé', annule: 'Arrêté' };

function Timeline({ program, t }) {
  return (
    <section className="card prog-hero fade-up" aria-labelledby="prog-title">
      <div className="dash-row-head">
        <div>
          <p className="eyebrow">Programme {program.kind} jours{program.status === 'pause' ? ' · en pause' : ''}</p>
          <h2 id="prog-title" className="prog-title">{program.goal_label}</h2>
        </div>
        <span className="dash-chip prog-week">Semaine {t.week} sur {t.weeks}</span>
      </div>
      <div className="prog-bar" role="img" aria-label={`Jour ${t.elapsed_days} sur ${t.total_days}, ${t.pct} % du programme`}>
        <span className="prog-bar-fill" style={{ width: `${t.pct}%` }} />
        {/* Étiquette maintenue dans la frise au premier et au dernier jour */}
        <span className="prog-bar-today" style={{ left: `clamp(44px, ${t.pct}%, calc(100% - 44px))` }}>Aujourd’hui</span>
      </div>
      <p className="muted small prog-dates">Du {fmtDate(program.start_date)} au {fmtDate(program.end_date)} · jour {t.elapsed_days} sur {t.total_days}</p>
      <ol className="prog-milestones">
        {t.milestones.map((m, i) => {
          const next = !m.done && t.milestones.slice(0, i).every((x) => x.done);
          return (
            <li key={m.key} className={m.done ? 'is-done' : next ? 'is-next' : ''}>
              <span className="prog-mark" aria-hidden="true"><Icon name={m.done ? 'check' : m.key === 'fin' ? 'star' : 'clock'} size={16} /></span>
              <div className="grow"><strong>{m.title}</strong><span className="muted small">{fmtDate(m.date, { day: 'numeric', month: 'long' })}{m.done ? ' · passé' : next ? ' · prochain jalon' : ''}</span></div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function NextStep({ d }) {
  const a = d.next_appointment;
  const t = d.timeline;
  const nextMilestone = t ? t.milestones.find((m) => !m.done) : null;
  return (
    <section className="card dash-week fade-up" aria-labelledby="next-title">
      <p className="eyebrow">Prochaine étape</p>
      {a ? (
        <>
          <h2 id="next-title">{a.kind === 'bilan' ? 'Bilan' : 'Rendez-vous de suivi'}{a.format === 'visio' ? ', en visio' : ', au cabinet'}</h2>
          <p className="dash-week-when">{fmtDateTime(a.starts_at)}</p>
          <p className="prog-next-text">Annick reprendra vos mesures, votre journal des repas et vos questions pour ajuster la suite du programme.</p>
          <ButtonLink to="/app/rdv" variant="white" size="sm" icon="edit" className="self-start">Préparer mes questions</ButtonLink>
        </>
      ) : (
        <>
          <h2 id="next-title">{nextMilestone ? `${nextMilestone.title} le ${fmtDate(nextMilestone.date, { day: 'numeric', month: 'long' })}` : 'Programme terminé'}</h2>
          <p className="prog-next-text">Aucun rendez-vous prévu pour le moment. Réservez votre prochain suivi pour faire le point avec Annick.</p>
          <ButtonLink to="/app/rdv" variant="white" size="sm" icon="calendar" className="self-start">Prendre rendez-vous</ButtonLink>
        </>
      )}
      {d.stage ? (
        <Link to="/app/reussites" className="prog-stage">
          <span className="grow"><strong>Étape {d.stage.n} sur {d.stages.length} · {d.stage.name}</strong><span>{d.stage.done_count} sur {d.stage.total} réussites de l’étape</span></span>
          <Icon name="chevron" size={16} />
        </Link>
      ) : null}
    </section>
  );
}

// Synthèse du dernier bilan, rédigée par Annick dans la fiche de consultation
const FORMULA_NAMES = ['Essentiel', 'Équilibre', 'Sérénité'];
function Synthesis({ s }) {
  if (!s) return null;
  const parts = [
    ['heart', 'Ce qu’Annick a retenu', s.conclusion],
    ['star', 'Le programme proposé', s.program_prescribed],
    ['menu', 'Les repas livrés proposés', FORMULA_NAMES.includes(s.meals_prescribed) ? `Formule ${s.meals_prescribed}` : s.meals_prescribed],
  ].filter(([, , text]) => text && text.trim());
  return (
    <section className="card synthesis fade-up" aria-labelledby="synthesis-title">
      <div className="dash-row-head">
        <div><p className="eyebrow">Synthèse de votre bilan</p><h2 id="synthesis-title">Bilan du {fmtDate(s.consulted_at)}</h2></div>
        <ButtonLink to="/app/messages" variant="ghost" size="sm" icon="message">Une question ?</ButtonLink>
      </div>
      <ul className="synthesis-list">
        {parts.map(([icon, title, text]) => (
          <li key={title}>
            <span className="synthesis-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
            <div className="grow"><strong>{title}</strong><p>{text}</p></div>
          </li>
        ))}
      </ul>
      <p className="muted small">Rédigé par Annick lors de votre consultation. Conseils en nutrition et hygiène de vie, ne remplace pas un avis médical.</p>
    </section>
  );
}

function History({ history }) {
  if (!history.length) return null;
  return (
    <Card title="Mes programmes précédents" pad={false}>
      <ul className="list">
        {history.map((p) => {
          const metric = METRICS[p.metric];
          return (
            <li key={p.id} className="list-row">
              <span className="list-icon"><Icon name="star" size={18} /></span>
              <div className="grow">
                <strong>{p.goal_label}</strong>
                <p className="muted small">Programme {p.kind} jours · du {fmtDate(p.start_date, { day: 'numeric', month: 'short', year: 'numeric' })} au {fmtDate(p.end_date, { day: 'numeric', month: 'short', year: 'numeric' })}
                  {p.start_value !== null && p.target_value !== null ? ` · de ${num(p.start_value)} à ${num(p.target_value)} ${metric.unit} visés` : ''}</p>
              </div>
              <span className="dash-chip prog-status">{STATUS_LABEL[p.status] || p.status}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export default function Programme() {
  const state = useLoad('/me/program');
  const tips = useLoad('/me/tips');
  const tipList = tips.data && tips.data.tips.length ? (
    <section className="card dash-tips fade-up" aria-labelledby="ptips-title">
      <div className="dash-row-head"><h2 id="ptips-title">Les fiches d’Annick</h2><Link to="/app/conseils" className="link">Tout voir</Link></div>
      <TipList tips={tips.data.tips.slice(0, 4)} />
    </section>
  ) : null;
  return (
    <div className="page program-page">
      <PageHeader title="Mon programme" subtitle="Votre parcours avec Annick, étape par étape" />
      <Async state={state}>
        {(d) => {
          if (!d.program) {
            return (
              <div className="stack">
                <section className="card dash-welcome fade-up">
                  <p className="eyebrow">Votre programme</p>
                  <h2 className="dash-goal-title">Il se construit lors de votre bilan</h2>
                  <p className="muted">Pendant le bilan, Annick fixe avec vous un objectif chiffré et la durée qui vous convient (30, 60 ou 90 jours). Il s’affichera ici, avec sa frise et ses jalons.</p>
                  {d.next_appointment
                    ? <p className="muted">Votre prochain rendez-vous : <strong>{fmtDateTime(d.next_appointment.starts_at)}</strong>.</p>
                    : null}
                  <ButtonLink to="/app/rdv" icon="calendar" className="self-start">{d.next_appointment ? 'Préparer mes questions' : 'Réserver mon bilan'}</ButtonLink>
                </section>
                <Synthesis s={d.synthesis} />
                <div className="dash-grid">
                  <HabitsCard title="Commencer par de petites habitudes" />
                  {tipList || <div />}
                </div>
                <History history={d.history} />
              </div>
            );
          }
          return (
            <div className="stack">
              <Timeline program={d.program} t={d.timeline} />
              <div className="dash-grid">
                {d.program.start_value !== null && d.program.target_value !== null
                  ? <GoalCard d={{ program: d.program, progress: d.progress }} />
                  : <section className="card dash-welcome"><p className="eyebrow">Mon objectif</p><h2 className="dash-goal-title">{d.program.goal_label}</h2><p className="muted">Suivez votre progression semaine après semaine avec vos check-ins.</p></section>}
                <NextStep d={d} />
              </div>
              <Synthesis s={d.synthesis} />
              <div className="dash-grid">
                <HabitsCard />
                <div className="stack dash-col">
                  {d.recos.length ? <Recos recos={d.recos} /> : null}
                  {tipList}
                </div>
              </div>
              <History history={d.history} />
            </div>
          );
        }}
      </Async>
    </div>
  );
}
