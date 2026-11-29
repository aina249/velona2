// Temps réel : une seule connexion Server-Sent Events par onglet, partagée par tous les composants.
// Les événements disent seulement « quelque chose a changé » ; les données passent par l'API habituelle.
import { useEffect, useRef, useState } from 'react';

const EVENTS = ['ready', 'message', 'read', 'typing'];
const listeners = new Map(EVENTS.map((e) => [e, new Set()]));
const statusListeners = new Set();
let source = null;
let status = 'closed'; // 'connecting' | 'open' | 'closed'
let retryTimer = null;
let wanted = false;

function setStatus(s) { status = s; statusListeners.forEach((fn) => fn(s)); }

function connect() {
  if (!wanted || source || typeof EventSource === 'undefined') return;
  setStatus('connecting');
  source = new EventSource('/api/events');
  for (const name of EVENTS) {
    source.addEventListener(name, (e) => {
      let data = {};
      try { data = JSON.parse(e.data); } catch (_) { /* ignoré */ }
      if (name === 'ready') setStatus('open');
      listeners.get(name).forEach((fn) => fn(data));
    });
  }
  source.onerror = () => {
    // Coupure réseau : le navigateur se reconnecte seul. Refus (session expirée) : flux fermé,
    // on retente plus tard ; entre-temps, les écrans se rabattent sur le rechargement périodique.
    if (source && source.readyState === EventSource.CLOSED) {
      source = null;
      setStatus('closed');
      clearTimeout(retryTimer);
      retryTimer = setTimeout(connect, 30000);
    } else setStatus('connecting');
  };
}

export function startLive() { wanted = true; connect(); }
export function stopLive() {
  wanted = false;
  clearTimeout(retryTimer);
  if (source) { source.close(); source = null; }
  setStatus('closed');
}

// Abonnement à un événement ; `fn` peut changer à chaque rendu sans réabonnement
export function useLive(event, fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const h = (d) => ref.current(d);
    listeners.get(event).add(h);
    return () => listeners.get(event).delete(h);
  }, [event]);
}

export function useLiveStatus() {
  const [s, setS] = useState(status);
  useEffect(() => { statusListeners.add(setS); setS(status); return () => statusListeners.delete(setS); }, []);
  return s;
}
