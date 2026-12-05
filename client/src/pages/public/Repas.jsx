import React from "react";
import { ButtonLink } from "../../ui/kit";
import { Icon } from "../../ui/icons";
import { whatsappLink, usePublicContact, usePublicPrices, deliveryDaysText } from "../../lib/publicContact";
import { mga } from "../../lib/util";
import PublicFooter from "./PublicFooter";
import PublicHeader from "./PublicHeader";

const FORMULES = [
  {
    key: "essentiel",
    name: "Essentiel",
    amount: "5 repas par semaine",
    description: "Vos déjeuners de la semaine, pour bien manger au travail.",
  },
  {
    key: "equilibre",
    name: "Équilibre",
    amount: "10 repas par semaine",
    description: "Déjeuners et dîners du lundi au vendredi, pour des résultats durables.",
    featured: true,
  },
  {
    key: "serenite",
    name: "Sérénité",
    amount: "14 repas par semaine",
    description: "Deux repas par jour, toute la semaine. Vous ne pensez plus à rien.",
  },
];

/** Exemples de plats. Les photos sont dans client/static/plats/ (recadrées
 * en 4:3). Sans `photo`, la carte affiche une vignette illustrée.
 */
const MENUS = [
  {
    title: "Poulet au lait de coco",
    description: "Poulet mijoté au lait de coco, poivron, coriandre, riz blanc",
    type: "Déjeuner",
    photo: "/plats/poulet-coco.jpg",
  },
  {
    title: "Poisson en sauce tomate",
    description: "Poisson mijoté à la tomate, ail et herbes fraîches",
    type: "Dîner",
    photo: "/plats/poisson-sauce-tomate.jpg",
  },
  {
    title: "Haricots aux brèdes et poulet grillé",
    description: "Haricots rouges, brèdes, riz blanc, cuisse de poulet grillée",
    type: "Déjeuner",
    photo: "/plats/haricots-bredes-poulet.jpg",
  },
  {
    title: "Viande grillée et manioc",
    description: "Viande grillée aux oignons rouges, manioc cuit à la vapeur",
    type: "Dîner",
    photo: "/plats/viande-grillee-manioc.jpg",
  },
];

