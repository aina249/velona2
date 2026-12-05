import React from 'react';
import { useAuth } from '../../lib/auth';
import { Link } from '../../lib/router';
import { useLoad, fmtDate, fmtDateTime, fmtDay, num, METRICS } from '../../lib/util';
import { Async, ButtonLink } from '../../ui/kit';
import { LineChart } from '../../ui/chart';
import { Icon } from '../../ui/icons';
import { PushPrompt } from '../shared/PushSettings';
import { TipList } from './Conseils';
import Onboarding, { useOnboarding } from './Onboarding';
import { Celebration, AchievementsCard } from './Reussites';

// Tableau de bord du client. Toutes les valeurs viennent de /me/dashboard (données réelles du client) :
// objectif et progression, mot d'Annick, repas du jour, tâches de la semaine, indicateurs, recommandations.

const TONES = {
  green: { background: 'var(--green-soft)', color: 'var(--green-text)' },
  blue: { background: 'var(--info-soft)', color: 'var(--info)' },
  terra: { background: 'var(--terra-soft)', color: 'var(--terra-deep)' },
};

function Ring({ pct, size = 152 }) {
  const r = size / 2 - 12;
  const c = 2 * Math.PI * r;
  return (
    <div className="goal-ring" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={`${pct} % du chemin vers l’objectif`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="goal-ring-track" strokeWidth="14" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="goal-ring-value" strokeWidth="14" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div className="goal-ring-text"><strong>{pct} %</strong><span>du chemin</span></div>
    </div>
  );
}

// Objectif du programme : départ, aujourd'hui, cible, paliers de 25 %
export function GoalCard({ d }) {
  const p = d.program;
  const metric = METRICS[p.metric];
  const pr = d.progress;
  const start = parseFloat(p.start_value);
  const target = parseFloat(p.target_value);
  const pct = pr ? pr.pct : 0;
  const next = [25, 50, 75, 100].find((x) => x > pct);
  const nextValue = next && Number.isFinite(start) && Number.isFinite(target) ? start + ((target - start) * next) / 100 : null;
  return (
    <section className="card dash-goal fade-up" aria-labelledby="goal-title">
      {pr ? <Ring pct={pct} /> : null}
      <div className="dash-goal-body">
        <p className="eyebrow"><Link to="/app/programme" className="link-quiet">Mon objectif · programme {p.kind} jours</Link></p>
        <h2 id="goal-title" className="dash-goal-title">{p.goal_label}</h2>
        {Number.isFinite(start) && Number.isFinite(target) ? (
          <div className="dash-goal-values">
            <div><span>Départ · {fmtDate(p.start_date, { day: 'numeric', month: 'short' })}</span><strong>{num(start)} {metric.unit}</strong></div>
            <div className="is-now"><span>Aujourd’hui</span><strong>{pr ? `${num(pr.current)} ${metric.unit}` : '—'}</strong></div>
            <div><span>Objectif</span><strong>{num(target)} {metric.unit}</strong></div>
          </div>
        ) : null}
        {pr ? (
          <>
            <div className="dash-milestones" aria-hidden="true">
              {[25, 50, 75, 100].map((m) => <span key={m} className={pct >= m ? 'on' : ''} />)}
            </div>
            <p className="dash-goal-note">
              {pr.change ? <><strong>{pr.change > 0 ? '+' : ''}{num(pr.change)} {metric.unit}</strong> depuis le départ. </> : null}
              {next && nextValue !== null
                ? <>Prochain palier : <strong>{next === 100 ? 'l’objectif' : `${next} % du chemin`}, à {num(nextValue)} {metric.unit}</strong>.</>
                : <strong>Objectif atteint, bravo !</strong>}
            </p>
          </>
        ) : <p className="muted">Votre premier check-in donnera le point de départ de la courbe.</p>}
      </div>
    </section>
  );
}

function WelcomeCard() {
  return (
    <section className="card dash-welcome fade-up">
      <p className="eyebrow">Bienvenue chez Vélona</p>
      <h2 className="dash-goal-title">Votre parcours commence par un bilan</h2>
      <p className="muted">60 minutes avec Annick, au cabinet ou en visio. Elle fixera avec vous votre objectif et votre programme : il s’affichera ici.</p>
      <ButtonLink to="/app/rdv" icon="calendar" className="self-start">Réserver mon bilan</ButtonLink>
    </section>
  );
}

function AnnickCard({ word }) {
  return (
    <section className="card dash-annick fade-up" aria-labelledby="annick-title">
      <p className="eyebrow">Le mot d’Annick</p>
      <div className="dash-annick-head">
        <img src="/annick_face.jpg" alt="" className="avatar" width="44" height="44" />
        <div><h2 id="annick-title">Annick Tchuidjang</h2><p className="muted small">{word ? word.context : 'Votre nutritionniste'}</p></div>
      </div>
      {word
        ? <blockquote className="dash-quote">« {word.body} »</blockquote>
        : <p className="dash-quote">Une question sur vos repas ou votre programme ? Écrivez-moi, je réponds sous 24 h.</p>}
      <ButtonLink to="/app/messages" variant="secondary" icon="message" className="self-start">{word ? 'Répondre' : 'Écrire à Annick'}</ButtonLink>
    </section>
  );
}

function TodayMeals({ today }) {
  return (
    <section className="card dash-today fade-up" aria-labelledby="today-title">
      <div className="dash-row-head">
        <div><p className="eyebrow">Aujourd’hui</p><h2 id="today-title">Mes repas du jour</h2></div>
        <ButtonLink to="/app/journal" variant="secondary" icon="camera" size="sm">Noter un repas</ButtonLink>
      </div>
      {today.has_menu && today.items.length ? (
        <ul className="dash-meals">
          {today.items.map((m) => (
            <li key={m.slot}>
              <span className={`dash-slot slot-${m.slot}`}>{m.slot_label}</span>
              {m.photo ? <img className="dash-meal-photo" src={`/api/files/${m.photo}`} alt="" loading="lazy" /> : null}
              <div className="grow"><strong>{m.name}</strong>{m.delivered ? <span className="muted small"><Icon name="bike" size={14} /> Livré par Vélona</span> : m.description ? <span className="muted small">{m.description}</span> : null}</div>
              {m.logged
                ? <span className="dash-state is-done"><Icon name="check" size={14} /> Noté</span>
                : <Link to="/app/journal" className="dash-state">À noter</Link>}
            </li>
          ))}
        </ul>
      ) : (
        <div className="dash-empty">
          <Icon name="menu" size={22} />
          <p>{today.has_menu ? 'Pas de repas prévu aujourd’hui dans vos menus.' : 'Annick compose vos menus après votre bilan. En attendant, notez vos repas : elle s’en servira pour vous conseiller.'}</p>
        </div>
      )}
    </section>
  );
}

function WeekCard({ appt, todo }) {
  return (
    <section className="card dash-week fade-up" aria-labelledby="week-title">
      <p className="eyebrow">Cette semaine</p>
      {appt ? (
        <>
          <h2 id="week-title">{appt.kind === 'bilan' ? 'Bilan' : 'Rendez-vous de suivi'}{appt.format === 'visio' ? ', en visio' : ', au cabinet'}</h2>
          <p className="dash-week-when">{fmtDateTime(appt.starts_at)}</p>
          <div className="row-actions">
            {appt.format === 'visio' ? <ButtonLink to={`/app/visio/${appt.id}`} variant="white" size="sm" icon="video">Rejoindre</ButtonLink> : null}
            <ButtonLink to="/app/rdv" variant="white" size="sm">Voir ou déplacer</ButtonLink>
          </div>
        </>
      ) : <h2 id="week-title">Aucun rendez-vous prévu</h2>}
      {todo.length ? (
        <ul className="dash-todo" aria-label="À faire">
          {todo.map((t) => (
            <li key={t.kind + t.title}>
              <Link to={t.to}>
                <span className="dash-todo-mark" aria-hidden="true" />
                <span className="grow"><strong>{t.title}</strong><span>{t.when}</span></span>
                <Icon name="chevron" size={16} />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="dash-week-calm"><Icon name="check" size={16} /> Rien d’autre à faire cette semaine.</p>}
      {!appt ? <ButtonLink to="/app/rdv" variant="white" size="sm" icon="calendar" className="self-start">Prendre rendez-vous</ButtonLink> : null}
    </section>
  );
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function Kpis({ d }) {
  const c = d.coaching;
  const e = c.kpis.energy;
  const j = c.kpis.journal_7d;
  const tiles = [
    { icon: 'bolt', tone: 'terra', label: 'Régularité', value: c.streak.weeks ? `${c.streak.weeks} sem.` : '—',
      sub: c.streak.weeks ? (c.streak.this_week_done ? 'Check-in fait cette semaine' : 'Check-in à faire cette semaine') : 'La série commence au 1er check-in', to: '/app/suivi' },
    { icon: 'heart', tone: 'green', label: 'Énergie moyenne', value: e ? `${num(e.avg)} / 5` : '—',
      sub: e && e.since_start ? `${e.since_start > 0 ? '+' : ''}${num(e.since_start)} depuis le départ` : 'Sur vos 3 derniers check-ins', to: '/app/suivi' },
    { icon: 'camera', tone: 'green', label: 'Repas notés (7 jours)', value: String(j.n),
      sub: j.commented ? `${j.commented} commenté${j.commented > 1 ? 's' : ''} par Annick` : 'Journal des repas', to: '/app/journal' },
    d.next_delivery
      ? { icon: 'bike', tone: 'blue', label: 'Prochaine livraison', value: capitalize(fmtDate(d.next_delivery.delivery_date, { weekday: 'short', day: 'numeric' })), sub: `${d.next_delivery.count} repas`, to: '/app/repas' }
      : { icon: 'calendar', tone: 'blue', label: 'Prochain rendez-vous', value: d.next_appointment ? capitalize(fmtDate(d.next_appointment.starts_at, { weekday: 'short', day: 'numeric' })) : '—',
        sub: d.next_appointment ? fmtDate(d.next_appointment.starts_at, { hour: '2-digit', minute: '2-digit' }) : 'Aucun prévu', to: '/app/rdv' },
  ];
  return (
    <section className="dash-kpis" aria-label="Mes indicateurs">
      {tiles.map((t) => (
        <Link key={t.label} to={t.to} className="card dash-kpi fade-up">
          <span className="dash-kpi-icon" style={TONES[t.tone]}><Icon name={t.icon} size={20} /></span>
          <span className="muted small">{t.label}</span>
          <strong className="dash-kpi-value">{t.value}</strong>
          <span className="dash-kpi-sub">{t.sub}</span>
        </Link>
      ))}
    </section>
  );
}

export function Recos({ recos }) {
  if (!recos.length) return null;
  return (
    <section className="dash-recos-wrap" aria-labelledby="reco-title">
      <div className="dash-row-head"><h2 id="reco-title">Recommandé pour vous</h2><span className="muted small">D’après vos données</span></div>
      <div className="dash-recos">
        {recos.map((r) => (
          <Link key={r.title} to={r.to} className="card dash-reco fade-up">
            <span className="dash-chip" style={TONES[r.tone] || TONES.green}>{r.why}</span>
            <strong className="dash-reco-title">{r.title}</strong>
            <span className="muted">{r.text}</span>
            <span className="dash-reco-cta">{r.cta} →</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export default function Home() {
  const { user } = useAuth();
  const state = useLoad('/me/dashboard');
  const tips = useLoad('/me/tips'); // fiches conseils publiées par Annick
  const onboarding = useOnboarding(state.data ? state.data.onboarding : null, user.id);
  return (
    <div className="page client-home">
      <Async state={state}>
        {(d) => {
          const c = d.coaching;
          const p = d.program;
          const metric = p ? METRICS[p.metric] : METRICS.weight;
          const points = d.checkins.map((ck) => ({ x: ck.created_at, y: ck[p ? p.metric : 'weight'] }));
          const todayLabel = capitalize(fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' }));
          const hasTips = tips.data && tips.data.tips.length;
          return (
            <div className="stack dash">
              <header className="dash-head">
                <div>
                  <p className="muted dash-date">{todayLabel}{c.program_week ? ` · semaine ${c.program_week.current} sur ${c.program_week.total} de votre programme` : ''}</p>
                  <h1>Bonjour {user.first_name}</h1>
                </div>
                <div className="dash-head-actions">
                  {c.streak.weeks >= 2 ? <span className="dash-chip" style={TONES.terra}><Icon name="bolt" size={15} /> {c.streak.weeks} semaines de check-in d’affilée</span> : null}
                  <ButtonLink to="/app/messages" variant="secondary" icon="message">Écrire à Annick</ButtonLink>
                  {d.checkin_due ? <ButtonLink to="/app/checkin" icon="check">Faire mon check-in</ButtonLink> : null}
                </div>
              </header>

              {c.achievements.celebrate ? <Celebration ach={c.achievements} /> : null}

              <Onboarding status={d.onboarding} onboarding={onboarding} />
              {!onboarding.visible ? <PushPrompt /> : null}

              <div className="dash-grid">
                {p ? <GoalCard d={d} /> : <WelcomeCard />}
                <AnnickCard word={c.annick} />
              </div>

              <div className="dash-grid">
                <TodayMeals today={c.today} />
                <WeekCard appt={d.next_appointment} todo={c.todo} />
              </div>

              <Kpis d={d} />

              {d.checkins.length > 1 ? (
                <section className="card fade-up" aria-labelledby="evo-title">
                  <div className="dash-row-head"><h2 id="evo-title">Évolution · {metric.label.toLowerCase()}</h2><Link to="/app/suivi" className="link">Voir ma progression</Link></div>
                  <LineChart points={points} target={p ? p.target_value : null} unit={metric.unit} height={220} label={metric.label} />
                </section>
              ) : null}

              <div className="dash-grid">
                <div className="stack dash-col">
                  <Recos recos={c.recos} />
                  {hasTips ? (
                    <section className="card dash-tips fade-up" aria-labelledby="tips-title">
                      <div className="dash-row-head"><h2 id="tips-title">Conseils d’Annick</h2><Link to="/app/conseils" className="link">Tout voir</Link></div>
                      <TipList tips={tips.data.tips.slice(0, 3)} />
                    </section>
                  ) : null}
                </div>
                <AchievementsCard summary={c.achievements} />
              </div>

              <p className="auth-legal">Conseils en nutrition et hygiène de vie, ne remplace pas un avis médical. En cas de symptôme inquiétant, consultez un médecin.</p>
            </div>
          );
        }}
      </Async>
    </div>
  );
}
