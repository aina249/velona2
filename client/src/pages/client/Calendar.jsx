import React, { useState } from 'react';
import { Link } from '../../lib/router';
import { useLoad, fmtDate, fmtTime, addDays, ORDER_STATUS } from '../../lib/util';
import { Async, Button, ButtonLink } from '../../ui/kit';
import { Icon } from '../../ui/icons';

// Calendrier du mois : rendez-vous, livraisons, check-ins, repas notés et habitudes cochées (données réelles),
// avec le détail du jour choisi. onQuestions(appt) : ouvre « Mes questions pour Annick ».

const DOW = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const KIND = { bilan: 'Bilan nutritionnel', suivi: 'Consultation de suivi' };

const shiftMonth = (month, n) => {
  const d = new Date(`${month}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function DayPanel({ day, info, today, onQuestions }) {
  const empty = !info || (!info.appointments.length && !info.deliveries.length && !info.checkin && !info.meals && !info.habits);
  return (
    <section className="card cal-day" aria-live="polite" aria-labelledby="cal-day-title">
      <p className="eyebrow">{day === today ? 'Aujourd’hui' : day < today ? 'Jour passé' : 'À venir'}</p>
      <h2 id="cal-day-title">{capitalize(fmtDate(day, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>
      {empty ? <p className="muted">Rien de prévu ni de noté ce jour-là.</p> : (
        <ul className="cal-events">
          {info.appointments.map((a) => {
            const future = new Date(a.starts_at) > new Date();
            return (
              <li key={`a${a.id}`} className="cal-event is-appt">
                <span className="cal-event-icon"><Icon name={a.format === 'visio' ? 'video' : 'pin'} size={18} /></span>
                <div className="grow">
                  <strong>{fmtTime(a.starts_at)} · {KIND[a.kind]}</strong>
                  <span className="muted small">{a.format === 'visio' ? 'En visio avec Annick' : 'Au cabinet'}{a.status === 'termine' ? ' · réalisé' : a.status === 'absent' ? ' · absence' : ''}</span>
                  {a.client_note && future ? <span className="cal-note">Vos questions : « {a.client_note} »</span> : null}
                  {a.status === 'confirme' && future ? (
                    <div className="row-actions">
                      {a.format === 'visio' ? <ButtonLink to={`/app/visio/${a.id}`} size="sm" icon="video">Rejoindre</ButtonLink> : null}
                      <Button size="sm" variant="secondary" icon="edit" onClick={() => onQuestions(a)}>{a.client_note ? 'Modifier mes questions' : 'Préparer mes questions'}</Button>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
          {info.deliveries.map((o) => (
            <li key={`o${o.id}`} className="cal-event is-delivery">
              <span className="cal-event-icon"><Icon name="bike" size={18} /></span>
              <div className="grow"><strong>Livraison · {o.count} repas</strong><span className="muted small">{(ORDER_STATUS[o.status] || [o.status])[0]}</span></div>
              <Link to="/app/repas" className="link small">Voir</Link>
            </li>
          ))}
          {info.checkin ? (
            <li className="cal-event is-checkin">
              <span className="cal-event-icon"><Icon name="check" size={18} /></span>
              <div className="grow"><strong>Check-in fait</strong></div>
              <Link to="/app/suivi" className="link small">Mes relevés</Link>
            </li>
          ) : null}
          {info.meals ? (
            <li className="cal-event is-meal">
              <span className="cal-event-icon"><Icon name="camera" size={18} /></span>
              <div className="grow"><strong>{info.meals} repas noté{info.meals > 1 ? 's' : ''}</strong></div>
              <Link to="/app/journal" className="link small">Journal</Link>
            </li>
          ) : null}
          {info.habits ? (
            <li className="cal-event is-habit">
              <span className="cal-event-icon"><Icon name="star" size={18} /></span>
              <div className="grow"><strong>{info.habits} habitude{info.habits > 1 ? 's' : ''} cochée{info.habits > 1 ? 's' : ''}</strong></div>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}

export default function AgendaCalendar({ month: initialMonth, onQuestions, refreshKey = 0 }) {
  const [month, setMonth] = useState(initialMonth || null);
  const state = useLoad(`/me/calendar${month ? `?month=${month}` : ''}`, [refreshKey]);
  const [selected, setSelected] = useState(null);
  return (
    <Async state={state}>
      {(d) => {
        const cells = [];
        for (let day = d.from; day <= d.to; day = addDays(day, 1)) cells.push(day);
        const inMonth = (day) => day >= d.first && day <= d.last;
        const firstEvent = Object.keys(d.days).filter(inMonth).sort()[0];
        const sel = selected && selected >= d.from && selected <= d.to ? selected : (inMonth(d.today) ? d.today : firstEvent || d.first);
        const go = (n) => { setMonth(shiftMonth(d.month, n)); setSelected(null); };
        return (
          <div className="dash-grid cal-wrap">
            <section className="card cal-card" aria-labelledby="cal-title">
              <div className="cal-head">
                <Button variant="secondary" size="sm" aria-label="Mois précédent" onClick={() => go(-1)}><Icon name="back" size={18} /></Button>
                <h2 id="cal-title">{capitalize(fmtDate(d.first, { month: 'long', year: 'numeric' }))}</h2>
                <Button variant="secondary" size="sm" aria-label="Mois suivant" onClick={() => go(1)}><Icon name="chevron" size={18} /></Button>
              </div>
              <div className="cal-grid cal-dow" aria-hidden="true">{DOW.map((x) => <span key={x}>{x}</span>)}</div>
              <div className="cal-grid">
                {cells.map((day) => {
                  const info = d.days[day];
                  const dots = info ? [
                    info.appointments.length ? 'appt' : null, info.deliveries.length ? 'delivery' : null,
                    info.checkin ? 'checkin' : null, info.meals ? 'meal' : null,
                  ].filter(Boolean) : [];
                  const label = `${fmtDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}${dots.length ? ` : ${[
                    info.appointments.length ? 'rendez-vous' : null, info.deliveries.length ? 'livraison' : null, info.checkin ? 'check-in' : null, info.meals ? `${info.meals} repas noté(s)` : null,
                  ].filter(Boolean).join(', ')}` : ''}`;
                  return (
                    <button key={day} type="button" aria-label={label} aria-pressed={day === sel}
                      className={`cal-cell${inMonth(day) ? '' : ' is-out'}${day === d.today ? ' is-today' : ''}${day === sel ? ' is-selected' : ''}`}
                      onClick={() => setSelected(day)}>
                      <span className="cal-n">{Number(day.slice(8))}</span>
                      <span className="cal-dots">{dots.map((t) => <i key={t} className={`cal-dot is-${t}`} />)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="cal-legend">
                <span><i className="cal-dot is-appt" />Rendez-vous</span><span><i className="cal-dot is-delivery" />Livraison</span>
                <span><i className="cal-dot is-checkin" />Check-in</span><span><i className="cal-dot is-meal" />Repas notés</span>
              </div>
            </section>
            <DayPanel day={sel} info={d.days[sel]} today={d.today} onQuestions={onQuestions} />
          </div>
        );
      }}
    </Async>
  );
}
