import React from "react";
import { Link } from "../../lib/router";
import { PUBLIC_SOCIALS } from "../../lib/publicContact";
import { FooterContactDetails } from "./PublicContactDetails";
import { LEGAL_PAGES } from "./Legal";

/** Footer partagé des pages publiques.
 * Les coordonnées viennent des Paramètres du cockpit (voir lib/publicContact.js).
 */
export default function PublicFooter() {
  return (
    <footer className="vac-footer">
      <div className="vac-container">
        <div className="vac-footer-grid">
          <div>
            <p className="vac-footer-brand">Vélona</p>
            <p className="vac-footer-desc">
              Nutrition &amp; hygiène de vie, à Antananarivo.
            </p>
          </div>
          <div>
            <p className="vac-footer-title">Le site</p>
            <div className="vac-footer-links">
              <Link to="/methode" className="vac-footer-link">
                Notre méthode
              </Link>
              <Link to="/programmes" className="vac-footer-link">
                Programmes
              </Link>
              <Link to="/repas" className="vac-footer-link">
                Repas livrés
              </Link>
              <Link to="/a-propos" className="vac-footer-link">
                À propos
              </Link>
              <Link to="/contact" className="vac-footer-link">
                FAQ &amp; contact
              </Link>
            </div>
          </div>
          <div>
            <p className="vac-footer-title">Contact</p>
            <p className="vac-footer-desc">
              <FooterContactDetails />
            </p>
          </div>
          {PUBLIC_SOCIALS.length > 0 ? (
            <div>
              <p className="vac-footer-title">Suivez-nous</p>
              <div className="vac-footer-links">
                {PUBLIC_SOCIALS.map((social) => (
                  <a
                    key={social.url}
                    href={social.url}
                    className="vac-footer-link"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {social.label}
                  </a>
                ))}
              </div>
            </div>
          ) : null}
        </div>
        <div className="vac-footer-bottom">
          <p className="vac-footer-legal">
            Conseils en nutrition et hygiène de vie, ne remplace pas un avis
            médical.
          </p>
          <p className="vac-footer-legal">
            {LEGAL_PAGES.map(([to, label], i) => (
              <React.Fragment key={to}>
                {i ? " · " : null}
                <Link to={to} className="vac-footer-link">{label}</Link>
              </React.Fragment>
            ))}
          </p>
        </div>
      </div>
    </footer>
  );
}
