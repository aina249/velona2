// Thème de l'application : « auto » (suit le téléphone), « clair » ou « sombre ».
// Le choix est propre à chaque appareil. Le site vitrine et les pages de connexion restent clairs.
import { useEffect, useState } from 'react';

const KEY = 'velona:theme';
const APP_AREAS = ['app', 'cockpit', 'cuisine'];
const THEME_COLOR = { light: '#1F6B4F', dark: '#121614' };
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function getThemePref() {
  try { const v = localStorage.getItem(KEY); return v === 'clair' || v === 'sombre' ? v : 'auto'; } catch (_) { return 'auto'; }
}

function resolved(pref, path) {
  if (!APP_AREAS.includes(path.split('/')[1])) return 'light';
  if (pref === 'sombre') return 'dark';
  if (pref === 'clair') return 'light';
  return media().matches ? 'dark' : 'light';
}

export function applyTheme(path = window.location.pathname) {
  const t = resolved(getThemePref(), path);
  const root = document.documentElement;
  if (t === 'dark') root.setAttribute('data-theme', 'dark'); else root.removeAttribute('data-theme');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR[t]);
}

export function setThemePref(pref) {
  try { if (pref === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, pref); } catch (_) { /* navigation privée */ }
  applyTheme();
  window.dispatchEvent(new Event('velona:theme'));
}

// Applique le thème à chaque changement de page et suit le réglage du téléphone en mode auto
export function useThemeSync(path) {
  useEffect(() => { applyTheme(path); }, [path]);
  useEffect(() => {
    const m = media();
    const onChange = () => applyTheme();
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, []);
}

export function useThemePref() {
  const [pref, setPref] = useState(getThemePref);
  useEffect(() => {
    const on = () => setPref(getThemePref());
    window.addEventListener('velona:theme', on);
    return () => window.removeEventListener('velona:theme', on);
  }, []);
  return [pref, setThemePref];
}
