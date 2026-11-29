// Notifications push : abonnement de cet appareil auprès du serveur Vélona
import { get, post } from './api';

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export function pushSupport() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    // Sur iPhone, les notifications n'existent que pour l'appli ajoutée à l'écran d'accueil
    return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  }
  return 'ok';
}

function keyBytes(b64url) {
  const b64 = (b64url + '='.repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

// Le service worker n'est enregistré qu'en HTTPS (ou localhost) : on n'attend pas indéfiniment
function registration() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Application hors ligne indisponible sur cette adresse (HTTPS requis).')), 5000)),
  ]);
}

export async function pushState() {
  const support = pushSupport();
  if (support !== 'ok') return { support };
  const config = await get('/push/config');
  if (!config.enabled) return { support, configured: false };
  const reg = await registration().catch(() => null);
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return { support, configured: true, permission: Notification.permission, subscribed: !!sub && Notification.permission === 'granted', key: config.public_key };
}

export async function enablePush() {
  const { public_key: key, enabled } = await get('/push/config');
  if (!enabled) throw new Error('Les notifications ne sont pas encore configurées.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Autorisation refusée : réactivez les notifications dans les réglages du navigateur.');
  const reg = await registration();
  const options = { userVisibleOnly: true, applicationServerKey: keyBytes(key) };
  let sub;
  try { sub = await reg.pushManager.subscribe(options); } catch (e) {
    // Abonnement existant créé avec une ancienne clé serveur : on le remplace
    const old = await reg.pushManager.getSubscription();
    if (!old) throw e;
    await old.unsubscribe();
    sub = await reg.pushManager.subscribe(options);
  }
  await post('/push/subscribe', sub.toJSON());
}

// À appeler avant la déconnexion : cet appareil ne doit plus recevoir les notifications du compte
export async function disablePush() {
  if (pushSupport() !== 'ok') return;
  const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return;
  try { await post('/push/unsubscribe', { endpoint: sub.endpoint }); } finally { await sub.unsubscribe().catch(() => {}); }
}

export const testPush = () => post('/push/test');
