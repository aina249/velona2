import React, { useState } from 'react';
import { post, compressImage } from '../../lib/api';
import { navigate } from '../../lib/router';
import { useLoad, fmtDate, num, addDays, mondayOf } from '../../lib/util';
import { Async, Button, Card, Field, Input, PageHeader, Pills, Scale, Tabs, Textarea, Empty, useSubmit, useToast, Notice } from '../../ui/kit';
import { LineChart } from '../../ui/chart';
import { Icon } from '../../ui/icons';
import HabitsCard from './Habits';

// [clé, libellé, unité, décimales, sens souhaité par défaut (-1 : baisse, 1 : hausse), seuil de stabilité]
const SERIES = [
  ['weight', 'Poids', 'kg', 1, -1, 0.3], ['waist', 'Tour de taille', 'cm', 1, -1, 0.5],
  ['energy', 'Énergie', '/5', 1, 1, 0.3], ['glucose', 'Glycémie', 'g/L', 2, -1, 0.03],
];
const SLEEP = { faible: 'Faible', moyen: 'Moyen', bon: 'Bon' };
const SLEEP_SCORE = { faible: 1, moyen: 2, bon: 3 };
const PERIODS = [['30', '1 mois'], ['90', '3 mois'], ['all', 'Tout']];

const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

// Message de tendance, sans culpabiliser : on regarde la moyenne des 3 derniers relevés
function trendMessage(values, [, , , , wanted, threshold], towardDown) {
  if (values.length < 3) return { tone: 'info', text: 'La tendance apparaît à partir de 3 relevés. Continuez vos check-ins chaque semaine.' };
  const smooth = values.map((v, i) => avg(values.slice(Math.max(0, i - 2), i + 1)));
  const diff = smooth[smooth.length - 1] - smooth[Math.max(0, smooth.length - 3)];
  const good = towardDown === null ? wanted : (towardDown ? -1 : 1);
  if (Math.abs(diff) < threshold) {
    return { tone: 'info', text: 'Tendance stable sur vos derniers relevés. C’est fréquent : Annick en parlera avec vous. Regardez aussi votre énergie et votre sommeil.' };
  }
  if (Math.sign(diff) === good) return { tone: 'ok', text: 'Tendance régulière dans le bon sens : continuez comme ça.' };
  return { tone: 'info', text: 'Légère remontée de la tendance. Les variations d’une semaine sont normales (eau, sel, fatigue) : c’est la tendance sur plusieurs semaines qui compte.' };
}

// Frise de régularité : semaines du programme (ou les 12 dernières semaines)
function weekGrid(checkins, program, today) {
  const done = new Set(checkins.map((c) => mondayOf(c.local_date)));
  const current = mondayOf(today);
  let start; let count;
  if (program) { start = mondayOf(program.start_date); count = Math.ceil(parseInt(program.kind, 10) / 7); }
  else { start = addDays(current, -7 * 11); count = 12; }
  return Array.from({ length: count }, (_, i) => {
    const w = addDays(start, 7 * i);
    const state = done.has(w) ? 'done' : w === current ? 'now' : w > current ? 'future' : 'missed';
    return { w, n: i + 1, state };
  });
}

const WEEK_LABEL = { done: 'check-in fait', now: 'semaine en cours', future: 'à venir', missed: 'sans check-in' };

