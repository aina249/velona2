import React, { useEffect, useRef, useState } from "react";
import { Link } from "../../lib/router";
import { Icon } from "../../ui/icons";
import { answer, findTopic, SUGGESTIONS } from "../../lib/faqBot";
import { post } from "../../lib/api";
import { whatsappLink, usePublicContact, usePublicPrices } from "../../lib/publicContact";

const WELCOME = {
  from: "bot",
  text: "Bonjour, je suis l'assistant Vélona. Posez votre question ou choisissez un sujet ci-dessous.",
  actions: [],
};

// Petit délai « en train d'écrire » : la réponse arrive comme dans une vraie conversation
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Assistant de la FAQ. Avec une clé Gemini sur le serveur : réponses de l'IA (Google Gemini),
 * nourrie des informations publiques du cabinet. Sinon, ou si l'IA ne répond pas : réponses
 * écrites à l'avance (lib/faqBot.js). Les boutons (« Voir les programmes »…) viennent toujours
 * de lib/faqBot.js, pour ne jamais renvoyer vers une page qui n'existe pas. */
export default function FaqBot({ bookTo }) {
  const contact = usePublicContact();
  const prices = usePublicPrices();
  const [messages, setMessages] = useState([WELCOME]);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [aiDown, setAiDown] = useState(false); // IA en panne ou quota atteint : FAQ écrite
  const ai = contact.assistant && !aiDown;
  const logRef = useRef(null);
  const timer = useRef(null);

  // Défile la conversation (pas la page) jusqu'au dernier message
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const ctx = { contact, prices, bookTo };
  const local = (q) => {
    const reply = answer(q, ctx);
    return { from: "bot", text: reply.text, actions: reply.actions };
  };

  const ask = async (question) => {
    const q = question.trim();
    if (!q || typing) return;
    const history = [...messages, { from: "me", text: q }];
    setMessages(history);
    setDraft("");
    setTyping(true);
    if (ai) {
      try {
        const { reply } = await post("/public/assistant", { messages: history.slice(1).map(({ from, text }) => ({ from, text })) });
        // Boutons utiles selon le sujet reconnu (aucun pour une question hors sujet)
        const actions = findTopic(q) ? answer(q, ctx).actions : [];
        setMessages((m) => [...m, { from: "bot", text: reply, actions, ai: true }]);
      } catch (err) {
        if (err.status === 429) {
          setMessages((m) => [...m, { from: "bot", text: "Vous avez posé beaucoup de questions d'un coup. Réessayez dans quelques minutes, ou écrivez directement à Annick.", actions: [{ label: "Écrire sur WhatsApp", whatsapp: "Bonjour Vélona, j'ai une question." }] }]);
        } else {
          setAiDown(true); // IA indisponible : la suite de la conversation utilise la FAQ écrite
          setMessages((m) => [...m, local(q)]);
        }
      }
      setTyping(false);
      return;
    }
    timer.current = setTimeout(() => {
      setMessages((m) => [...m, local(q)]);
      setTyping(false);
    }, reducedMotion() ? 0 : 650);
  };

  const asked = new Set(messages.filter((m) => m.from === "me").map((m) => m.text));
  const chips = SUGGESTIONS.filter((s) => !asked.has(s));

  return (
    <div className="faq-bot">
      <header className="faq-bot-head">
        <span className="faq-bot-avatar" aria-hidden="true"><Icon name="leaf" size={22} /></span>
        <div>
          <strong>Assistant Vélona</strong>
          <span>{ai ? "Assistant IA · répond à vos questions sur Vélona" : "Réponses aux questions fréquentes"}</span>
        </div>
      </header>

      <div className="faq-bot-log" ref={logRef} role="log" aria-live="polite" aria-label="Conversation avec l'assistant Vélona">
        {messages.map((m, i) => (
          <div key={i} className={`faq-bot-msg faq-bot-msg--${m.from}`}>
            <p>{m.text}</p>
            {m.actions && m.actions.length ? (
              <div className="faq-bot-actions">
                {m.actions.map((a) => (a.to
                  ? <Link key={a.label} to={a.to} className="faq-bot-action">{a.label}<Icon name="chevron" size={16} /></Link>
                  : <a key={a.label} href={whatsappLink(a.whatsapp, contact)} target="_blank" rel="noreferrer" className="faq-bot-action">{a.label}<Icon name="chevron" size={16} /></a>))}
              </div>
            ) : null}
          </div>
        ))}
        {typing ? (
          <div className="faq-bot-msg faq-bot-msg--bot faq-bot-typing" aria-label="L'assistant écrit">
            <span /><span /><span />
          </div>
        ) : null}
      </div>

      {chips.length ? (
        <div className="faq-bot-chips" aria-label="Questions fréquentes">
          {chips.map((s) => <button key={s} type="button" onClick={() => ask(s)} disabled={typing}>{s}</button>)}
        </div>
      ) : null}

      <form className="faq-bot-form" onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
        <label className="faq-bot-label" htmlFor="faq-bot-input">Votre question</label>
        <input
          id="faq-bot-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Écrivez votre question…"
          maxLength={300}
        />
        <button type="submit" className="faq-bot-send" disabled={!draft.trim() || typing} aria-label="Envoyer la question">
          <Icon name="send" size={20} />
        </button>
      </form>
      <p className="faq-bot-note">
        {ai
          ? "Réponses générées par une IA (Google Gemini) : elles peuvent contenir des erreurs et ne remplacent pas un avis médical. Ne partagez pas d'informations personnelles ou de santé ici."
          : "Réponses générales, sans avis médical. Pour une question personnelle, écrivez à Annick."}
      </p>
    </div>
  );
}
