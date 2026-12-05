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
  hours: "",
  booking: "",
  assistant: false, // assistant IA de la FAQ disponible (clé Gemini sur le serveur)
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
    hours: hoursText((settings && settings.hours) || []),
    booking: bookingText(settings && settings.booking),
    assistant: Boolean(settings && settings.assistant),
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

// « 09:00 » → « 9h », « 14:30 » → « 14h30 »
const hourText = (t) => { const [h, m] = String(t).split(":"); return `${parseInt(h, 10)}h${m && m !== "00" ? m : ""}`; };

/** Horaires de l'Agenda (weekday 0 = dimanche), jours aux plages identiques regroupés :
 * « Lundi–vendredi : 9h–12h et 14h–17h · samedi : 9h–12h ». Vide sans horaires. */
export function hoursText(rows) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const days = order.map((wd) => ({ wd, ranges: rows.filter((r) => r.weekday === wd).map((r) => `${hourText(r.start_time)}–${hourText(r.end_time)}`).join(" et ") }));
  const groups = [];
  for (const d of days) {
    const last = groups[groups.length - 1];
    if (d.ranges && last && last.ranges === d.ranges && order.indexOf(last.to) + 1 === order.indexOf(d.wd)) last.to = d.wd;
    else if (d.ranges) groups.push({ from: d.wd, to: d.wd, ranges: d.ranges });
  }
  const name = (wd) => WEEK[(wd + 6) % 7];
  const text = groups.map((g) => `${g.from === g.to ? name(g.from) : `${name(g.from)}–${name(g.to)}`} : ${g.ranges}`).join(" · ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

/** Délais de réservation et d'annulation (Paramètres → Livraison & agenda) */
function bookingText(b) {
  if (!b) return "";
  const min = b.min_notice_hours > 0 ? `Réservation au moins ${b.min_notice_hours} h à l’avance` : "Réservation en ligne";
  const change = b.change_notice_hours > 0 ? `report ou annulation jusqu’à ${b.change_notice_hours} h avant le rendez-vous` : "report ou annulation possibles en ligne";
  return `${min} ; ${change}.`;
}

/** Lien WhatsApp avec message prérempli. Sans numéro renseigné dans le cockpit : page Contact. */
export function whatsappLink(message = "Bonjour Vélona, j'aimerais avoir plus d'informations.", contact = current) {
  const number = contact && contact.whatsappNumber;
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : "/contact";
}