function Regularity({ checkins, program, streak, today }) {
  const weeks = weekGrid(checkins, program, today);
  return (
    <section className="card fade-up" aria-labelledby="regul-title">
      <div className="dash-row-head">
        <div><p className="eyebrow">Régularité</p><h2 id="regul-title">{program ? 'Votre programme, semaine par semaine' : 'Vos 12 dernières semaines'}</h2></div>
        <div className="week-legend">
          <span><i className="wk wk-done" />Check-in fait</span><span><i className="wk wk-missed" />Sans check-in</span><span><i className="wk wk-future" />À venir</span>
        </div>
      </div>
      <ol className="week-grid" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
        {weeks.map((w) => (
          <li key={w.w} title={`Semaine du ${fmtDate(w.w, { day: 'numeric', month: 'short' })} : ${WEEK_LABEL[w.state]}`}>
            <span className={`wk wk-${w.state}`} aria-label={`Semaine ${w.n}, du ${fmtDate(w.w, { day: 'numeric', month: 'long' })} : ${WEEK_LABEL[w.state]}`}>{w.state === 'done' ? <Icon name="check" size={14} /> : null}</span>
            <span className="muted small">S{w.n}</span>
          </li>
        ))}
      </ol>
      <p className="regul-note">
        {streak.weeks
          ? <><strong>{streak.weeks} semaine{streak.weeks > 1 ? 's' : ''} de check-in d’affilée.</strong> </>
          : null}
        Une semaine sans check-in par mois ne casse pas la série (voyage, maladie, imprévu).
      </p>
    </section>
  );
}

function Comparison({ checkins, program }) {
  const ordered = checkins.slice().reverse();
  const rows = [];
  for (const s of SERIES) {
    const vals = ordered.map((c) => c[s[0]]).filter((x) => x !== null && x !== undefined).map(Number);
    if (vals.length < 2) continue;
    const startValue = program && program.metric === s[0] && program.start_value !== null ? Number(program.start_value) : vals[0];
    const now = avg(vals.slice(-3));
    const delta = now - startValue;
    const fmt = (x) => `${num(x, s[3])}${s[2].startsWith('/') ? '' : ' '}${s[2]}`; // « 3,3/5 » mais « 74,2 kg »
    rows.push({ key: s[0], label: s[1], from: fmt(startValue), to: fmt(now), delta: `${delta > 0 ? '+' : ''}${num(delta, s[3])}` });
  }
  const sleeps = ordered.map((c) => c.sleep).filter(Boolean);
  if (sleeps.length >= 2) {
    const nowScore = avg(sleeps.slice(-3).map((x) => SLEEP_SCORE[x]));
    const label = nowScore >= 2.5 ? 'bon' : nowScore >= 1.5 ? 'moyen' : 'faible';
    const better = nowScore > SLEEP_SCORE[sleeps[0]] ? 'mieux' : nowScore < SLEEP_SCORE[sleeps[0]] ? 'moins bien' : 'pareil';
    rows.push({ key: 'sleep', label: 'Sommeil', from: SLEEP[sleeps[0]].toLowerCase(), to: label, delta: better });
  }
  return (
    <section className="card compare-card fade-up" aria-labelledby="compare-title">
      <p className="eyebrow">Départ et aujourd’hui</p>
      <h2 id="compare-title">Ce qui a changé</h2>
      {rows.length ? (
        <ul className="compare-list">
          {rows.map((r) => (
            <li key={r.key}>
              <div className="grow"><strong>{r.label}</strong><span className="muted small">{r.from} → {r.to}</span></div>
              <span className="dash-chip compare-delta">{r.delta}</span>
            </li>
          ))}
        </ul>
      ) : <p className="muted">La comparaison apparaît dès votre deuxième check-in.</p>}
      <p className="muted small compare-note">Départ : votre premier relevé{program ? ' (ou la valeur de départ de votre programme)' : ''}. Aujourd’hui : moyenne de vos 3 derniers relevés.</p>
    </section>
  );
}

