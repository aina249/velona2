import React from 'react';

// Point GPS de livraison : saisie côté client, carte Google Maps côté livreur (iframe sans clé d'API).

const fix = (n) => Math.round(n * 1e6) / 1e6;
const valid = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

// Accepte « -18.8792, 47.5079 », un lien Google Maps (…/@-18.87,47.50,17z, ?q=-18.87,47.50, !3d-18.87!4d47.50)
export function parseCoords(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const pats = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|destination|daddr)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i,
    /^(-?\d+(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)$/,
  ];
  for (const re of pats) {
    const m = s.match(re);
    if (!m) continue;
    const lat = parseFloat(m[1].replace(',', '.'));
    const lng = parseFloat(m[2].replace(',', '.'));
    if (valid(lat, lng)) return { lat: fix(lat), lng: fix(lng) };
  }
  return null;
}

export const hasCoords = (o) => o && o.delivery_lat != null && o.delivery_lng != null;
export const coordsText = (o) => `${o.delivery_lat}, ${o.delivery_lng}`;

export const mapsEmbedUrl = (lat, lng, zoom = 17) => `https://maps.google.com/maps?q=${lat},${lng}&z=${zoom}&output=embed`;

const destinationOf = (o) => (hasCoords(o) ? `${o.delivery_lat},${o.delivery_lng}` : [o.address, o.quartier, 'Antananarivo'].filter(Boolean).join(', '));

// Ouvre la navigation guidée Google Maps (application sur téléphone) vers le point exact, ou à défaut vers l'adresse.
// Le départ est la position actuelle du livreur : fournie si on la connaît, sinon Google Maps la prend lui-même.
// dir_action=navigate lance directement le guidage pas à pas quand le départ est la position actuelle.
export function directionsUrl(o, from = null) {
  const origin = from ? `&origin=${from.lat},${from.lng}` : '';
  return `https://www.google.com/maps/dir/?api=1${origin}&destination=${encodeURIComponent(destinationOf(o))}&travelmode=driving&dir_action=navigate`;
}

// Carte intégrée du trajet (sans clé d'API) : de la position du livreur jusqu'au client
export const routeEmbedUrl = (from, o) => `https://maps.google.com/maps?saddr=${from.lat},${from.lng}&daddr=${encodeURIComponent(destinationOf(o))}&dirflg=d&output=embed`;

// Centre d'Antananarivo et rayon de livraison plausible : au-delà, la position est sûrement fausse
// (ordinateur localisé par son adresse IP, VPN…)
export const TANA = { lat: -18.8792, lng: 47.5079 };
export const TANA_RADIUS_KM = 60;
export const farFromTana = (c) => distanceKm(c, TANA) > TANA_RADIUS_KM;

// Distance à vol d'oiseau (km) : ordre de grandeur pour le livreur, la route réelle est un peu plus longue
export function distanceKm(a, b) {
  const R = 6371; const rad = (d) => d * Math.PI / 180;
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- Position actuelle (client qui indique son point, livreur en route) ----------
// Un téléphone a un GPS ; un ordinateur se localise par le Wi-Fi et échoue souvent en « haute précision ».
// On tente donc la haute précision, puis on se rabat sur la précision normale (Wi-Fi / réseau).
const HIGH = { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 };
const NORMAL = { enableHighAccuracy: false, timeout: 20000, maximumAge: 5 * 60000 };

const toPos = (p) => ({ lat: fix(p.coords.latitude), lng: fix(p.coords.longitude), accuracy: Math.round(p.coords.accuracy) });

// Message compréhensible selon la cause (code de l'API de géolocalisation, ou cas particuliers)
export function geoErrorMessage(e) {
  if (e && e.code === 'insecure') {
    return 'La localisation ne fonctionne qu\'en HTTPS. Ouvrez Vélona par son adresse sécurisée (https://…) ou sur localhost, ou collez les coordonnées.';
  }
  if (e && e.code === 'unsupported') return 'Ce navigateur ne donne pas accès à la position. Collez les coordonnées.';
  if (e && e.code === 1) return 'Accès à la position refusé : autorisez la localisation pour Vélona (icône à gauche de l\'adresse dans le navigateur), puis réessayez.';
  if (e && e.code === 3) return 'La position met trop de temps à arriver. Réessayez, de préférence à l\'extérieur, ou collez les coordonnées.';
  return 'Position introuvable. Sur téléphone, activez la localisation (GPS) ; sur ordinateur, activez le Wi-Fi et la localisation Windows (Paramètres › Confidentialité › Localisation). Vous pouvez aussi coller les coordonnées.';
}

function geoAvailable() {
  if (!window.isSecureContext) return { code: 'insecure' };
  if (!('geolocation' in navigator)) return { code: 'unsupported' };
  return null;
}

// Une position, avec repli sur la précision normale si la haute précision échoue
export function getPosition() {
  const blocked = geoAvailable();
  if (blocked) return Promise.reject(blocked);
  const once = (opts) => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, opts));
  return once(HIGH)
    .catch((e) => (e.code === 1 ? Promise.reject(e) : once(NORMAL)))
    .then(toPos);
}

