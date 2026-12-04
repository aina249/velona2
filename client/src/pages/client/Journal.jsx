import React, { useState } from 'react';
import { api, post, compressImage } from '../../lib/api';
import { useLoad, todayStr, addDays, fmtDate, SLOTS } from '../../lib/util';
import { Async, Button, Card, Field, PageHeader, Pills, Textarea, useSubmit, useToast, Notice } from '../../ui/kit';
import { Icon } from '../../ui/icons';
import { usePublicContact } from '../../lib/publicContact';
import MealJournal from '../shared/MealJournal';
import RepasTabs from './RepasTabs';

// Créneau proposé par défaut selon l'heure
function slotNow() {
  const h = new Date().getHours();
  return h < 10 ? 'petit-dejeuner' : h < 15 ? 'dejeuner' : h < 18 ? 'collation' : 'diner';
}

// 7 derniers jours : Aujourd'hui, Hier, puis le nom du jour
function dayOptions() {
  const today = todayStr();
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(today, -i);
    const label = i === 0 ? "Aujourd'hui" : i === 1 ? 'Hier' : fmtDate(d, { weekday: 'short', day: 'numeric' });
    return [d, label];
  });
}

const EMPTY = () => ({ eaten_on: todayStr(), slot: slotNow(), photo: null, note: '' });

export default function Journal() {
  const state = useLoad('/me/meal-logs');
  const cabinet = usePublicContact();
  const toast = useToast();
  const [f, setF] = useState(EMPTY);
  const practitioner = (cabinet.practitioner || 'Annick').split(' ')[0];

  const add = useSubmit(async () => {
    const row = await post('/me/meal-logs', f);
    state.setData((d) => ({ ...d, logs: [row, ...d.logs] }));
    setF({ ...EMPTY(), eaten_on: f.eaten_on });
  }, { success: 'Repas ajouté à votre journal' });
  const remove = useSubmit(async (log) => {
    await api('DELETE', `/me/meal-logs/${log.id}`);
    state.setData((d) => ({ ...d, logs: d.logs.filter((x) => x.id !== log.id) }));
  }, { success: 'Repas supprimé' });

  const onPhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { setF((x) => ({ ...x, photo: null })); const photo = await compressImage(file); setF((x) => ({ ...x, photo })); } catch (err) { toast(err.message, 'danger'); }
  };

  return (
    <div className="page">
      <PageHeader title="Mes repas" subtitle={`Journal : photographiez ou décrivez ce que vous mangez, ${practitioner} vous conseille.`} />
      <RepasTabs />
      <div className="stack">
        <form onSubmit={(e) => { e.preventDefault(); add.run(); }}>
          <Card title="Ajouter un repas">
            <div className="stack">
              <div className="field"><span className="label">Jour</span>
                <Pills label="Jour" options={dayOptions()} value={f.eaten_on} onChange={(v) => setF({ ...f, eaten_on: v || todayStr() })} /></div>
              <div className="field"><span className="label">Repas</span>
                <Pills label="Repas" options={SLOTS.map((s) => [s.key, s.label])} value={f.slot} onChange={(v) => setF({ ...f, slot: v || slotNow() })} /></div>
              <div className="field">
                <span className="label">Photo de l'assiette</span>
                {f.photo ? (
                  <div className="photo-preview"><img src={f.photo} alt="Aperçu du repas" /><button type="button" className="icon-btn" aria-label="Retirer la photo" onClick={() => setF({ ...f, photo: null })}><Icon name="x" /></button></div>
                ) : (
                  <label className="upload"><Icon name="camera" /><span>Prendre ou choisir une photo</span><input type="file" accept="image/*" capture="environment" onChange={onPhoto} /></label>
                )}
              </div>
              <Field label="Description (facultatif si vous ajoutez une photo)">
                <Textarea placeholder="Ex. riz, brèdes, poulet grillé ; un verre de jus" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
              </Field>
              <Button type="submit" icon="plus" loading={add.busy} disabled={!f.photo && !f.note.trim()} className="block">Ajouter au journal</Button>
            </div>
          </Card>
        </form>
        <Notice icon="leaf">Pas besoin d'être parfait : notez ce que vous mangez vraiment. Le journal aide {practitioner} à ajuster vos menus et vos conseils.</Notice>
        <Async state={state}>
          {({ logs }) => (
            <MealJournal logs={logs} onDelete={(l) => remove.run(l)} practitioner={practitioner}
              emptyText="Ajoutez votre premier repas : une simple photo suffit." />
          )}
        </Async>
      </div>
    </div>
  );
}
