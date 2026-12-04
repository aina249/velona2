import React from 'react';
import { ButtonLink, Empty } from '../../ui/kit';
import PublicHeader from '../public/PublicHeader';
import PublicFooter from '../public/PublicFooter';

// Page introuvable : adresse mal tapée, lien ancien ou supprimé.

/** Dans un espace connecté (client, cockpit) : le menu reste disponible. */
export function InnerNotFound({ home = '/app', homeLabel = 'Retour à l’accueil' }) {
  return (
    <div className="page">
      <Empty icon="search" title="Page introuvable">
        <p>Cette page n’existe pas ou plus. Vérifiez l’adresse, ou revenez à l’accueil.</p>
        <ButtonLink to={home} icon="home">{homeLabel}</ButtonLink>
      </Empty>
    </div>
  );
}

/** Sur le site public. */
export default function NotFound() {
  return (
    <div className="vac-home">
      <PublicHeader />
      <main>
        <section className="contact-hero">
          <div className="vac-container">
            <p className="vac-eyebrow">Erreur 404</p>
            <h1>Page introuvable</h1>
            <p>Cette page n’existe pas ou plus. Vérifiez l’adresse, ou repartez de l’accueil.</p>
          </div>
        </section>
        <section className="legal-body">
          <div className="vac-container not-found-actions">
            <ButtonLink to="/" variant="primary">Retour à l’accueil</ButtonLink>
            <ButtonLink to="/test" variant="outline">Faire le test de vitalité</ButtonLink>
            <ButtonLink to="/contact" variant="ghost">Nous contacter</ButtonLink>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