// Position suivie tant que la carte est ouverte (livreur) ; même repli que getPosition
export function useCurrentPosition(active) {
  const [state, setState] = React.useState({ status: 'idle', pos: null, error: null });
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    if (!active) return undefined;
    const blocked = geoAvailable();
    if (blocked) { setState({ status: 'error', pos: null, error: geoErrorMessage(blocked) }); return undefined; }
    setState((s) => ({ ...s, status: s.pos ? 'ok' : 'locating', error: null }));
    let id = null;
    const watch = (opts) => {
      id = navigator.geolocation.watchPosition(
        (p) => setState({ status: 'ok', pos: toPos(p), error: null }),
        (e) => {
          if (e.code !== 1 && opts === HIGH) { navigator.geolocation.clearWatch(id); watch(NORMAL); return; }
          setState((s) => (s.pos ? s : { status: 'error', pos: null, error: geoErrorMessage(e) }));
        },
        opts,
      );
    };
    watch(HIGH);
    return () => navigator.geolocation.clearWatch(id);
  }, [active, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

// Trajet du livreur vers le client : carte de l'itinéraire, distance, bouton de navigation guidée
export function RouteMap({ order, height = 300 }) {
  const { status, pos, error, retry } = useCurrentPosition(true);
  const dest = hasCoords(order) ? { lat: order.delivery_lat, lng: order.delivery_lng } : null;
  const km = pos && dest ? distanceKm(pos, dest) : null;
  return (
    <div className="route-map stack">
      {pos ? (
        <iframe className="map-frame" title={`Trajet vers ${order.first_name || 'le client'}`} src={routeEmbedUrl(pos, order)} width="100%" height={height}
          style={{ border: 0, borderRadius: 12, display: 'block' }} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen />
      ) : dest ? <MapFrame lat={dest.lat} lng={dest.lng} title="Point de livraison" height={height} /> : null}
      <p className="small route-status">
        {status === 'locating' ? 'Recherche de votre position…'
          : status === 'error' ? <>{error} <button type="button" className="link" onClick={retry}>Réessayer</button></>
            : pos ? <>Trajet depuis votre position actuelle{km !== null ? ` · environ ${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`} à vol d'oiseau` : ''}{pos.accuracy > 100 ? ` · position approximative (± ${pos.accuracy} m)` : ''}</> : null}
      </p>
      <a className="btn btn-green block" href={directionsUrl(order, null)} target="_blank" rel="noopener noreferrer">Démarrer la navigation guidée</a>
    </div>
  );
}

export function MapFrame({ lat, lng, title = 'Point de livraison', height = 240 }) {
  return (
    <iframe
      className="map-frame"
      title={title}
      src={mapsEmbedUrl(lat, lng)}
      width="100%"
      height={height}
      style={{ border: 0, borderRadius: 12, display: 'block' }}
      loading="lazy"
      referrerPolicy="no-referrer-when-downgrade"
      allowFullScreen
    />
  );
}
