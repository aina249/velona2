import React, { useState } from 'react';
import { api, post, put } from '../../lib/api';
import { useRoute } from '../../lib/router';
import { useLoad, fmtDateTime, fmtDate, APPT_STATUS } from '../../lib/util';
import { Async, Button, ButtonLink, Card, Empty, Field, Modal, PageHeader, Pills, StatusBadge, Textarea, useSubmit, Notice, askConfirm } from '../../ui/kit';
import { Icon } from '../../ui/icons';
import AgendaCalendar from './Calendar';

const KIND = { bilan: 'Bilan nutritionnel', suivi: 'Consultation de suivi' };
const FORMATS = [['cabinet', 'Au cabinet'], ['visio', 'En visio']];
const icsUrl = (id) => `/api/me/appointments/${id}/calendar.ics`;

// Choix d'un créneau : bande de dates puis horaires du jour (réservation et report)
function SlotPicker({ slots, value, onChange }) {
  const dates = [...new Set(slots.map((s) => s.date))];
  const [date, setDate] = useState(() => (value && slots.find((s) => s.starts_at === value) || {}).date || dates[0]);
  const daySlots = slots.filter((s) => s.date === date);
  return (
    <>
      <div className="field"><span className="label">Date</span>
        <div className="date-strip">
          {dates.map((d) => {
            const dt = new Date(d + 'T12:00:00Z');
            const on = date === d;
            return (
              <button key={d} type="button" className={`date-chip ${on ? 'on' : ''}`} onClick={() => { setDate(d); onChange(null); }} aria-pressed={on}>
                <span>{dt.toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'UTC' })}</span>
                <strong>{dt.getUTCDate()}</strong>
                <span>{dt.toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' })}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="field"><span className="label">Horaire</span>
        <div className="time-grid">
          {daySlots.map((s) => (
            <button key={s.starts_at} type="button" className={`time-chip ${value === s.starts_at ? 'on' : ''}`} aria-pressed={value === s.starts_at} onClick={() => onChange(s.starts_at)}>{s.time.replace(':', 'h')}</button>
          ))}
        </div>
      </div>
    </>
  );
}

function RescheduleModal({ appt, slots, onClose, onDone }) {
  const [startsAt, setStartsAt] = useState(null);
  const [format, setFormat] = useState(appt.format);
  const { run, busy } = useSubmit(async () => {
    onDone(await post(`/me/appointments/${appt.id}/reschedule`, { starts_at: startsAt, format }));
  }, { success: 'Rendez-vous déplacé' });
  const last = appt.reschedules_left === 1;
  return (
    <Modal title="Déplacer le rendez-vous" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Retour</Button><Button icon="calendar" loading={busy} disabled={!startsAt} onClick={() => run()}>Confirmer le nouvel horaire</Button></>}>
      <div className="stack">
        <p className="muted">Actuellement : <strong>{fmtDateTime(appt.starts_at)}</strong> · {KIND[appt.kind]}</p>
        <div className="field"><span className="label">Format</span>
          <Pills label="Format" options={FORMATS} value={format} onChange={(v) => setFormat(v || appt.format)} /></div>
        {slots.length ? <SlotPicker slots={slots} value={startsAt} onChange={setStartsAt} />
          : <Empty icon="calendar" title="Aucun autre créneau disponible">Écrivez à Annick dans Messages pour trouver un horaire.</Empty>}
        {last ? <Notice tone="warn">C'est le dernier report possible en ligne pour ce rendez-vous.</Notice> : null}
      </div>
    </Modal>
  );
}

// Questions préparées pour Annick (note du rendez-vous, qu'elle voit dans son agenda avant la consultation)
function QuestionsModal({ appt, onClose, onDone }) {
  const [note, setNote] = useState(appt.client_note || '');
  const { run, busy } = useSubmit(async () => { await put(`/me/appointments/${appt.id}/note`, { note }); onDone(); }, { success: 'Questions enregistrées' });
  return (
    <Modal title="Mes questions pour Annick" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button icon="check" loading={busy} onClick={() => run()}>Enregistrer</Button></>}>
      <div className="stack">
        <p className="muted">{KIND[appt.kind]} · {fmtDateTime(appt.starts_at)}</p>
        <Field label="Vos questions et vos ressentis">
          <Textarea rows={6} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="Ex. Comment garder mon énergie les jours de réunion ? Puis-je remplacer le riz du soir ?" />
        </Field>
        <p className="muted small">Annick les lit avant le rendez-vous. Elle voit aussi votre dernier check-in et votre journal des repas.</p>
      </div>
    </Modal>
  );
}

export default function Rdv() {
  const { query } = useRoute();
  const state = useLoad('/me/appointments');
  const [f, setF] = useState({ kind: 'bilan', format: 'cabinet', starts_at: null, note: '' });
  const [booked, setBooked] = useState(null);
  const [moving, setMoving] = useState(null);
  const [asking, setAsking] = useState(null); // rendez-vous dont on prépare les questions
  const [calKey, setCalKey] = useState(0); // recharge le calendrier après une modification
  const refresh = () => { state.reload(); setCalKey((k) => k + 1); };
  const book = useSubmit(async () => {
    const a = await post('/me/appointments', { starts_at: f.starts_at, format: f.format, kind: f.kind, note: f.note });
    setBooked(a); setF({ ...f, starts_at: null, note: '' }); refresh();
  });
  const cancel = useSubmit(async (id) => { await post(`/me/appointments/${id}/cancel`); refresh(); }, { success: 'Rendez-vous annulé' });

  return (
    <div className="page">
      <PageHeader title="Mon agenda" subtitle="Rendez-vous, livraisons et suivi, jour par jour" />
      {query.bienvenue ? <Notice icon="heart"><strong>Bienvenue chez Vélona !</strong> Réservez votre bilan : c'est le point de départ de votre programme.</Notice> : null}
      <AgendaCalendar onQuestions={setAsking} refreshKey={calKey} />
      <Async state={state}>
        {({ appointments, slots, rules }) => {
          const upcoming = appointments.filter((a) => a.status === 'confirme' && new Date(a.starts_at) > new Date()).reverse();
          const past = appointments.filter((a) => !upcoming.includes(a));
          return (
            <div className="stack">
              {booked ? (
                <Card className="success-card fade-up">
                  <span className="success-icon"><Icon name="check" size={30} /></span>
                  <h2>Rendez-vous confirmé</h2>
                  <p>{fmtDateTime(booked.starts_at)} · {booked.format === 'visio' ? 'en visio, directement depuis votre espace Vélona' : 'au cabinet'}</p>
                  <p className="muted small">Un e-mail de confirmation vous a été envoyé.</p>
                  <div className="row-actions center-actions">
                    <a className="btn btn-secondary" href={icsUrl(booked.id)} download><Icon name="calendar" size={18} /> Ajouter à mon agenda</a>
                    <Button variant="ghost" onClick={() => setBooked(null)}>Fermer</Button>
                  </div>
                </Card>
              ) : null}

              <div className="dash-grid agenda-cols">
              <div className="stack">
              {upcoming.length ? (
                <Card title="Mes prochains rendez-vous" pad={false}>
                  <ul className="list">
                    {upcoming.map((a) => (
                      <li key={a.id} className="list-row appt-row">
                        <span className="list-icon"><Icon name={a.format === 'visio' ? 'video' : 'pin'} size={18} /></span>
                        <div className="grow">
                          <strong>{fmtDateTime(a.starts_at)}</strong>
                          <p className="muted small">{KIND[a.kind]} · {a.format === 'visio' ? 'visio (salle ouverte 15 min avant)' : 'cabinet'}</p>
                          {a.rescheduled_from ? <p className="muted small">Déplacé · initialement le {fmtDateTime(a.rescheduled_from)}</p> : null}
                          {a.client_note ? <p className="cal-note">Vos questions : « {a.client_note} »</p> : null}
                          <a className="link small appt-ics" href={icsUrl(a.id)} download><Icon name="calendar" size={14} /> Ajouter à mon agenda</a>
                          {!a.can_cancel ? <p className="appt-hint">Moins de {rules.change_notice_hours} h avant : pour toute modification, écrivez à Annick.</p>
                            : !a.can_reschedule ? <p className="appt-hint">Déjà déplacé{rules.max_reschedules > 1 ? ` ${rules.max_reschedules} fois` : ''} : pour un autre horaire, écrivez à Annick.</p> : null}
                        </div>
                        <div className="row-actions">
                          {a.format === 'visio' ? <ButtonLink to={`/app/visio/${a.id}`} size="sm" icon="video">Rejoindre</ButtonLink> : null}
                          <Button variant="secondary" size="sm" icon="edit" onClick={() => setAsking(a)}>{a.client_note ? 'Mes questions' : 'Préparer mes questions'}</Button>
                          {a.can_reschedule ? <Button variant="secondary" size="sm" onClick={() => setMoving(a)}>Déplacer</Button> : null}
                          {a.can_cancel ? <Button variant="ghost" size="sm" loading={cancel.busy} onClick={async () => { if (await askConfirm({ title: 'Annuler ce rendez-vous ?', message: 'Annick sera prévenue et le créneau sera libéré. Vous pourrez en réserver un autre.', confirmLabel: 'Annuler le rendez-vous', cancelLabel: 'Garder', danger: true })) cancel.run(a.id); }}>Annuler</Button> : null}
                          {!a.can_cancel ? <ButtonLink to="/app/messages" variant="ghost" size="sm" icon="message">Écrire</ButtonLink> : null}                        </div>
                      </li>
                    ))}
                  </ul>
                  <p className="muted small card-foot">Vous pouvez déplacer ou annuler un rendez-vous jusqu'à {rules.change_notice_hours} h avant.</p>
                </Card>
              ) : null}

              {rules.max_upcoming && upcoming.length >= rules.max_upcoming ? (
                <Card title="Réserver un créneau">
                  <Notice icon="calendar">Vous avez déjà {upcoming.length} rendez-vous à venir. Vous pouvez en déplacer un ci-dessus, ou <ButtonLink to="/app/messages" variant="ghost" size="sm" icon="message">écrire à Annick</ButtonLink> pour en ajouter un autre.</Notice>
                </Card>
              ) : <Card title="Réserver un créneau">
                <div className="stack">
                  <div className="field"><span className="label">Type de rendez-vous</span>
                    <Pills label="Type" options={[['bilan', 'Bilan (60 min)'], ['suivi', 'Suivi']]} value={f.kind} onChange={(v) => setF({ ...f, kind: v || 'bilan' })} /></div>
                  <div className="field"><span className="label">Format</span>
                    <Pills label="Format" options={FORMATS} value={f.format} onChange={(v) => setF({ ...f, format: v || 'cabinet' })} /></div>
                  {slots.length ? (
                    <>
                      <SlotPicker slots={slots} value={f.starts_at} onChange={(v) => setF((x) => ({ ...x, starts_at: v }))} />
                      <Field label="Un mot pour Annick (facultatif)"><Textarea placeholder="Votre objectif, vos questions…" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
                      <Button size="lg" icon="calendar" disabled={!f.starts_at} loading={book.busy} onClick={() => book.run()} className="block">Confirmer le rendez-vous</Button>
                    </>
                  ) : <Empty icon="calendar" title="Aucun créneau disponible pour le moment">Écrivez à Annick dans Messages pour trouver un horaire.</Empty>}
                </div>
              </Card>}

              </div>
              <div className="stack">
              <WaitlistCard noSlots={!slots.length} />

              {past.length ? (
                <Card title="Historique" pad={false}>
                  <ul className="list">
                    {past.slice(0, 10).map((a) => (
                      <li key={a.id} className="list-row">
                        <div className="grow"><strong>{fmtDate(a.starts_at)}</strong><p className="muted small">{a.kind === 'bilan' ? 'Bilan' : 'Suivi'}</p></div>
                        <StatusBadge map={APPT_STATUS} value={a.status} />
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}
              </div>
              </div>
              {moving ? <RescheduleModal appt={moving} slots={slots} onClose={() => setMoving(null)} onDone={() => { setMoving(null); refresh(); }} /> : null}
              {asking ? <QuestionsModal appt={asking} onClose={() => setAsking(null)} onDone={() => { setAsking(null); refresh(); }} /> : null}
            </div>
          );
        }}
      </Async>
    </div>
  );
}

// Liste d'attente : le client est prévenu (notification + e-mail) dès qu'un créneau se libère
function WaitlistCard({ noSlots }) {
  const state = useLoad('/me/waitlist');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ kind: 'suivi', format: '', note: '' });
  const join = useSubmit(async () => {
    const out = await post('/me/waitlist', { ...f, format: f.format || null });
    state.setData(out); setOpen(false);
  }, { success: "Vous serez prévenu(e) dès qu'un créneau se libère" });
  const leave = useSubmit(async () => { state.setData(await api('DELETE', '/me/waitlist')); }, { success: "Vous avez quitté la liste d'attente" });
  if (!state.data) return null;
  const entry = state.data.entry;
  if (entry) {
    return (
      <Notice icon="bell" title="Vous êtes sur la liste d'attente">
        <p>Dès qu'un créneau se libère, vous recevez une notification et un e-mail : réservez-le vite, premier arrivé, premier servi.{entry.note ? ` Vos disponibilités : « ${entry.note} ».` : ''}</p>
        <Button variant="ghost" size="sm" loading={leave.busy} onClick={() => leave.run()}>Quitter la liste d'attente</Button>
      </Notice>
    );
  }
  if (!open) {
    return (
      <p className={noSlots ? '' : 'muted small center'}>
        {noSlots ? 'Aucun créneau disponible ? ' : 'Aucun horaire ne vous convient ? '}
        <button type="button" className="link" onClick={() => setOpen(true)}>Être prévenu(e) quand un créneau se libère</button>
      </p>
    );
  }
  return (
    <Card title="Liste d'attente">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); join.run(); }}>
        <div className="field"><span className="label">Type de rendez-vous</span>
          <Pills label="Type" options={[['bilan', 'Bilan'], ['suivi', 'Suivi']]} value={f.kind} onChange={(v) => setF({ ...f, kind: v || 'suivi' })} /></div>
        <div className="field"><span className="label">Format</span>
          <Pills label="Format" options={[['', 'Peu importe'], ...FORMATS]} value={f.format} onChange={(v) => setF({ ...f, format: v || '' })} /></div>
        <Field label="Vos disponibilités (facultatif)"><Textarea placeholder="Ex. plutôt le matin, ou le samedi" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        <div className="row-actions">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
          <Button type="submit" icon="bell" loading={join.busy}>M'inscrire sur la liste</Button>
        </div>
      </form>
    </Card>
  );
}
