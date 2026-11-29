// Nombre de messages non lus, tenu à jour en direct (pastille de la navigation)
import { useEffect, useState } from 'react';
import { get } from './api';
import { useLive, useLiveStatus } from './live';

export function useUnread(role) {
  const [n, setN] = useState(0);
  const live = useLiveStatus();
  const path = role === 'admin' ? '/admin/messages/unread' : '/me/messages/unread';
  const load = () => get(path).then((d) => setN(d.unread)).catch(() => {});
  useEffect(() => { load(); }, [path]);
  // Sans temps réel, on vérifie de temps en temps
  useEffect(() => {
    if (live === 'open') return undefined;
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [live, path]);
  useLive('ready', load);
  useLive('message', load);
  useLive('read', load);
  return n;
}
