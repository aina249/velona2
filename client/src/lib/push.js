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

// Le navigateur peut échouer à lire un abonnement (données push abîmées) : on considère alors qu'il n'y en a pas
const currentSubscription = (reg) => reg.pushManager.getSubscription().catch(() => null);

const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('délai dépassé'), { name: 'TimeoutError' })), ms)),
]);

// Message compréhensible à la place des erreurs techniques du navigateur
// (« Registration failed - push service error », « Error retrieving push subscription. »…)
function explain(e) {
  if (e && e.name === 'NotAllowedError') return 'Autorisation refusée : réactivez les notifications dans les réglages du navigateur.';
  if (navigator.brave) {
    return 'Brave bloque le service de notifications : ouvrez brave://settings/privacy, activez « Utiliser les services Google pour la messagerie push », redémarrez Brave puis réessayez.';
  }
  return 'Le service de notifications de votre navigateur ne répond pas. Réessayez dans un instant ; si cela continue, vérifiez qu\'aucun VPN, antivirus ou pare-feu ne bloque les notifications, ou essayez avec Chrome, Edge ou Firefox à jour.';
}

export async function pushState() {
  const support = pushSupport();
  if (support !== 'ok') return { support };
  const config = await get('/push/config');
  if (!config.enabled) return { support, configured: false };
  const reg = await registration().catch(() => null);
  const sub = reg ? await currentSubscription(reg) : null;
  return { support, configured: true, permission: Notification.permission, subscribed: !!sub && Notification.permission === 'granted', key: config.public_key };
}

const SUBSCRIBE_TIMEOUT_MS = 20000;

export async function enablePush() {
  const { public_key: key, enabled } = await get('/push/config');
  if (!enabled) throw new Error('Les notifications ne sont pas encore configurées.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Autorisation refusée : réactivez les notifications dans les réglages du navigateur.');
  let reg = await registration();
  const options = { userVisibleOnly: true, applicationServerKey: keyBytes(key) };
  const subscribe = () => withTimeout(reg.pushManager.subscribe(options), SUBSCRIBE_TIMEOUT_MS);
  let sub;
  try {
    sub = await subscribe();
  } catch (first) {
    console.warn('[notifications] abonnement refusé par le navigateur :', first);
    if (first.name === 'NotAllowedError' || first.name === 'TimeoutError') throw new Error(explain(first));
    try {
      const old = await currentSubscription(reg);
      if (old) {
        // Abonnement existant créé avec une autre clé serveur : on le remplace
        await old.unsubscribe().catch(() => {});
      } else {
        // Données push abîmées dans le navigateur : on réinstalle le service worker puis on réessaie
        await reg.unregister();
        await navigator.serviceWorker.register('/sw.js');
        reg = await registration();
      }
      sub = await subscribe();
    } catch (second) {
      console.warn('[notifications] nouvel essai refusé :', second);
      throw new Error(explain(second));
    }
  }
  await post('/push/subscribe', sub.toJSON());
}

// À appeler avant la déconnexion : cet appareil ne doit plus recevoir les notifications du compte
export async function disablePush() {
  if (pushSupport() !== 'ok') return;
  const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
  const sub = reg ? await currentSubscription(reg) : null;
  if (!sub) return;
  try { await post('/push/unsubscribe', { endpoint: sub.endpoint }); } finally { await sub.unsubscribe().catch(() => {}); }
}

export const testPush = () => post('/push/test');