export default function Suivi() {
  const state = useLoad('/me/checkins');
  const [tab, setTab] = useState('weight');
  const [period, setPeriod] = useState('all');
  return (
    <div className="page progress-page">
      <PageHeader title="Ma progression" subtitle="Vos relevés, votre tendance et votre régularité"
        actions={<div className="row-actions"><Button icon="camera" size="sm" variant="secondary" onClick={() => navigate('/app/journal')}>Journal des repas</Button><Button icon="plus" size="sm" onClick={() => navigate('/app/checkin')}>Faire mon check-in</Button></div>} />
      <Async state={state}>
        {({ checkins, program, streak, today }) => {
          if (!checkins.length) {
            return (
              <div className="stack">
                <Empty icon="chart" title="Aucun relevé pour l’instant">Faites votre premier check-in : votre courbe, votre tendance et votre régularité apparaîtront ici.</Empty>
                <HabitsCard />
              </div>
            );
          }
          const since = period === 'all' ? null : addDays(today, -parseInt(period, 10));
          const ordered = checkins.slice().reverse().filter((c) => !since || c.local_date >= since);
          const available = SERIES.filter(([k]) => checkins.some((c) => c[k] !== null));
          const active = available.find(([k]) => k === tab) || available[0];
          const isGoal = program && active && program.metric === active[0];
          const target = isGoal ? Number(program.target_value) : null;
          const startV = isGoal && program.start_value !== null ? Number(program.start_value) : null;
          const milestones = isGoal && startV !== null && target !== null
            ? [25, 50, 75].map((p) => ({ value: startV + ((target - startV) * p) / 100, label: `${p} %` }))
            : [];
          const values = active ? ordered.map((c) => c[active[0]]).filter((x) => x !== null && x !== undefined).map(Number) : [];
          const msg = active ? trendMessage(values, active, isGoal && startV !== null && target !== null ? target < startV : null) : null;
          return (
            <div className="stack">
              <div className="progress-controls">
                {available.length ? <Tabs tabs={available.map(([k, l]) => [k, l])} value={active[0]} onChange={setTab} /> : null}
                <Pills label="Période" options={PERIODS} value={period} onChange={(v) => setPeriod(v || 'all')} />
              </div>
              <div className="dash-grid">
                <section className="card fade-up" aria-labelledby="evo-title">
                  {active ? (
                    <>
                      <div className="dash-row-head">
                        <h2 id="evo-title">Évolution · {active[1].toLowerCase()}</h2>
                        <span className="chart-legend"><span><i className="lg-trend" />Tendance (moyenne de 3 relevés)</span><span><i className="lg-raw" />Mesures</span>{target !== null ? <span><i className="lg-target" />Objectif</span> : null}</span>
                      </div>
                      {values.length ? (
                        <LineChart points={ordered.map((c) => ({ x: c.created_at, y: c[active[0]] === null ? null : Number(c[active[0]]) }))}
                          target={target} unit={active[2]} label={active[1]} trend milestones={milestones} height={280} />
                      ) : <p className="muted">Aucun relevé sur cette période.</p>}
                      {msg ? <Notice icon="chart" tone={msg.tone}>{msg.text}</Notice> : null}
                    </>
                  ) : <p className="muted">Vos check-ins ne contiennent pas encore de mesure chiffrée.</p>}
                </section>
                <Comparison checkins={checkins} program={program} />
              </div>
              <Regularity checkins={checkins} program={program} streak={streak} today={today} />
              <div className="dash-grid">
                <HabitsCard />
                <Card title="Historique des relevés" pad={false}>
                  <ul className="list">
                    {checkins.slice(0, 12).map((c) => (
                      <li key={c.id} className="list-row">
                        <span className="list-icon"><Icon name="calendar" size={18} /></span>
                        <div className="grow">
                          <strong>{fmtDate(c.created_at)}</strong>
                          <p className="muted small">
                            {[c.weight !== null && `${num(c.weight)} kg`, c.waist !== null && `${num(c.waist)} cm`, c.energy && `énergie ${c.energy}/5`, c.sleep && `sommeil ${SLEEP[c.sleep].toLowerCase()}`, c.glucose !== null && `glycémie ${num(c.glucose, 2)} g/L`].filter(Boolean).join(' · ')}
                          </p>
                          {c.review_note ? <p className="review-note"><Icon name="message" size={14} /> {c.review_note}</p> : null}
                        </div>
                        {c.photo ? <img className="thumb" src={`/api/files/${c.photo}`} alt="Photo jointe au check-in" loading="lazy" /> : null}
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            </div>
          );
        }}
      </Async>
    </div>
  );
}

export function Checkin() {
  const dash = useLoad('/me/dashboard');
  const [f, setF] = useState({ weight: '', waist: '', energy: null, sleep: null, glucose: '', bp: '', note: '', photo: null });
  const [done, setDone] = useState(false);
  const toast = useToast();
  const { run, busy } = useSubmit(async () => { await post('/me/checkins', f); setDone(true); });
  const onPhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { setF({ ...f, photo: await compressImage(file) }); } catch (err) { toast(err.message, 'danger'); }
  };
  if (done) {
    return (
      <div className="page center-page">
        <div className="success fade-up">
          <span className="success-icon"><Icon name="check" size={36} /></span>
          <h1>Merci, c'est envoyé !</h1>
          <p className="muted">Annick consulte votre check-in et vous répond si besoin. Rendez-vous la semaine prochaine.</p>
          <Button onClick={() => navigate('/app/suivi')}>Voir mes courbes</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="page">
      <PageHeader title="Check-in de la semaine" subtitle="2 minutes, même si tout n'est pas parfait" back="/app" />
      <Async state={dash}>
        {(d) => {
          const fields = d.checkin_fields || ['weight', 'waist', 'energy', 'sleep'];
          return (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); run(); }}>
              <Card>
                <div className="stack">
                  {fields.includes('weight') ? <Field label="Poids (kg)"><Input inputMode="decimal" placeholder="Ex. 72,3" value={f.weight} onChange={(e) => setF({ ...f, weight: e.target.value })} /></Field> : null}
                  {fields.includes('waist') ? <Field label="Tour de taille (cm)" hint="Mesuré au niveau du nombril"><Input inputMode="decimal" placeholder="Ex. 82" value={f.waist} onChange={(e) => setF({ ...f, waist: e.target.value })} /></Field> : null}
                  {fields.includes('glucose') ? <Field label="Glycémie à jeun (g/L)"><Input inputMode="decimal" placeholder="Ex. 1,05" value={f.glucose} onChange={(e) => setF({ ...f, glucose: e.target.value })} /></Field> : null}
                  {fields.includes('bp') ? <Field label="Tension"><Input placeholder="Ex. 12/8" value={f.bp} onChange={(e) => setF({ ...f, bp: e.target.value })} /></Field> : null}
                  {fields.includes('energy') ? <div className="field"><span className="label">Énergie cette semaine</span><Scale value={f.energy} onChange={(v) => setF({ ...f, energy: v })} /></div> : null}
                  {fields.includes('sleep') ? <div className="field"><span className="label">Sommeil cette semaine</span><Pills label="Sommeil" options={[['faible', 'Faible'], ['moyen', 'Moyen'], ['bon', 'Bon']]} value={f.sleep} onChange={(v) => setF({ ...f, sleep: v })} /></div> : null}
                </div>
              </Card>
              <Card>
                <div className="stack">
                  <div className="field">
                    <span className="label">Photo d'un repas (facultatif)</span>
                    {f.photo ? (
                      <div className="photo-preview"><img src={f.photo} alt="Aperçu du repas" /><button type="button" className="icon-btn" aria-label="Retirer la photo" onClick={() => setF({ ...f, photo: null })}><Icon name="x" /></button></div>
                    ) : (
                      <label className="upload"><Icon name="camera" /><span>Ajouter une photo</span><input type="file" accept="image/*" capture="environment" onChange={onPhoto} /></label>
                    )}
                  </div>
                  <Field label="Un mot pour Annick (facultatif)"><Textarea placeholder="Comment s'est passée votre semaine ?" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
                </div>
              </Card>
              <Notice icon="alert" tone="warn">En cas de malaise ou de symptôme inquiétant, n'attendez pas le check-in : consultez un médecin.</Notice>
              <Button type="submit" size="lg" loading={busy} icon="send" className="block">Envoyer mon check-in</Button>
            </form>
          );
        }}
      </Async>
    </div>
  );
}
