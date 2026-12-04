import React from 'react';
import { Link, useRoute, matchPath } from '../../lib/router';
import { useLoad, fmtDate } from '../../lib/util';
import { Async, Badge, Card, Empty, PageHeader } from '../../ui/kit';
import { Icon } from '../../ui/icons';

export const TIP_CATEGORIES = {
  alimentation: 'Alimentation', hydratation: 'Hydratation', habitudes: 'Habitudes', recettes: 'Recettes', sante: 'Santé',
};

// Texte brut : un paragraphe par bloc séparé d'une ligne vide (aucun HTML interprété)
export function TipBody({ text }) {
  return (
    <div className="tip-body">
      {String(text || '').split(/\n\s*\n/).map((p, i) => <p key={i}>{p.trim()}</p>)}
    </div>
  );
}

export function TipList({ tips }) {
  return (
    <ul className="list">
      {tips.map((t) => (
        <li key={t.id}>
          <Link to={`/app/conseils/${t.id}`} className="list-row link-row">
            <span className="list-icon"><Icon name="leaf" size={18} /></span>
            <div className="grow">
              <strong>{t.title}</strong>
              {t.summary ? <p className="muted small">{t.summary}</p> : null}
            </div>
            <Icon name="chevron" size={18} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function TipPage({ id }) {
  const state = useLoad(`/me/tips/${id}`);
  return (
    <div className="page">
      <PageHeader title="Fiche conseil" back="/app/conseils" />
      <Async state={state}>
        {(t) => (
          <Card>
            <article className="tip-article">
              <Badge tone="info">{TIP_CATEGORIES[t.category] || t.category}</Badge>
              <h1>{t.title}</h1>
              {t.summary ? <p className="tip-summary">{t.summary}</p> : null}
              <TipBody text={t.body} />
              <p className="muted small">Publiée le {fmtDate(t.published_at)} · Conseils en nutrition et hygiène de vie, ne remplace pas un avis médical.</p>
            </article>
          </Card>
        )}
      </Async>
    </div>
  );
}

export default function Conseils() {
  const { path } = useRoute();
  const m = matchPath('/app/conseils/:id', path);
  const state = useLoad(m ? null : '/me/tips');
  if (m) return <TipPage id={m.id} />;
  return (
    <div className="page">
      <PageHeader title="Conseils d'Annick" subtitle="Des repères simples pour votre quotidien" back="/app" />
      <Async state={state}>
        {({ tips }) => (tips.length ? (
          <Card pad={false}><TipList tips={tips} /></Card>
        ) : <Empty icon="leaf" title="Aucune fiche pour le moment">Annick publie ici des conseils pratiques : revenez bientôt.</Empty>)}
      </Async>
    </div>
  );
}
