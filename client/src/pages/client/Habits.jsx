import React, { useState } from 'react';
import { post, put } from '../../lib/api';
import { useLoad, fmtDate } from '../../lib/util';
import { Async, Button, Modal, useSubmit, useToast } from '../../ui/kit';
import { Icon } from '../../ui/icons';

// Habitudes du client : 1 à 3 habitudes choisies par lui (suggérées par son test de vitalité),
// cochées d'un toucher pour aujourd'hui et les 6 jours précédents.

const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

function ChooseHabits({ data, onClose, onDone }) {
  const [codes, setCodes] = useState(data.catalogue.filter((h) => h.chosen).map((h) => h.code));
  const toggle = (code) => setCodes((cur) => (cur.includes(code) ? cur.filter((c) => c !== code) : cur.length < data.max ? [...cur, code] : cur));
  const { run, busy } = useSubmit(async () => { await put('/me/habits', { codes }); onDone(); }, { success: 'Habitudes enregistrées' });
  // Les habitudes suggérées par le test d'abord
  const list = [...data.catalogue].sort((a, b) => (b.why ? 1 : 0) - (a.why ? 1 : 0));
  return (
    <Modal title="Choisir mes habitudes" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button icon="check" loading={busy} onClick={() => run()}>Enregistrer</Button></>}>
      <div className="stack">
        <p className="muted">Choisissez {data.max} habitudes au plus : mieux vaut peu, mais tenues. {codes.length} sur {data.max}.</p>
        <div className="habit-choices">
          {list.map((h) => {
            const on = codes.includes(h.code);
            const disabled = !on && codes.length >= data.max;
            return (
              <label key={h.code} className={`habit-choice${on ? ' on' : ''}${disabled ? ' is-disabled' : ''}`}>
                <input type="checkbox" checked={on} disabled={disabled} onChange={() => toggle(h.code)} />
                <span className="grow"><strong>{h.label}</strong>{h.why ? <span className="habit-why">{h.why}</span> : null}</span>
              </label>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

export default function HabitsCard({ title = 'Mes habitudes de la semaine' }) {
  const state = useLoad('/me/habits');
  const [choosing, setChoosing] = useState(false);
  const [busyKey, setBusyKey] = useState(null);
  const toast = useToast();

  // Coche immédiate à l'écran, annulée si le serveur refuse
  const toggle = async (habit, d) => {
    const key = `${habit.id}|${d.day}`;
    if (busyKey) return;
    setBusyKey(key);
    const flip = (done) => state.setData((cur) => ({ ...cur, habits: cur.habits.map((h) => (h.id !== habit.id ? h : {
      ...h, days: h.days.map((x) => (x.day === d.day ? { ...x, done } : x)), count: h.count + (done ? 1 : -1),
    })) }));
    flip(!d.done);
    try { await post(`/me/habits/${habit.id}/log`, { day: d.day, done: !d.done }); }
    catch (e) { flip(d.done); toast(e.message, 'danger'); }
    finally { setBusyKey(null); }
  };

  return (
    <section className="card habits-card" aria-labelledby="habits-title">
      <div className="dash-row-head">
        <div><p className="eyebrow">Au quotidien</p><h2 id="habits-title">{title}</h2></div>
        {state.data && state.data.habits.length ? <Button variant="ghost" size="sm" icon="edit" onClick={() => setChoosing(true)}>Modifier</Button> : null}
      </div>
      <Async state={state}>
        {(d) => (d.habits.length ? (
          <ul className="habits">
            {d.habits.map((h) => (
              <li key={h.id}>
                <div className="habit-name"><strong>{h.label}</strong><span className="muted small">{h.count} jour{h.count > 1 ? 's' : ''} cette semaine</span></div>
                <div className="habit-days" role="group" aria-label={h.label}>
                  {h.days.map((day, i) => {
                    const label = `${fmtDate(day.day, { weekday: 'long', day: 'numeric' })} : ${day.done ? 'fait' : day.future ? 'à venir' : 'pas fait'}`;
                    return (
                      <button key={day.day} type="button" aria-pressed={day.done} aria-label={label} title={label}
                        className={`habit-day${day.done ? ' is-done' : ''}${day.day === d.today ? ' is-today' : ''}`}
                        disabled={!day.editable || busyKey === `${h.id}|${day.day}`} onClick={() => toggle(h, day)}>
                        {day.done ? <Icon name="check" size={14} /> : DAY_LETTERS[i]}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="dash-empty habits-empty">
            <Icon name="check" size={22} />
            <div className="grow">
              <p><strong>Choisissez 1 à 3 habitudes simples</strong> à cocher chaque jour{d.catalogue.some((h) => h.why) ? ', selon les axes de votre test de vitalité' : ''}.</p>
              <Button size="sm" icon="plus" onClick={() => setChoosing(true)}>Choisir mes habitudes</Button>
            </div>
          </div>
        ))}
      </Async>
      {choosing && state.data ? <ChooseHabits data={state.data} onClose={() => setChoosing(false)} onDone={() => { setChoosing(false); state.reload(); }} /> : null}
    </section>
  );
}
