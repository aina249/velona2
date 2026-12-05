import React, { useState } from 'react';
import { api, post, put } from '../../lib/api';
import { useLoad, fmtDate } from '../../lib/util';
import { Async, Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Pills, Textarea, useSubmit, Notice, askConfirm } from '../../ui/kit';
import { Icon } from '../../ui/icons';
import { TIP_CATEGORIES, TipBody } from '../client/Conseils';

const NEW_TIP = { title: '', summary: '', body: '', category: 'alimentation', published: false };

export default function Tips() {
  const state = useLoad('/admin/tips');
  const [edit, setEdit] = useState(null);
  return (
    <div className="page">
      <PageHeader title="Fiches conseils" subtitle="Courts articles lus par vos clients dans leur espace" actions={<Button icon="plus" onClick={() => setEdit(NEW_TIP)}>Nouvelle fiche</Button>} />
      <Notice icon="leaf">À la première publication, vos clients reçoivent une notification. Restez sur des conseils généraux d'hygiène de vie : aucun diagnostic ni traitement.</Notice>
      <Async state={state}>
        {({ tips }) => (tips.length ? (
          <Card pad={false}>
            <ul className="list">
              {tips.map((t) => (
                <li key={t.id}>
                  <button type="button" className="list-row link-row" onClick={() => setEdit(t)}>
                    <span className="list-icon"><Icon name="leaf" size={18} /></span>
                    <div className="grow">
                      <strong>{t.title}</strong>
                      <p className="muted small">{TIP_CATEGORIES[t.category]} · {t.published ? `publiée le ${fmtDate(t.published_at)}` : `brouillon modifié le ${fmtDate(t.updated_at)}`}</p>
                    </div>
                    <Badge tone={t.published ? 'ok' : 'muted'}>{t.published ? 'Publiée' : 'Brouillon'}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        ) : <Empty icon="leaf" title="Aucune fiche">Rédigez votre première fiche : hydratation, assiette équilibrée, collations…</Empty>)}
      </Async>
      {edit ? <TipModal tip={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); state.reload(); }} /> : null}
    </div>
  );
}

function TipModal({ tip, onClose, onDone }) {
  const [f, setF] = useState({ ...NEW_TIP, ...tip, summary: tip.summary || '' });
  const [preview, setPreview] = useState(false);
  const save = useSubmit(async (published) => {
    const body = { ...f, published };
    if (tip.id) await put(`/admin/tips/${tip.id}`, body); else await post('/admin/tips', body);
    onDone();
  }, { success: 'Fiche enregistrée' });
  const remove = useSubmit(async () => { await api('DELETE', `/admin/tips/${tip.id}`); onDone(); }, { success: 'Fiche supprimée' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal wide title={tip.id ? 'Modifier la fiche' : 'Nouvelle fiche'} onClose={onClose}
      footer={<>
        {tip.id ? <Button variant="ghost" loading={remove.busy} onClick={async () => { if (await askConfirm({ title: 'Supprimer cette fiche ?', message: `« ${f.title || 'Sans titre'} » ne sera plus visible par les clients. Cette action est définitive.`, confirmLabel: 'Supprimer', danger: true })) remove.run(); }}>Supprimer</Button> : null}
        <span className="grow" />
        <Button variant="ghost" onClick={() => setPreview(!preview)}>{preview ? 'Modifier' : 'Aperçu'}</Button>
        <Button variant="secondary" loading={save.busy} onClick={() => save.run(false)}>{f.published ? 'Dépublier' : 'Enregistrer le brouillon'}</Button>
        <Button icon="check" loading={save.busy} onClick={() => save.run(true)}>{f.published ? 'Enregistrer' : 'Publier'}</Button>
      </>}>
      {preview ? (
        <article className="tip-article">
          <Badge tone="info">{TIP_CATEGORIES[f.category]}</Badge>
          <h1>{f.title || 'Titre de la fiche'}</h1>
          {f.summary ? <p className="tip-summary">{f.summary}</p> : null}
          <TipBody text={f.body} />
        </article>
      ) : (
        <div className="stack">
          <Field label="Titre"><Input value={f.title} onChange={set('title')} placeholder="Ex. Bien s'hydrater au quotidien" /></Field>
          <div className="field"><span className="label">Catégorie</span>
            <Pills label="Catégorie" options={Object.entries(TIP_CATEGORIES)} value={f.category} onChange={(v) => setF({ ...f, category: v || 'alimentation' })} /></div>
          <Field label="Résumé (une phrase, affichée dans la liste)"><Input value={f.summary} onChange={set('summary')} /></Field>
          <Field label="Texte" hint="Séparez les paragraphes par une ligne vide.">
            <Textarea rows={14} value={f.body} onChange={set('body')} />
          </Field>
        </div>
      )}
    </Modal>
  );
}
