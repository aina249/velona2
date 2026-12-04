import React, { useEffect, useState } from 'react';
import { useAuth } from '../../lib/auth';
import { Link } from '../../lib/router';
import { useLoad, todayStr, mondayOf, addDays, fmtShort, num, DAYS, slotLabel } from '../../lib/util';
import { Button, Empty, Loading, Notice, PageHeader } from '../../ui/kit';
import { Icon } from '../../ui/icons';
import RepasTabs from './RepasTabs';

// Liste de courses de la semaine : ingrédients des repas du menu d'Annick que le client prépare lui-même
// (les repas livrés sont exclus), rangés par rayon. Les cases cochées et la dernière liste sont gardées
// sur l'appareil : la liste reste lisible au marché, même sans connexion.

const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* stockage indisponible */ } };

export default function Courses() {
  const { user } = useAuth();
  const [week, setWeek] = useState(mondayOf(todayStr()));
  const state = useLoad(`/me/shopping?week=${week}`);
  const listKey = `velona-courses-liste-${user.id}-${week}`;
  const checkKey = `velona-courses-coches-${user.id}-${week}`;
  const [checked, setChecked] = useState(() => read(checkKey) || []);
  useEffect(() => { setChecked(read(checkKey) || []); }, [checkKey]);
  // Dernière liste chargée : gardée pour la consulter hors connexion
  useEffect(() => { if (state.data) write(listKey, state.data); }, [state.data, listKey]);
  const offline = !state.data && state.error ? read(listKey) : null;
  const d = state.data || offline;

  const toggle = (id) => {
    const next = checked.includes(id) ? checked.filter((x) => x !== id) : [...checked, id];
    setChecked(next);
    write(checkKey, next);
  };
  const reset = () => { setChecked([]); write(checkKey, []); };

  const total = d ? d.groups.reduce((s, g) => s + g.items.length, 0) : 0;
  const done = d ? d.groups.reduce((s, g) => s + g.items.filter((it) => checked.includes(`${it.name}|${it.unit}`)).length, 0) : 0;

  return (
    <div className="page courses-page">
      <PageHeader title="Mes repas" subtitle="Liste de courses pour les repas que vous préparez vous-même" />
      <RepasTabs />
      <div className="week-nav">
        <button type="button" className="icon-btn" aria-label="Semaine précédente" onClick={() => setWeek(addDays(week, -7))}><Icon name="back" /></button>
        <strong>Semaine du {fmtShort(week)} au {fmtShort(addDays(week, 6))}</strong>
        <button type="button" className="icon-btn" aria-label="Semaine suivante" onClick={() => setWeek(addDays(week, 7))}><Icon name="chevron" /></button>
      </div>
      {!d && state.loading ? <Loading /> : null}
      {!d && state.error ? <Notice tone="warn">Connexion impossible et aucune liste enregistrée pour cette semaine sur cet appareil.</Notice> : null}
      {d ? (
        !d.has_menu ? <Empty icon="cart" title="Pas de menu cette semaine">La liste de courses se calcule à partir des menus préparés par Annick.</Empty>
          : !total ? (
            <Empty icon="bike" title="Rien à acheter cette semaine">{d.delivered_count ? 'Tous les repas de votre menu sont livrés par Vélona.' : 'Les plats de votre menu n’ont pas encore d’ingrédients renseignés.'}</Empty>
          ) : (
            <div className="dash-grid">
              <section className="card courses-card" aria-labelledby="courses-title">
                <div className="dash-row-head">
                  <div><p className="eyebrow">{done} sur {total} dans le panier</p><h2 id="courses-title">Ma liste de courses</h2></div>
                  <div className="row-actions no-print">
                    {done ? <Button variant="ghost" size="sm" onClick={reset}>Tout décocher</Button> : null}
                    <Button variant="secondary" size="sm" icon="print" onClick={() => window.print()}>Imprimer</Button>
                  </div>
                </div>
                {offline ? <Notice tone="info">Hors connexion : dernière liste enregistrée sur cet appareil.</Notice> : null}
                <div className="mini-bar courses-bar" aria-hidden="true"><span style={{ width: `${Math.round((done / total) * 100)}%` }} /></div>
                {d.groups.map((g) => (
                  <fieldset key={g.name} className="courses-group">
                    <legend>{g.name}</legend>
                    {g.items.map((it) => {
                      const id = `${it.name}|${it.unit}`;
                      const on = checked.includes(id);
                      return (
                        <label key={id} className={`courses-item${on ? ' is-done' : ''}`}>
                          <input type="checkbox" checked={on} onChange={() => toggle(id)} />
                          <span className="grow">{it.name.charAt(0).toUpperCase() + it.name.slice(1)}</span>
                          <span className="courses-qty">{it.qty ? `${num(it.qty)} ${it.unit}`.trim() : ''}</span>
                        </label>
                      );
                    })}
                  </fieldset>
                ))}
                <p className="muted small">Quantités pour une personne, calculées d’après les ingrédients des plats d’Annick. Rangement par rayon automatique.</p>
              </section>
              <section className="card courses-meals" aria-labelledby="courses-meals-title">
                <h2 id="courses-meals-title">Pour ces repas</h2>
                <ul className="list">
                  {d.meals.map((m, i) => (
                    <li key={i} className="list-row">
                      <span className={`meal-slot slot-${m.slot}`}>{DAYS[m.day].slice(0, 3)}. · {slotLabel(m.slot)}</span>
                      <span className="grow">{m.name}</span>
                    </li>
                  ))}
                </ul>
                {d.delivered_count ? <p className="muted small"><Icon name="bike" size={14} /> {d.delivered_count} repas livré{d.delivered_count > 1 ? 's' : ''} par Vélona, non comptés.</p> : null}
                <Link to="/app/menus" className="link">Voir les menus de la semaine</Link>
              </section>
            </div>
          )
      ) : null}
    </div>
  );
}
