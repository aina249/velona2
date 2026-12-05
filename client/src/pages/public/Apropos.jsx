import React from "react";
import { ButtonLink } from "../../ui/kit";
import PublicHeader from "./PublicHeader";
import PublicFooter from "./PublicFooter";
import { whatsappLink, usePublicContact } from "../../lib/publicContact";
import "./Apropos.css";

const PILLARS = [
  {
    title: "La science",
    description:
      "Des conseils fondés sur les connaissances actuelles en nutrition, sans régime à la mode.",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 3h6" />
        <path d="M10 3v6.2l-4.8 7.6A2.8 2.8 0 0 0 7.6 21h8.8a2.8 2.8 0 0 0 2.4-4.2L14 9.2V3" />
        <path d="M8 16h8" />
      </svg>
    ),
  },
  {
    title: "Le local",
    description:
      "La cuisine d'ici et les produits du marché, pour des menus faciles à suivre au quotidien.",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 21V10" />
        <path d="M12 13c-4.4 0-7-2.7-7-7 4.4 0 7 2.7 7 7Z" />
        <path d="M12 17c4.4 0 7-2.7 7-7-4.4 0-7 2.7-7 7Z" />
      </svg>
    ),
  },
  {
    title: "L'humain",
    description:
      "Un suivi chaque semaine, une écoute réelle et des ajustements à votre rythme.",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20.8 4.8a5.3 5.3 0 0 0-7.5 0L12 6.1l-1.3-1.3a5.3 5.3 0 0 0-7.5 7.5L12 21l8.8-8.7a5.3 5.3 0 0 0 0-7.5Z" />
      </svg>
    ),
  },
];

/** Étapes du parcours d'Annick. Une étape dont l'année ou le titre est encore
 * entre crochets n'est pas affichée : remplacez les crochets par les vraies
 * informations (validées par Annick) pour la publier.
 */
const JOURNEY = [
  {
    year: "[Année]",
    title: "[Formation en nutrition — établissement]",
    description: "",
  },
  {
    year: "[Année]",
    title: "[Expérience professionnelle]",
    description: "",
  },
  {
    year: "2026",
    title: "Création de Vélona à Antananarivo",
    description:
      "Un accompagnement nutritionnel pensé pour le quotidien et les produits d'ici.",
  },
];

const isPlaceholder = (text) => /\[[^\]]*\]/.test(text);
const PUBLISHED_JOURNEY = JOURNEY.filter(
  (item) => !isPlaceholder(item.year) && !isPlaceholder(item.title)
);

export default function Apropos() {
  usePublicContact(); // réaffiche les liens WhatsApp quand les coordonnées arrivent
  return (
    <div className="vac-home vac-about-page">
      <PublicHeader activePath="/a-propos" />

      <main>
        <section className="about-intro">
          <div className="vac-container about-intro-inner">
            <div className="about-intro-copy">
              <p className="about-kicker">À propos</p>
              <h1 className="vac-h1">Annick Tchuidjang</h1>
              <p className="about-role">
                Nutritionniste, fondatrice de Vélona
              </p>
              <blockquote className="about-quote">
                « Je crois qu&apos;on peut bien manger avec ce qu&apos;on trouve au
                marché, sans se priver et sans se compliquer la vie. Mon rôle,
                c&apos;est de vous montrer comment, et de rester à vos côtés jusqu&apos;au
                résultat. »
              </blockquote>
              <a
                className="btn btn-primary"
                href={whatsappLink(
                  "Bonjour Vélona, je souhaite échanger avec Annick au sujet d'un bilan nutritionnel."
                )}
                target="_blank"
                rel="noreferrer"
              >
                Parler avec Annick
              </a>
            </div>

            <div className="about-intro-image">
              <div aria-hidden="true" />
              <img width="465" height="980"
                src="/assets/b6e44ca90dfa7a2c0b07f1af5853d642.jpg"
                alt="Annick Tchuidjang, nutritionniste, fondatrice de Vélona"
                fetchPriority="high"
                decoding="async"
              />
            </div>
          </div>
        </section>

        <section className="about-purpose">
          <div className="vac-container">
            <div className="about-purpose-copy fade-up">
              <p className="about-kicker">Pourquoi Vélona ?</p>
              <p className="about-word">velona</p>
              <p className="about-word-meaning">
                en malgache : <strong>vivant, en vie</strong>
              </p>
              <p>
                C&apos;est ce que nous souhaitons à chacun : se sentir pleinement
                vivant, plein d&apos;énergie, grâce à une alimentation qui lui
                ressemble.
              </p>
            </div>
          </div>
        </section>

        <section className="about-pillars">
          <div className="vac-container">
            <div className="about-section-heading">
              <p className="about-kicker">Notre approche</p>
              <h2 className="vac-h2">Trois piliers</h2>
            </div>
            <div className="about-pillars-grid">
              {PILLARS.map((pillar) => (
                <article className="about-pillar fade-up" key={pillar.title}>
                  <span className="about-pillar-icon">{pillar.icon}</span>
                  <h3>{pillar.title}</h3>
                  <p>{pillar.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="about-journey">
          <div className="vac-container about-journey-inner about-journey-inner--solo">
            <div className="about-timeline">
              <p className="about-kicker">Son histoire</p>
              <h2 className="vac-h2">Parcours</h2>
              <ol>
                {PUBLISHED_JOURNEY.map((item) => (
                  <li className="about-timeline-item" key={item.title}>
                    <p className="about-timeline-year">{item.year}</p>
                    <div className="about-timeline-copy">
                      <h3>{item.title}</h3>
                      {item.description ? <p>{item.description}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section className="about-cta">
          <div className="vac-container">
            <div className="about-cta-card">
              <p className="about-kicker">Premier échange</p>
              <h2 className="vac-h2">Envie d&apos;en parler avec Annick ?</h2>
              <p>
                Faites le point sur votre objectif et choisissez le prochain
                pas qui vous convient.
              </p>
              <ButtonLink to="/contact" variant="white">
                Réserver mon bilan
              </ButtonLink>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
