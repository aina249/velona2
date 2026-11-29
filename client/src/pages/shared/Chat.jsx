import React, { useEffect, useRef, useState } from 'react';
import { get, post, compressImage } from '../../lib/api';
import { fmtDateTime } from '../../lib/util';
import { useLive, useLiveStatus } from '../../lib/live';
import { Loading, ErrorBox, useToast } from '../../ui/kit';
import { Icon } from '../../ui/icons';

const POLL_MS = 20000; // seulement si le temps réel est indisponible
const TYPING_SEND_MS = 3000; // au plus un signal « en train d'écrire » toutes les 3 s
const TYPING_SHOW_MS = 4500; // durée d'affichage après le dernier signal reçu

const timeOf = (d) => fmtDateTime(d).split(' ').slice(-1)[0];

// Conversation client ↔ Annick. path : '/me/messages' ou '/admin/clients/:id/messages'
export default function Chat({ path, otherName = 'Annick', placeholder = 'Écrire un message…', templates = [] }) {
  const adminMatch = /^\/admin\/clients\/(\d+)\/messages$/.exec(path);
  const side = adminMatch ? 'admin' : 'client';
  const clientId = adminMatch ? Number(adminMatch[1]) : null; // côté client : sa propre conversation
  const typingPath = adminMatch ? `/admin/clients/${clientId}/typing` : '/me/typing';

  const [messages, setMessages] = useState(null);
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const end = useRef(null);
  const lastId = useRef(null);
  const inflight = useRef(null);
  const again = useRef(false);
  const typingTimer = useRef(null);
  const lastTypingSent = useRef(0);
  const toast = useToast();
  const live = useLiveStatus();

  // Chargement complet, puis seulement les messages plus récents que le dernier connu
  const refresh = async (full = false) => {
    if (inflight.current) { again.current = true; return inflight.current; }
    inflight.current = (async () => {
      try {
        const after = !full && lastId.current ? `?after=${lastId.current}` : '';
        const d = await get(path + after);
        setMessages((prev) => {
          if (after && prev) {
            const known = new Set(prev.map((m) => m.id));
            return [...prev, ...d.messages.filter((m) => !known.has(m.id))];
          }
          return d.messages;
        });
        if (d.messages.length) lastId.current = d.messages[d.messages.length - 1].id;
        if (d.messages.some((m) => !m.mine)) setOtherTyping(false); // la réponse est arrivée
        setError(null);
      } catch (e) { setError(e); }
    })();
    await inflight.current;
    inflight.current = null;
    if (again.current) { again.current = false; return refresh(); }
    return undefined;
  };

  useEffect(() => {
    setMessages(null); lastId.current = null; setOtherTyping(false);
    refresh(true);
  }, [path]);

  // Repli : rechargement périodique tant que le temps réel n'est pas connecté
  useEffect(() => {
    if (live === 'open') return undefined;
    const t = setInterval(() => refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [path, live]);

  const mineConv = (d) => clientId === null || d.client_id === clientId;
  useLive('ready', () => refresh()); // reconnexion : rattrape ce qui a pu être manqué
  useLive('message', (d) => { if (mineConv(d)) refresh(); });
  useLive('read', (d) => {
    if (!mineConv(d) || d.reader === side) return;
    const now = new Date().toISOString();
    setMessages((prev) => prev && prev.map((m) => (m.mine && !m.read_at ? { ...m, read_at: now } : m)));
  });
  useLive('typing', (d) => {
    if (!mineConv(d) || d.who === side) return;
    setOtherTyping(true);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => setOtherTyping(false), TYPING_SHOW_MS);
  });
  useEffect(() => () => clearTimeout(typingTimer.current), []);

  useEffect(() => { if (end.current) end.current.scrollIntoView({ block: 'end' }); }, [messages && messages.length, otherTyping]);

  const onType = (value) => {
    setText(value);
    if (!value.trim() || live !== 'open' || Date.now() - lastTypingSent.current < TYPING_SEND_MS) return;
    lastTypingSent.current = Date.now();
    post(typingPath).catch(() => {});
  };

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() && !photo) return;
    setBusy(true);
    try { await post(path, { body: text.trim(), photo }); setText(''); setPhoto(null); lastTypingSent.current = 0; await refresh(); }
    catch (err) { toast(err.message, 'danger'); }
    finally { setBusy(false); }
  };

  if (error && !messages) return <ErrorBox error={error} retry={() => refresh(true)} />;
  if (!messages) return <Loading />;
  const lastMine = [...messages].reverse().find((m) => m.mine && !m.automatic);
  let lastDay = '';
  return (
    <div className="chat">
      <div className="chat-scroll" aria-live="polite">
        {!messages.length ? <p className="muted center chat-empty">Aucun message pour l'instant. Écrivez à {otherName} !</p> : null}
        {messages.map((m) => {
          const day = new Date(m.created_at).toDateString();
          const sep = day !== lastDay; lastDay = day;
          return (
            <React.Fragment key={m.id}>
              {sep ? <p className="chat-day">{new Date(m.created_at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p> : null}
              <div className={`bubble ${m.mine ? 'mine' : ''} ${m.automatic ? 'auto' : ''}`}>
                {m.photo ? <img src={`/api/files/${m.photo}`} alt="Photo jointe" loading="lazy" /> : null}
                {m.body ? <p>{m.body}</p> : null}
                <span className="bubble-time">{m.automatic ? 'Réponse automatique · ' : ''}{timeOf(m.created_at)}</span>
              </div>
              {m === lastMine ? (
                <p className="chat-receipt">{m.read_at ? <><Icon name="check" size={13} /> Vu à {timeOf(m.read_at)}</> : 'Envoyé'}</p>
              ) : null}
            </React.Fragment>
          );
        })}
        {otherTyping ? <div className="bubble typing" role="status" aria-label={`${otherName} est en train d'écrire`}><span /><span /><span /></div> : null}
        <div ref={end} />
      </div>
      {templates.length ? (
        <div className="chat-templates">{templates.map((t) => <button type="button" key={t} className="pill" onClick={() => setText(t)}>{t.length > 40 ? t.slice(0, 38) + '…' : t}</button>)}</div>
      ) : null}
      <form className="composer" onSubmit={send}>
        {photo ? <div className="composer-photo"><img src={photo} alt="Photo à envoyer" /><button type="button" aria-label="Retirer la photo" onClick={() => setPhoto(null)}><Icon name="x" size={14} /></button></div> : null}
        <label className="icon-btn" aria-label="Joindre une photo">
          <Icon name="camera" />
          <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files[0]; if (f) { try { setPhoto(await compressImage(f)); } catch (err) { toast(err.message, 'danger'); } } e.target.value = ''; }} />
        </label>
        <textarea rows={1} className="input" placeholder={placeholder} value={text} onChange={(e) => onType(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 800) { e.preventDefault(); send(e); } }} aria-label="Message" />
        <button type="submit" className="send-btn" disabled={busy || (!text.trim() && !photo)} aria-label="Envoyer"><Icon name="send" /></button>
      </form>
    </div>
  );
}
