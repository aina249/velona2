// Assistant de la page FAQ : répond aux questions fréquentes à partir de réponses
// écrites à l'avance (aucune IA, aucun service extérieur, fonctionne hors ligne).
// Les informations pratiques (horaires, jours de livraison, tarifs, WhatsApp) sont lues
// dans les Paramètres du cockpit, comme sur le reste du site. Une question sans réponse
// connue est renvoyée vers Annick sur WhatsApp : l'assistant ne donne jamais de conseil
// de santé personnalisé.

const mga = (n) => `${new Intl.NumberFormat("fr-FR").format(n).replace(/ | /g, " ")} Ar`;

/** « Hélène, ça va ? » → « helene ca va » */
export function normalize(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’']/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Questions proposées en raccourci (boutons sous la conversation)
export const SUGGESTIONS = [
  "Comment se passe le bilan ?",
  "Combien ça coûte ?",
  "Où livrez-vous les repas ?",
  "Comment payer ?",
  "Le suivi est-il en ligne ?",
  "Vélona remplace-t-il mon médecin ?",
];

/**
 * Chaque sujet : des mots-clés (début de mot, sans accents ; une expression avec espace
 * compte double) et une réponse construite avec les informations du cabinet.
 * ctx = { contact, prices, bookTo }
 */
const TOPICS = [
  {
    key: "bonjour",
    words: ["bonjour", "salut", "hello", "coucou", "bonsoir", "hey"],
    answer: () => ({ text: "Bonjour ! Posez-moi votre question sur le bilan, les programmes, les repas livrés ou le paiement." }),
  },
  {
    key: "merci",
    words: ["merci", "super", "parfait", "genial"],
    answer: () => ({ text: "Avec plaisir ! Une autre question ? Sinon, le test de vitalité gratuit est un bon point de départ.", actions: [{ label: "Faire le test", to: "/test" }] }),
  },
  {
    key: "bilan",
    words: ["bilan", "premiere consultation", "premier rendez vous", "se passe", "deroule", "dure", "duree du bilan"],
    answer: ({ contact, bookTo }) => ({
      text: `Le bilan dure environ une heure, au cabinet ou en visio. ${contact.practitioner || "Annick"} fait le point avec vous sur vos habitudes, vos contraintes et votre objectif, puis vous propose un programme adapté.`,
      actions: bookTo ? [{ label: "Réserver mon bilan", to: bookTo }] : [],
    }),
  },
  {
    key: "rdv",
    words: ["reserv", "rendez", "rdv", "creneau", "disponib", "horaire", "ouvert", "heure", "consultation"],
    answer: ({ contact, bookTo }) => ({
      text: [
        contact.hours ? `Les consultations ont lieu : ${contact.hours}.` : "Les créneaux disponibles s'affichent au moment de réserver.",
        contact.booking || "Vous réservez en ligne et recevez une confirmation et un rappel.",
      ].join(" "),
      actions: bookTo ? [{ label: "Voir les créneaux", to: bookTo }] : [],
    }),
  },
  {
    key: "suivi",
    words: ["en ligne", "suivi", "check", "appli", "application", "visio", "distance", "telephone portable", "chaque semaine"],
    answer: () => ({ text: "Oui. Après le bilan, vous faites un check-in chaque semaine dans l'application (poids, énergie, sommeil…). Annick suit vos progrès, ajuste votre plan et vous répond par la messagerie. Les rendez-vous peuvent aussi se faire en visio." }),
  },
  {
    key: "programmes",
    words: ["programme", "combien de temps", "30 jours", "60 jours", "90 jours", "mois", "semaines", "accompagnement"],
    answer: () => ({
      text: "Il existe trois programmes : 30, 60 ou 90 jours. Ils comprennent tous le bilan, un plan personnalisé, le check-in hebdomadaire et la messagerie avec Annick. La durée se choisit avec elle selon votre objectif.",
      actions: [{ label: "Voir les programmes", to: "/programmes" }],
    }),
  },
  {
    key: "prix",
    words: ["prix", "tarif", "cout", "coute", "combien", "cher", "ariary", "mga", "budget"],
    answer: ({ prices }) => {
      const p = prices || {};
      const list = [["bilan", "bilan"], ["programme_30", "programme de 30 jours"], ["programme_60", "programme de 60 jours"], ["programme_90", "programme de 90 jours"]]
        .filter(([k]) => p[k] > 0).map(([k, l]) => `${l} ${mga(p[k])}`);
      return {
        text: list.length
          ? `Voici les tarifs : ${list.join(", ")}. Le programme exact est validé avec Annick après le bilan.`
          : "Le prix dépend du programme et de vos besoins. Il vous est indiqué clairement après le bilan, avant tout engagement.",
        actions: [{ label: "Voir les programmes", to: "/programmes" }],
      };
    },
  },
  {
    key: "livraison",
    words: ["livr", "repas", "plat", "quartier", "zone", "formule", "manger", "cuisine", "menu"],
    answer: ({ contact }) => {
      const days = (contact.deliveryDays || []).map((d) => `le ${d}`); // « le lundi et le jeudi »
      const daysText = days.length > 1 ? `${days.slice(0, -1).join(", ")} et ${days[days.length - 1]}` : days[0];
      return {
        text: `Les repas sont livrés à ${contact.deliveryArea || "Antananarivo"}${daysText ? `, ${daysText}` : ""}. Trois formules existent : Essentiel (5 repas par semaine), Équilibre (10) et Sérénité (14). Les menus suivent votre programme.`,
        actions: [{ label: "Voir les repas livrés", to: "/repas" }],
      };
    },
  },
  {
    key: "paiement",
    words: ["pay", "paie", "regl", "mobile money", "mvola", "orange money", "airtel", "espece", "virement", "cash", "facture"],
    answer: () => ({ text: "Vous pouvez régler par Mobile Money, en espèces ou par virement. Les factures sont disponibles dans votre espace, et les modalités vous sont confirmées avant le démarrage." }),
  },
  {
    key: "arret",
    words: ["arret", "resili", "stop", "pause", "quitter", "abandonn", "changer de programme"],
    answer: () => ({ text: "Oui, c'est possible. Le programme est construit avec vous : si votre situation ou votre objectif change, vous faites le point avec Annick pour l'adapter ou l'arrêter. Les repas livrés se suspendent aussi depuis votre espace." }),
  },
  {
    key: "medecin",
    words: ["medecin", "docteur", "traitement", "medicament", "maladie", "diabet", "enceinte", "grossesse", "hypertension", "tension", "cholesterol", "allerg", "malade"],
    answer: () => ({ text: "Vélona ne remplace pas votre médecin : c'est un accompagnement en nutrition et hygiène de vie, sans diagnostic ni modification de traitement. Annick tient compte de vos particularités de santé (diabète, tension, grossesse, allergies…) pendant le bilan. Pour une question médicale, parlez-en à votre médecin." }),
  },
  {
    key: "donnees",
    words: ["donnee", "confidenti", "vie privee", "rgpd", "securi", "supprimer mon compte", "information personnelle"],
    answer: () => ({
      text: "Vos informations servent uniquement à votre accompagnement. Elles ne sont jamais revendues. Depuis votre espace, vous pouvez télécharger vos données ou supprimer votre compte à tout moment.",
      actions: [{ label: "Confidentialité", to: "/confidentialite" }],
    }),
  },
  {
    key: "objectif",
    words: ["maigrir", "perdre", "poids", "kilo", "kg", "mincir", "grossir", "regime", "sport", "energie", "fatigue", "ventre"],
    answer: () => ({
      text: "Annick vous aide à atteindre votre objectif avec une alimentation adaptée à votre quotidien et aux produits d'ici, sans régime extrême. Le test de vitalité gratuit (3 minutes) est un bon point de départ.",
      actions: [{ label: "Faire le test de vitalité", to: "/test" }],
    }),
  },
  {
    key: "test",
    words: ["test", "vitalite", "quiz", "gratuit", "essai"],
    answer: () => ({ text: "Le test de vitalité est gratuit et prend 3 minutes. Il fait le point sur votre énergie, votre sommeil et vos habitudes, et vous donne un premier résultat.", actions: [{ label: "Faire le test", to: "/test" }] }),
  },
  {
    key: "contact",
    words: ["contact", "joindre", "whatsapp", "email", "mail", "appeler", "telephone", "parler", "annick", "humain", "adresse du cabinet", "cabinet"],
    answer: ({ contact }) => ({
      text: [
        `Vous pouvez écrire directement à ${contact.practitioner || "Annick"} sur WhatsApp.`,
        contact.email ? `Par e-mail : ${contact.email}.` : "",
        contact.address ? `Le cabinet se trouve ${contact.address}.` : "",
      ].filter(Boolean).join(" "),
      actions: [{ label: "Écrire sur WhatsApp", whatsapp: "Bonjour Vélona, j'ai une question." }],
    }),
  },
];

/** Sujet le plus proche de la question, ou null si aucun mot-clé ne correspond. */
export function findTopic(question) {
  const text = normalize(question);
  if (!text) return null;
  const words = text.split(" ");
  let best = null;
  let bestScore = 0;
  for (const topic of TOPICS) {
    let score = 0;
    for (const raw of topic.words) {
      const key = normalize(raw);
      if (key.includes(" ")) { if (text.includes(key)) score += 2; }
      else if (words.some((w) => w === key || (key.length >= 3 && w.startsWith(key)))) score += 1;
    }
    if (score > bestScore) { best = topic; bestScore = score; }
  }
  return best;
}

/** Réponse de l'assistant : { topic, text, actions: [{ label, to } | { label, whatsapp }] } */
export function answer(question, ctx) {
  const topic = findTopic(question);
  if (!topic) {
    return {
      topic: null,
      text: "Je n'ai pas la réponse à cette question. Posez-la directement à Annick sur WhatsApp : elle vous répondra personnellement.",
      actions: [{ label: "Poser ma question à Annick", whatsapp: `Bonjour Vélona, j'ai une question : ${String(question).trim()}` }],
    };
  }
  const out = topic.answer(ctx);
  return { topic: topic.key, text: out.text, actions: out.actions || [] };
}