export default function Repas() {
  const contact = usePublicContact(); // liens WhatsApp, jours et zone de livraison (Paramètres)
  const days = deliveryDaysText(contact.deliveryDays);
  const prices = usePublicPrices() || {}; // Paramètres → Tarifs ; 0 = prix non publié
  const published = FORMULES.some((f) => prices[f.key] > 0);
  return (
    <div className="vac-home vac-meals-page">
      <PublicHeader activePath="/repas" />

      <main>
        <section className="meals-hero">
          <div className="vac-container meals-hero-inner">
            <div className="meals-hero-copy">
              <p className="vac-eyebrow">Repas livrés</p>
              <h1>Vos repas sains, prêts et livrés chez vous</h1>
              <p>
                Préparés selon votre programme, avec les produits frais du marché
                d&apos;Antananarivo. Vous n&apos;avez plus qu&apos;à réchauffer.
              </p>
              <div className="meals-hero-actions">
                <a
                  className="btn btn-p"
                  href={whatsappLink("Bonjour Vélona, je souhaite choisir ma formule repas.")}
                  target="_blank"
                  rel="noreferrer"
                >
                  Choisir ma formule
                </a>
                <ButtonLink to="/test" variant="outline">Faire mon test de vitalité</ButtonLink>
              </div>
            </div>
            <div className="meals-hero-art">
              <img
                src="/plats/produits-frais.jpg"
                alt="Légumes frais, riz et plats préparés"
                className="meals-hero-photo"
                width="960"
                height="1200"
                fetchPriority="high"
                decoding="async"
              />
              {/* Carte « une semaine de repas » : vraie mise en page (texte net, jours lus dans
                  les Paramètres) à la place d'une capture d'écran figée. Décorative : le même
                  contenu est détaillé plus bas (formules, exemples de plats). */}
              <div className="meals-hero-card" aria-hidden="true">
                <div className="meals-hero-card-head">
                  <span className="meals-hero-card-icon"><Icon name="bike" size={20} /></span>
                  <div>
                    <strong>Votre semaine Équilibre</strong>
                    <span>10 repas · livrés {days || "deux fois par semaine"}</span>
                  </div>
                </div>
                <ul>
                  {MENUS.slice(0, 3).map((dish) => (
                    <li key={dish.title}>
                      <img src={dish.photo} alt="" width="56" height="56" decoding="async" />
                      <div>
                        <span className="meals-hero-card-type">{dish.type}</span>
                        <span className="meals-hero-card-name">{dish.title}</span>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="meals-hero-card-foot"><Icon name="leaf" size={16} /> Produits frais du marché, adaptés à votre programme</p>
              </div>
            </div>
          </div>
        </section>

        <section className="meals-how">
          <div className="vac-container">
            <h2>Comment ça marche</h2>
            <div className="meals-how-line" aria-hidden="true">
              <span className="meals-how-bike"><Icon name="bike" size={29} stroke={2} /></span>
            </div>
            <div className="meals-how-grid">
              <article className="fade-up">
                <p>1</p>
                <h3>Vous choisissez</h3>
                <span>Votre formule et vos jours de livraison, dans l&apos;application.</span>
              </article>
              <article className="fade-up">
                <p>2</p>
                <h3>Annick prépare</h3>
                <span>Des menus adaptés à votre programme, avec les produits du marché.</span>
              </article>
              <article className="fade-up">
                <p>3</p>
                <h3>On vous livre</h3>
                <span>{days.charAt(0).toUpperCase() + days.slice(1)}, chez vous ou au bureau, à {contact.deliveryArea}.</span>
              </article>
            </div>
          </div>
        </section>

        <section className="meals-formulas">
          <div className="vac-container">
            <div className="meals-section-heading">
              <h2>Trois formules au choix</h2>
              <p>{published ? <>Prix par semaine{prices.livraison > 0 ? <>, livraison {mga(prices.livraison)} par passage</> : null}. Votre formule est validée avec Annick avant la première livraison.</> : "Le prix dépend de votre programme et de vos besoins. Il vous est indiqué après le bilan."}</p>
            </div>
            <div className="meals-formulas-grid">
              {FORMULES.map((formule) => (
                <article
                  key={formule.name}
                  className={`meal-formula fade-up${formule.featured ? " meal-formula--featured" : ""}`}
                >
                  <h3>{formule.name}</h3>
                  <p className="meal-formula-amount">{formule.amount}</p>
                  {prices[formule.key] > 0 ? <p className="programme-price meal-formula-price">{mga(prices[formule.key])} <small>/ semaine</small></p> : null}
                  <p>{formule.description}</p>
                  <a
                    href={whatsappLink(`Bonjour Vélona, je souhaite choisir la formule ${formule.name}.`)}
                    target="_blank"
                    rel="noreferrer"
                    className={formule.featured ? "btn btn-white" : "btn btn-outline"}
                  >
                    Choisir {formule.name}
                  </a>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="meals-menu">
          <div className="vac-container">
            <div className="meals-section-heading">
              <p className="vac-eyebrow">Exemples au menu</p>
              <h2>Des plats maison, généreux et équilibrés</h2>
            </div>
            <div className="meals-dishes">
              {MENUS.map((dish) => (
                <article key={dish.title} className="meal-dish fade-up">
                  <div
                    className={`meal-dish-media${dish.photo ? "" : " meal-dish-media--empty"}`}
                    aria-hidden={dish.photo ? undefined : "true"}
                  >
                    {dish.photo ? (
                      <img
                        src={dish.photo}
                        alt={dish.title}
                        width="640"
                        height="480"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <Icon name="leaf" size={40} />
                    )}
                  </div>
                  <div className="meal-dish-body">
                    <span className="meal-dish-type">{dish.type}</span>
                    <h3>{dish.title}</h3>
                    <p>{dish.description}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="meals-commitment">
          <div className="vac-container">
            <h2>Nos engagements en cuisine</h2>
            <div className="meals-commitment-grid">
              <article><h3>Produits frais</h3><p>Achetés chaque semaine au marché.</p></article>
              <article><h3>Hygiène stricte</h3><p>Préparation et conditionnement soignés, chaîne du froid respectée.</p></article>
              <article><h3>Allergies respectées</h3><p>Vos allergies et interdits sont notés dans votre dossier.</p></article>
              <article><h3>Étiquettes claires</h3><p>Nom, date, repas et conseils de conservation sur chaque boîte.</p></article>
            </div>
            <p className="meals-delivery-note">Livraison à Antananarivo centre · Quartiers desservis confirmés à la commande</p>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
