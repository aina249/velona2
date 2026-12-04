// Coordonnées publiques du cabinet : UNE seule source, les Paramètres du cockpit
// (Paramètres → Cabinet), lus par /api/public/settings. Rien n'est écrit en dur ici :
// une modification faite par Annick apparaît aussitôt sur tout le site.
import { useEffect, useState } from "react";
import { get } from "./api";

const EMPTY = {
  name: "Vélona",
  practitioner: "",
  title: "Nutritionniste",
  address: "",
  phone: "",
  whatsapp: "",
  whatsappNumber: "",
  email: "",
  deliveryArea: "Antananarivo",
  deliveryDays: ["lundi", "jeudi"],
};

const WEEK = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

let current = null;
let currentPrices = null; // tarifs en Ariary (Paramètres → Tarifs) ; 0 = non publié
let pending = null;
const listeners = new Set();

function toContact(settings) {
  const c = (settings && settings.cabinet) || {};
  const quartiers = ((settings && settings.delivery && settings.delivery.quartiers) || []).filter(Boolean);
  const whatsapp = (c.whatsapp || "").trim();
  return {
    ...EMPTY,
    name: c.name || EMPTY.name,
    practitioner: c.practitioner || "",
    title: c.title || EMPTY.title,
    address: c.address || "",
    phone: c.phone || "",
    whatsapp,
    whatsappNumber: whatsapp.replace(/\D/g, ""),
    email: (c.email || "").trim(),
    deliveryArea: quartiers.length ? `Antananarivo (${quartiers.join(", ")})` : EMPTY.deliveryArea,
    // Paramètres → Livraison ; dans l'ordre de la semaine
    deliveryDays: (((settings && settings.delivery && settings.delivery.days) || []).length ? settings.delivery.days : EMPTY.deliveryDays)
      .slice().sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b)),
  };
}

export function loadPublicContact() {
  if (!pending) {
    pending = get("/public/settings")
      .then((d) => {
        current = toContact(d);
        currentPrices = (d && d.prices) || {};
        listeners.forEach((fn) => fn(current));
      })
      .catch(() => { pending = null; }); // nouvel essai au prochain affichage
  }
  return pending;
}

/** « le lundi et le jeudi », « le lundi, le mercredi et le vendredi » */
export function deliveryDaysText(days) {
  const parts = days.map((d) => `le ${d}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}` : parts[0] || "";
}

/** Coordonnées du cabinet ; la page se met à jour quand elles arrivent. */
export function usePublicContact() {
  const [contact, setContact] = useState(current || EMPTY);
  useEffect(() => {
    listeners.add(setContact);
    if (current) setContact(current); else loadPublicContact();
    return () => { listeners.delete(setContact); };
  }, []);
  return contact;
}

/** Tarifs publiés dans le cockpit ; null tant qu'ils ne sont pas chargés. */
export function usePublicPrices() {
  const [prices, setPrices] = useState(currentPrices);
  useEffect(() => {
    const update = () => setPrices(currentPrices);
    listeners.add(update);
    if (currentPrices) update(); else loadPublicContact();
    return () => { listeners.delete(update); };
  }, []);
  return prices;
}

/** Réseaux sociaux affichés dans le pied de page.
 * Ajoutez uniquement des comptes réels, par exemple :
 * { label: "Instagram", url: "https://www.instagram.com/<compte>" }.
 * Tant que la liste est vide, la colonne « Suivez-nous » n'est pas affichée.
 */
export const PUBLIC_SOCIALS = [];

export const PRACTICAL_INFORMATION = {
  consultation: "Bilan nutritionnel de 60 min, au cabinet ou en visio.",
  schedule: "Lundi–vendredi : 9h–12h et 14h–17h · samedi : 9h–12h.",
  booking: "Réservation au moins 12 h à l’avance ; annulation possible jusqu’à 12 h avant le rendez-vous.",
  payment: "Mobile Money (MVola, Orange Money ou Airtel Money), espèces ou virement.",
};

/** Lien WhatsApp avec message prérempli. Sans numéro renseigné dans le cockpit : page Contact. */
export function whatsappLink(message = "Bonjour Vélona, j'aimerais avoir plus d'informations.", contact = current) {
  const number = contact && contact.whatsappNumber;
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : "/contact";
}
