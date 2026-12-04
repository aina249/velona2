import React from "react";
import { Link } from "../../lib/router";
import { usePublicContact } from "../../lib/publicContact";
import PublicFooter from "./PublicFooter";
import PublicHeader from "./PublicHeader";
import "./Legal.css";

// Pages légales du site. Les coordonnées viennent des Paramètres du cockpit (Paramètres → Cabinet).
// Textes à faire relire par un juriste malgache avant l'ouverture au public (loi n° 2014-038).
const UPDATED = "4 décembre 2026";

export const LEGAL_PAGES = [
  ["/mentions-legales", "Mentions légales"],
  ["/confidentialite", "Confidentialité"],
  ["/conditions", "Conditions d’utilisation"],
];

function LegalLayout({ path, eyebrow, title, intro, children }) {
  return (
    <div className="vac-home vac-legal-page">
      <PublicHeader activePath={path} />
      <main>
        <section className="contact-hero">
          <div className="vac-container">
            <p className="vac-eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            <p>{intro}</p>
          </div>
        </section>
        <section className="legal-body">
          <div className="vac-container legal-container">
            <nav className="legal-nav" aria-label="Informations légales">
              {LEGAL_PAGES.map(([to, label]) => (
                <Link key={to} to={to} className={to === path ? "on" : ""} aria-current={to === path ? "page" : undefined}>{label}</Link>
              ))}
            </nav>
            <article className="legal-text">
              {children}
              <p className="legal-updated">Dernière mise à jour : {UPDATED}.</p>
            </article>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}

function ContactLine({ c }) {
  return (
    <>
      {c.email ? <>par e-mail à <a href={`mailto:${c.email}`}>{c.email}</a></> : null}
      {c.email && c.whatsapp ? " ou " : null}
      {c.whatsapp ? <>par WhatsApp au {c.whatsapp}</> : null}
      {!c.email && !c.whatsapp ? <>depuis la messagerie de votre espace Vélona</> : null}
    </>
  );
}

export function MentionsLegales() {
  const c = usePublicContact();
  return (
    <LegalLayout path="/mentions-legales" eyebrow="Informations légales" title="Mentions légales" intro="Qui édite ce site et comment nous joindre.">
      <h2>Éditeur du site</h2>
      <p>
        Le site et l’application {c.name} sont édités par {c.name}
        {c.practitioner ? <>, cabinet de {c.practitioner} ({c.title})</> : null}
        {c.address ? <>, {c.address}</> : null}, Madagascar.
      </p>
      <p>Directrice de la publication : {c.practitioner || "la praticienne du cabinet"}.</p>
      <p>Contact : <ContactLine c={c} />{c.phone ? <>, téléphone {c.phone}</> : null}.</p>

      <h2>Nature du service</h2>
      <p>
        {c.name} propose un accompagnement en nutrition et en hygiène de vie : bilan, suivi, menus et repas livrés.
        Ces conseils ne constituent ni un diagnostic, ni une prescription, ni un traitement médical,
        et ne remplacent pas l’avis d’un médecin.
      </p>

      <h2>Propriété intellectuelle</h2>
      <p>
        Les textes, photographies, logos et contenus du site appartiennent à {c.name} ou sont utilisés avec
        l’accord de leurs auteurs. Toute reproduction sans autorisation est interdite.
      </p>

      <h2>Données personnelles</h2>
      <p>
        Le traitement de vos données est décrit dans la <Link to="/confidentialite">politique de confidentialité</Link>,
        conformément à la loi n° 2014-038 du 9 janvier 2015 sur la protection des données à caractère personnel.
      </p>
    </LegalLayout>
  );
}

export function Confidentialite() {
  const c = usePublicContact();
  return (
    <LegalLayout path="/confidentialite" eyebrow="Vos données" title="Politique de confidentialité"
      intro="Quelles données nous utilisons, pourquoi, et comment vous en gardez la maîtrise.">
      <h2>Responsable du traitement</h2>
      <p>
        {c.name}{c.practitioner ? <>, représenté par {c.practitioner}</> : null}{c.address ? <>, {c.address}</> : null}.
        Pour toute question sur vos données, écrivez-nous <ContactLine c={c} />.
      </p>

      <h2>Les données que nous utilisons</h2>
      <ul>
        <li><strong>Identité et contact</strong> : nom, prénom, e-mail, téléphone.</li>
        <li><strong>Fiche de renseignements</strong> : date de naissance, situation, habitudes alimentaires, activité, objectifs.</li>
        <li><strong>Données de santé</strong> : antécédents, traitements, allergies, mesures (poids, tour de taille, glycémie, tension…),
          check-ins hebdomadaires, photos que vous choisissez d’envoyer, comptes rendus de consultation.</li>
        <li><strong>Rendez-vous, messages, menus, factures et paiements déclarés.</strong></li>
        <li><strong>Livraison</strong> (si vous choisissez une formule repas) : adresse, quartier, point GPS, instructions.</li>
        <li><strong>Test de vitalité</strong> : vos réponses et, si vous le souhaitez, votre prénom et un contact.</li>
      </ul>

      <h2>Pourquoi</h2>
      <p>
        Uniquement pour organiser et assurer votre accompagnement : préparer le bilan, suivre vos progrès, composer vos menus,
        préparer et livrer vos repas, vous rappeler vos rendez-vous, établir vos factures. Vos données ne sont jamais vendues,
        ni utilisées à des fins publicitaires.
      </p>
      <p>
        Les données de santé ne sont traitées qu’avec votre <strong>consentement exprès</strong>, recueilli à la création du compte
        (la date est enregistrée). Vous pouvez le retirer à tout moment en supprimant votre compte.
      </p>

      <h2>Qui y a accès</h2>
      <ul>
        <li><strong>{c.practitioner || "La praticienne"}</strong> : votre dossier complet.</li>
        <li><strong>L’équipe cuisine et livraison</strong> : seulement ce qui sert aux repas (nom, téléphone, adresse, allergies et
          aliments à éviter, plats commandés). Elle n’a accès ni à vos mesures, ni à vos photos, ni à vos messages.</li>
        <li><strong>Des services techniques</strong>, uniquement pour faire fonctionner l’application :
          Daily (visioconférence, sans aucun enregistrement), le fournisseur d’e-mails, les services de notification de votre
          navigateur (le texte des notifications reste général : aucune donnée de santé), Google Maps (carte du point de livraison)
          et, si vous l’utilisez, la connexion avec Google.</li>
      </ul>

      <h2>Combien de temps</h2>
      <p>
        Tant que votre compte est ouvert. Quand vous le supprimez, vos données de suivi (fiche, mesures, photos, consultations,
        messages, menus, rendez-vous, livraisons) sont effacées immédiatement. Seules les factures sont conservées, avec votre nom,
        pendant la durée exigée par la loi pour la comptabilité.
      </p>

      <h2>Vos droits</h2>
      <ul>
        <li><strong>Accès et portabilité</strong> : Profil → « Télécharger mes données » vous donne un fichier avec tout votre dossier.</li>
        <li><strong>Rectification</strong> : modifiez votre fiche dans Profil, ou demandez-le dans la messagerie.</li>
        <li><strong>Effacement</strong> : Profil → « Supprimer mon compte ».</li>
        <li><strong>Opposition et questions</strong> : écrivez-nous <ContactLine c={c} />.</li>
      </ul>
      <p>
        Si vous estimez que vos droits ne sont pas respectés, vous pouvez saisir la Commission Malagasy de l’Informatique
        et des Libertés (CMIL).
      </p>

      <h2>Sécurité</h2>
      <p>
        Mots de passe chiffrés de façon irréversible, connexion protégée, accès limité selon le rôle de chacun, photos visibles
        seulement par vous et par la praticienne.
      </p>

      <h2>Cookies</h2>
      <p>
        Un seul cookie, indispensable : celui qui vous garde connecté. Aucun cookie publicitaire ni de mesure d’audience.
        Vos préférences d’affichage (mode sombre) restent sur votre appareil. Les polices du site sont chargées depuis Google Fonts.
      </p>
    </LegalLayout>
  );
}

export function Conditions() {
  const c = usePublicContact();
  return (
    <LegalLayout path="/conditions" eyebrow="Règles du service" title="Conditions d’utilisation"
      intro="Ce que vous pouvez attendre de nous, et ce que nous attendons de vous.">
      <h2>Le service</h2>
      <p>
        {c.name} accompagne ses clients en nutrition et hygiène de vie : bilan, programme de 30, 60 ou 90 jours, check-in
        hebdomadaire, menus, messagerie et, en option, repas livrés à Antananarivo.
      </p>
      <p>
        <strong>Ce n’est pas un service médical.</strong> En cas de symptôme, de malaise ou d’urgence, contactez un médecin ou
        les urgences. Ne modifiez jamais un traitement sans l’avis de votre médecin.
      </p>

      <h2>Votre compte</h2>
      <p>
        Le compte est personnel. Vous vous engagez à donner des informations exactes (elles servent à adapter vos conseils et
        vos repas, notamment en cas d’allergie) et à garder votre mot de passe secret.
      </p>

      <h2>Rendez-vous</h2>
      <p>
        Les rendez-vous se réservent en ligne, au cabinet ou en visio. Vous pouvez les déplacer ou les annuler depuis votre
        espace jusqu’au délai indiqué sur la page Rendez-vous ; au-delà, écrivez-nous. Le nombre de rendez-vous à venir
        réservables en ligne est limité, pour que chacun trouve une place.
      </p>

      <h2>Repas livrés</h2>
      <p>
        Vous choisissez une formule depuis votre espace ; elle est validée par {c.practitioner || "la praticienne"} avant la
        première livraison. Vous pouvez ensuite mettre vos livraisons en pause ou arrêter votre formule à tout moment.
        Conservez les repas au réfrigérateur dès réception (au congélateur lorsque l’étiquette l’indique).
      </p>

      <h2>Tarifs et paiement</h2>
      <p>
        Les prestations font l’objet d’une facture disponible dans votre espace. Le règlement se fait par Mobile Money,
        en espèces ou par virement ; indiquez la référence du paiement dans l’application. Le paiement est confirmé
        après vérification.
      </p>

      <h2>Messagerie</h2>
      <p>
        La messagerie sert au suivi : nous répondons sous 24 h les jours ouvrés. Elle n’est pas adaptée aux urgences.
      </p>

      <h2>Fin du service</h2>
      <p>
        Vous pouvez supprimer votre compte à tout moment depuis Profil (après règlement des factures en attente).
        {c.name} peut suspendre un compte en cas d’usage abusif.
      </p>

      <h2>Droit applicable</h2>
      <p>
        Ces conditions relèvent du droit malgache. En cas de désaccord, nous cherchons d’abord une solution amiable :
        écrivez-nous <ContactLine c={c} />.
      </p>
    </LegalLayout>
  );
}
