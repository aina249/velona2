import React, { useEffect, useState } from 'react';
import { post, put } from '../../lib/api';
import { useLoad, todayStr, mondayOf, addDays, fmtShort, fmtDay, DAYS, SLOTS, FORMULA_LABELS, FORMULA_DESC, ORDER_STATUS, mga, slotLabel } from '../../lib/util';
import { Async, Button, Card, Empty, Field, Input, Modal, PageHeader, Pills, StatusBadge, Textarea, useSubmit, useToast, Notice, Badge, askConfirm } from '../../ui/kit';
import { Icon } from '../../ui/icons';
import { MapFrame, parseCoords, hasCoords, coordsText, directionsUrl, getPosition, geoErrorMessage, farFromTana } from '../../ui/map';
import { Link } from '../../lib/router';
import RepasTabs from './RepasTabs';

export function MenuWeek({ items, day, setDay }) {
  const byDay = items.filter((i) => i.day === day).sort((a, b) => SLOTS.findIndex((s) => s.key === a.slot) - SLOTS.findIndex((s) => s.key === b.slot));
  return (
    <>
      <div className="day-tabs" role="tablist">
        {DAYS.map((d, i) => (
          <button key={d} type="button" role="tab" aria-selected={day === i} className={`day-tab ${day === i ? 'on' : ''}`} onClick={() => setDay(i)}>
            {d.slice(0, 3)}{items.some((x) => x.day === i) ? <span className="dot" /> : null}
          </button>
        ))}
      </div>
      {byDay.length ? (
        <div className="stack">
          {byDay.map((i, k) => (
            <article key={k} className="meal-card fade-up" style={{ animationDelay: `${k * 60}ms` }}>
              {i.meal && i.meal.photo ? <img className="meal-card-photo" src={`/api/files/${i.meal.photo}`} alt={`Photo : ${i.meal.name}`} loading="lazy" /> : null}
              <span className={`meal-slot slot-${i.slot}`}>{slotLabel(i.slot)}</span>
              <h3>{i.meal ? i.meal.name : 'Plat à définir'}</h3>
              {i.meal && i.meal.description ? <p className="muted">{i.meal.description}</p> : null}
              {i.meal && i.meal.tags && i.meal.tags.length ? <div className="tags">{i.meal.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div> : null}
            </article>
          ))}
        </div>
      ) : <Empty icon="menu" title="Rien de prévu ce jour" />}
    </>
  );
}

// Semaine entière en grille (ordinateur, tablette) : créneaux en lignes, jours en colonnes.
// Repères : repas livré par Vélona, repas déjà noté dans le journal, jour en cours.
function WeekGrid({ items, week, today, delivered, logged }) {
  const slots = SLOTS.filter((s) => items.some((i) => i.slot === s.key));
  const at = (day, slot) => items.find((i) => i.day === day && i.slot === slot);
  const isDelivered = new Set(delivered || []);
  const isLogged = new Set(logged || []);
  return (
    <div className="menu-grid-wrap">
      <table className="menu-grid">
        <caption className="sr-only">Menus de la semaine du {fmtShort(week)}</caption>
        <thead>
          <tr>
            <td />
            {DAYS.map((d, i) => {
              const date = addDays(week, i);
              return <th key={d} scope="col" className={date === today ? 'is-today' : ''}>{d.slice(0, 3)}. {Number(date.slice(8))}{date === today ? <span className="menu-today">aujourd’hui</span> : null}</th>;
            })}
          </tr>
        </thead>
        <tbody>
          {slots.map((s) => (
            <tr key={s.key}>
              <th scope="row"><span className={`meal-slot slot-${s.key}`}>{s.label}</span></th>
              {DAYS.map((d, i) => {
                const it = at(i, s.key);
                const key = `${i}|${s.key}`;
                const date = addDays(week, i);
                return (
                  <td key={d} className={`${date === today ? 'is-today' : ''}${it ? '' : ' is-empty'}`}>
                    {it ? (
                      <>
                        {it.meal && it.meal.photo ? <img className="menu-grid-photo" src={`/api/files/${it.meal.photo}`} alt="" loading="lazy" /> : null}
                        <strong>{it.meal ? it.meal.name : 'Plat à définir'}</strong>
                        <span className="menu-marks">
                          {isDelivered.has(key) ? <span className="menu-mark is-delivered" title="Livré par Vélona"><Icon name="bike" size={14} /><span className="sr-only">Livré par Vélona</span></span> : null}
                          {isLogged.has(key) ? <span className="menu-mark is-logged" title="Noté dans le journal"><Icon name="check" size={14} /><span className="sr-only">Noté dans le journal</span></span> : null}
                        </span>
                      </>
                    ) : <span className="muted small">—</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Menus() {
  const [week, setWeek] = useState(mondayOf(todayStr()));
  const today = (new Date(todayStr() + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const [day, setDay] = useState(week === mondayOf(todayStr()) ? today : 0);
  const state = useLoad('/me/menu?week=' + week);
  return (
    <div className="page menus-page">
      <PageHeader title="Mes repas" subtitle="Menus préparés par Annick selon votre programme" />
      <RepasTabs />
      <div className="week-nav">
        <button type="button" className="icon-btn" aria-label="Semaine précédente" onClick={() => setWeek(addDays(week, -7))}><Icon name="back" /></button>
        <strong>Semaine du {fmtShort(week)} au {fmtShort(addDays(week, 6))}</strong>
        <button type="button" className="icon-btn" aria-label="Semaine suivante" onClick={() => setWeek(addDays(week, 7))}><Icon name="chevron" /></button>
      </div>
      <Async state={state}>
        {(d) => (d.items.length ? (
          <div className="stack">
            {d.note ? <Notice icon="message"><strong>Le mot d'Annick :</strong> {d.note}</Notice> : null}
            <div className="menu-legend">
              <span><span className="menu-mark is-delivered"><Icon name="bike" size={14} /></span>Livré par Vélona</span>
              <span><span className="menu-mark is-logged"><Icon name="check" size={14} /></span>Noté dans le journal</span>
            </div>
            <WeekGrid items={d.items} week={week} today={d.today} delivered={d.delivered} logged={d.logged} />
            <div className="menu-day-wrap"><MenuWeek items={d.items} day={day} setDay={setDay} /></div>
            <div className="row-actions">
              <a className="btn btn-secondary" href={`/api/me/menu/pdf?week=${week}`} download><Icon name="download" size={18} /> Télécharger la semaine en PDF</a>
              <Link to="/app/courses" className="btn btn-ghost"><Icon name="cart" size={18} /> Ma liste de courses</Link>
            </div>
          </div>
        ) : <Empty icon="menu" title="Pas encore de menu cette semaine">Annick prépare vos menus après votre bilan. Ils apparaîtront ici.</Empty>)}
      </Async>
    </div>
  );
}

const SUBSCRIPTION_STATUS = { demande: ['En attente de validation', 'info'], actif: ['Active', 'ok'], pause: ['En pause', 'warn'], arrete: ['Arrêtée', 'muted'] };
const SAVED_MESSAGE = {
  demande: 'Demande envoyée à Annick',
  actif: 'Votre formule est enregistrée',
  pause: 'Livraisons mises en pause',
  arrete: 'Formule arrêtée',
};

export function Repas() {
  const state = useLoad('/me/meals');
  const [f, setF] = useState(null);
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(null); // livraison en cours de notation
  const toast = useToast();
  const { run, busy } = useSubmit(async (status) => {
    const out = await put('/me/meals', { ...f, status: status || 'actif' });
    state.setData((d) => ({ ...d, subscription: out }));
    setEditing(false);
    toast(SAVED_MESSAGE[out.status] || 'Votre formule est enregistrée');
  });
  // Sauter / rétablir une livraison précise
  const skip = useSubmit(async (order, action) => {
    const out = await post(`/me/meals/orders/${order.id}/${action}`);
    state.setData((d) => ({ ...d, orders: d.orders.map((o) => (o.id === out.id ? { ...o, ...out } : o)) }));
    toast(action === 'skip' ? 'Livraison sautée' : 'Livraison rétablie');
  });

  useEffect(() => {
    if (state.data && !f) {
      const s = state.data.subscription;
      setF(s ? { formula: s.formula, delivery_days: s.delivery_days, address: s.address, quartier: s.quartier, instructions: s.instructions, delivery_lat: s.delivery_lat, delivery_lng: s.delivery_lng }
        : { formula: 'equilibre', delivery_days: state.data.delivery.days.length ? state.data.delivery.days : ['lundi', 'jeudi'], address: '', quartier: '', instructions: '', delivery_lat: null, delivery_lng: null });
      setEditing(!s);
    }
  }, [state.data]);

  return (
    <div className="page">
      <PageHeader title="Mes repas" subtitle="Repas livrés : formule, livraisons et avis" />
      <RepasTabs />
      <Async state={state}>
        {(d) => {
          if (!f) return null;
          const s = d.subscription;
          const days = d.delivery.days.length ? d.delivery.days : ['lundi', 'jeudi'];
          const upcoming = d.orders.filter((o) => o.delivery_date >= todayStr());
          return (
            <div className="stack">
              {s && !editing ? (
                <Card title="Ma formule" action={<Button variant="ghost" size="sm" icon="edit" onClick={() => setEditing(true)}>Modifier</Button>}>
                  <div className="formula-current">
                    <div><p className="formula-name">{FORMULA_LABELS[s.formula]}</p><p className="muted">{FORMULA_DESC[s.formula]}</p></div>
                    <StatusBadge map={SUBSCRIPTION_STATUS} value={s.status} />
                  </div>
                  {s.status === 'demande' ? (
                    <Notice icon="clock" tone="info">Annick a reçu votre demande. Elle la valide, puis vous envoie la facture : vos livraisons commencent ensuite. Vous pouvez encore modifier votre choix.</Notice>
                  ) : null}
                  <p className="muted small"><Icon name="pin" size={14} /> {s.address}, {s.quartier} · livraison le {s.delivery_days.join(' et ')}</p>
                  {hasCoords(s) ? (
                    <div className="stack">
                      <MapFrame lat={s.delivery_lat} lng={s.delivery_lng} height={200} />
                      <p className="muted small">Point GPS : {coordsText(s)} · <a href={directionsUrl(s)} target="_blank" rel="noopener noreferrer">Vérifier sur Google Maps</a></p>
                    </div>
                  ) : <Notice icon="pin" tone="warn">Ajoutez le point GPS exact de livraison pour que le livreur vous trouve sans détour. <button type="button" className="link" onClick={() => setEditing(true)}>Ajouter</button></Notice>}
                  <div className="row-actions">
                    {s.status === 'actif' ? <Button variant="secondary" size="sm" loading={busy} onClick={() => run('pause')}>Mettre en pause</Button>
                      : s.status === 'demande' ? <Button variant="ghost" size="sm" loading={busy} onClick={async () => { if (await askConfirm({ title: 'Annuler votre demande ?', message: 'Votre demande de formule repas sera retirée. Vous pourrez en refaire une plus tard.', confirmLabel: 'Annuler ma demande', cancelLabel: 'Garder', danger: true })) run('arrete'); }}>Annuler ma demande</Button>
                      : <Button size="sm" loading={busy} onClick={() => run('actif')}>{s.status === 'pause' ? 'Reprendre les livraisons' : 'Redemander cette formule'}</Button>}
                  </div>
                </Card>
              ) : (
                <form className="stack" onSubmit={(e) => { e.preventDefault(); run(); }}>
                  <div className="formulas">
                    {Object.entries(FORMULA_LABELS).map(([k, l]) => (
                      <button key={k} type="button" className={`formula ${f.formula === k ? 'on' : ''}`} onClick={() => setF({ ...f, formula: k })} aria-pressed={f.formula === k}>
                        <span className="formula-name">{l}</span>
                        <span className="muted small">{FORMULA_DESC[k]}</span>
                        <span className="formula-price">{d.prices[k] ? `${mga(d.prices[k])} / semaine` : 'Prix selon votre programme'}</span>
                      </button>
                    ))}
                  </div>
                  <Card>
                    <div className="stack">
                      <div className="field"><span className="label">Jours de livraison</span><Pills multiple label="Jours de livraison" options={days.map((x) => [x, x[0].toUpperCase() + x.slice(1)])} value={f.delivery_days} onChange={(v) => setF({ ...f, delivery_days: v })} /></div>
                      <Field label="Adresse de livraison"><Input required placeholder="Lot, rue, repère" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
                      <Field label="Quartier"><Input required list="quartiers" placeholder="Ex. Ivandry" value={f.quartier} onChange={(e) => setF({ ...f, quartier: e.target.value })} /></Field>
                      <datalist id="quartiers">{(d.delivery.quartiers || []).map((q) => <option key={q} value={q} />)}</datalist>
                      <GpsField f={f} setF={setF} />
                      <Field label="Instructions pour le livreur (facultatif)"><Textarea placeholder="Portail vert, appeler en arrivant…" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>
                    </div>
                  </Card>
                  <Notice icon="leaf">Annick valide votre formule et vous envoie la facture avant la première livraison. Vos menus sont préparés selon votre programme et vos allergies.</Notice>
                  <div className="row-actions">
                    {s ? <Button variant="ghost" onClick={() => setEditing(false)}>Annuler</Button> : null}
                    <Button type="submit" loading={busy} icon="check">{s && ['actif', 'pause'].includes(s.status) && s.formula === f.formula ? 'Enregistrer' : 'Envoyer ma demande'}</Button>
                  </div>
                </form>
              )}
              {upcoming.length ? (
                <Card title="Prochaines livraisons" pad={false}>
                  <ul className="list">
                    {upcoming.map((o) => (
                      <li key={o.id} className="list-row">
                        <span className="list-icon"><Icon name="truck" size={18} /></span>
                        <div className="grow">
                          <strong>{fmtDay(o.delivery_date)}</strong>
                          <p className="muted small">{o.status === 'saute' ? `${o.items.length} repas · ne sera pas livrée` : `${o.items.length} repas`}</p>
                          {o.can_skip || o.can_restore ? <p className="muted small">Modifiable jusqu'au {fmtShort(o.skip_deadline)}</p> : null}
                        </div>
                        <StatusBadge map={ORDER_STATUS} value={o.status} />
                        {o.can_skip ? <Button variant="ghost" size="sm" loading={skip.busy} onClick={async () => { if (await askConfirm({ title: `Sauter la livraison du ${fmtDay(o.delivery_date)} ?`, message: 'Vous ne recevrez pas les repas de cette livraison. Annick et la cuisine seront prévenues.', confirmLabel: 'Sauter la livraison', cancelLabel: 'Garder' })) skip.run(o, 'skip'); }}>Sauter</Button> : null}
                        {o.can_restore ? <Button variant="secondary" size="sm" loading={skip.busy} onClick={() => skip.run(o, 'restore')}>Rétablir</Button> : null}
                      </li>
                    ))}
                  </ul>
                  <p className="muted small card-foot">Absent un jour ? Sautez une livraison jusqu'à l'avant-veille, sans mettre toute la formule en pause.</p>
                </Card>
              ) : s ? <p className="muted center">Vos prochaines livraisons apparaîtront ici dès que vos menus de la semaine sont prêts.</p> : null}
              {d.orders.some((o) => o.can_rate) ? (
                <Card title="Livraisons reçues" pad={false}>
                  <ul className="list">
                    {d.orders.filter((o) => o.can_rate).reverse().map((o) => (
                      <li key={o.id} className="list-row">
                        <span className="list-icon"><Icon name="star" size={18} /></span>
                        <div className="grow">
                          <strong>{fmtDay(o.delivery_date)}</strong>
                          <p className="muted small">{o.ratings.length ? `${o.ratings.length} plat${o.ratings.length > 1 ? 's' : ''} noté${o.ratings.length > 1 ? 's' : ''}` : 'Comment étaient vos plats ?'}</p>
                        </div>
                        <Button variant={o.ratings.length ? 'ghost' : 'secondary'} size="sm" icon="star" onClick={() => setRating(o)}>{o.ratings.length ? 'Modifier' : 'Noter'}</Button>
                      </li>
                    ))}
                  </ul>
                  <p className="muted small card-foot">Vos notes aident Annick et la cuisine à améliorer les plats.</p>
                </Card>
              ) : null}
            </div>
          );
        }}
      </Async>
      {rating ? <RatingModal order={rating} onClose={() => setRating(null)}
        onDone={(ratings) => { state.setData((d) => ({ ...d, orders: d.orders.map((o) => (o.id === rating.id ? { ...o, ratings } : o)) })); setRating(null); }} /> : null}
    </div>
  );
}

// Point GPS exact de livraison : position actuelle du téléphone, ou coordonnées / lien Google Maps collés
function GpsField({ f, setF }) {
  const has = f.delivery_lat != null && f.delivery_lng != null;
  const [text, setText] = useState(has ? `${f.delivery_lat}, ${f.delivery_lng}` : '');
  const [msg, setMsg] = useState(null);
  const [locating, setLocating] = useState(false);
  const apply = (c) => { setF((cur) => ({ ...cur, delivery_lat: c ? c.lat : null, delivery_lng: c ? c.lng : null })); };

  const onText = (value) => {
    setText(value);
    if (!value.trim()) { apply(null); setMsg(null); return; }
    const c = parseCoords(value);
    if (c) { apply(c); setMsg(farFromTana(c) ? 'Ce point est loin d’Antananarivo : vérifiez les coordonnées avant d’enregistrer.' : null); }
    else if (/goo\.gl|maps\.app/i.test(value)) setMsg('Lien court non lisible : dans Google Maps, appuyez longuement sur le lieu et copiez les coordonnées affichées (ex. -18.8792, 47.5079).');
    else setMsg('Format attendu : latitude, longitude (ex. -18.8792, 47.5079) ou un lien Google Maps.');
  };

  // Haute précision (GPS du téléphone), puis repli sur le Wi-Fi / réseau (ordinateur) : voir getPosition
  const locate = () => {
    setLocating(true); setMsg(null);
    getPosition().then((c) => {
      apply(c); setText(`${c.lat}, ${c.lng}`);
      if (farFromTana(c)) setMsg('Cette position est loin d’Antananarivo : votre appareil s’est probablement localisé par son adresse Internet (ordinateur, VPN). Vérifiez la carte, ou collez les coordonnées exactes depuis Google Maps.');
      else if (c.accuracy > 100) setMsg(`Position approximative (± ${c.accuracy} m). Vérifiez le repère sur la carte : déplacez-le si besoin en collant les coordonnées exactes.`);
    }, (err) => setMsg(geoErrorMessage(err)))
      .finally(() => setLocating(false));
  };

  return (
    <div className="field">
      <span className="label">Point GPS exact de livraison (recommandé)</span>
      <p className="muted small">Sur place ? Utilisez votre position. Sinon, dans Google Maps, appuyez longuement sur le lieu de livraison et collez ici les coordonnées ou le lien.</p>
      <div className="row-actions">
        <Button type="button" variant="secondary" size="sm" icon="pin" loading={locating} onClick={locate}>Utiliser ma position actuelle</Button>
        {has ? <Button type="button" variant="ghost" size="sm" onClick={() => { onText(''); }}>Retirer le point</Button> : null}
      </div>
      <Input aria-label="Coordonnées GPS" inputMode="text" placeholder="-18.8792, 47.5079 ou lien Google Maps" value={text} onChange={(e) => onText(e.target.value)} />
      {msg ? <p className="small text-danger" role="status">{msg}</p> : null}
      {has ? <MapFrame lat={f.delivery_lat} lng={f.delivery_lng} title="Aperçu du point de livraison" height={220} /> : null}
    </div>
  );
}

// Note de 1 à 5 étoiles par plat livré, avec un avis facultatif
function Stars({ value, onChange, label }) {
  return (
    <div className="stars" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} sur 5`}
          className={`star ${value >= n ? 'on' : ''}`} onClick={() => onChange(n)}>★</button>
      ))}
    </div>
  );
}

function RatingModal({ order, onClose, onDone }) {
  // Un plat peut revenir plusieurs fois dans une livraison : on le note une seule fois
  const meals = [...new Map(order.items.filter((i) => i.meal_id).map((i) => [i.meal_id, i.name])).entries()];
  const [notes, setNotes] = useState(() => Object.fromEntries(meals.map(([id]) => {
    const r = order.ratings.find((x) => x.meal_id === id);
    return [id, { rating: r ? r.rating : 0, comment: r && r.comment ? r.comment : '' }];
  })));
  const { run, busy } = useSubmit(async () => {
    const ratings = Object.entries(notes).filter(([, n]) => n.rating).map(([meal_id, n]) => ({ meal_id: Number(meal_id), rating: n.rating, comment: n.comment }));
    const out = await post(`/me/meals/orders/${order.id}/ratings`, { ratings });
    onDone(out.ratings);
  }, { success: 'Merci pour votre avis !' });
  const rated = Object.values(notes).some((n) => n.rating);
  return (
    <Modal title={`Livraison du ${fmtDay(order.delivery_date)}`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button icon="check" loading={busy} disabled={!rated} onClick={() => run()}>Envoyer mes notes</Button></>}>
      <div className="stack">
        {meals.length ? meals.map(([id, name]) => (
          <div key={id} className="rating-row">
            <strong>{name}</strong>
            <Stars label={`Note pour ${name}`} value={notes[id].rating} onChange={(n) => setNotes({ ...notes, [id]: { ...notes[id], rating: n } })} />
            {notes[id].rating ? <Input aria-label={`Avis sur ${name} (facultatif)`} placeholder="Un mot ? (facultatif)" value={notes[id].comment}
              onChange={(e) => setNotes({ ...notes, [id]: { ...notes[id], comment: e.target.value } })} /> : null}
          </div>
        )) : <p className="muted">Aucun plat à noter dans cette livraison.</p>}
      </div>
    </Modal>
  );
}
