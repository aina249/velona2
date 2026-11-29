import React, { useEffect, useState } from 'react';
import { pushState, enablePush, disablePush, testPush } from '../../lib/push';
import { Badge, Button, Card, Notice, useToast } from '../../ui/kit';
import { Icon } from '../../ui/icons';

const DISMISS_KEY = 'velona:push-prompt-dismissed';

function usePushState() {
  const [state, setState] = useState(null);
  const refresh = () => pushState().then(setState).catch(() => setState({ support: 'unsupported' }));
  useEffect(() => { refresh(); }, []);
  return [state, refresh];
}

// Réglage « Notifications sur cet appareil » (profil client, paramètres du cockpit)
export default function PushSettings({ description = 'Rappels de rendez-vous et de check-in, nouveaux messages, visio qui commence.' }) {
  const [state, refresh] = usePushState();
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const run = (fn, success) => async () => {
    setBusy(true);
    try { await fn(); if (success) toast(success); } catch (e) { toast(e.message, 'danger'); }
    finally { setBusy(false); refresh(); }
  };
  if (!state) return null;
  if (state.support === 'ok' && state.configured === false) return null; // serveur sans clés VAPID

  let content;
  if (state.support === 'ios-install') {
    content = <Notice tone="info">Sur iPhone, ajoutez d'abord Vélona à l'écran d'accueil (bouton Partager puis « Sur l'écran d'accueil »), puis ouvrez l'appli depuis son icône pour activer les notifications.</Notice>;
  } else if (state.support !== 'ok') {
    content = <p className="muted small">Ce navigateur ne permet pas les notifications. Vous continuez à recevoir les e-mails.</p>;
  } else if (state.permission === 'denied') {
    content = <Notice tone="warn">Les notifications sont bloquées pour Vélona. Réactivez-les dans les réglages du navigateur (icône à gauche de l'adresse), puis revenez ici.</Notice>;
  } else if (state.subscribed) {
    content = (
      <div className="push-actions">
        <Button variant="secondary" size="sm" icon="send" loading={busy} onClick={run(testPush, 'Notification de test envoyée')}>Envoyer un test</Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={run(disablePush, 'Notifications désactivées sur cet appareil')}>Désactiver</Button>
      </div>
    );
  } else {
    content = <Button icon="bell" loading={busy} onClick={run(enablePush, 'Notifications activées')}>Activer sur cet appareil</Button>;
  }
  return (
    <Card title="Notifications" action={state.subscribed ? <Badge tone="ok">Activées</Badge> : null}>
      <div className="stack">
        <p className="muted small">{description} Le contenu reste discret : aucun détail de santé n'apparaît sur l'écran verrouillé.</p>
        {content}
      </div>
    </Card>
  );
}

// Invitation discrète sur l'accueil client, tant que la question n'a pas été posée
export function PushPrompt() {
  const [state, refresh] = usePushState();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch (_) { return false; } });
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (hidden || !state || state.support !== 'ok' || !state.configured || state.subscribed || state.permission !== 'default') return null;
  const dismiss = () => { try { localStorage.setItem(DISMISS_KEY, '1'); } catch (_) { /* navigation privée */ } setHidden(true); };
  const enable = async () => {
    setBusy(true);
    try { await enablePush(); toast('Notifications activées'); } catch (e) { toast(e.message, 'danger'); }
    finally { setBusy(false); refresh(); }
  };
  return (
    <div className="cta-card push-prompt fade-up">
      <span className="cta-icon"><Icon name="bell" /></span>
      <div className="grow"><strong>Ne ratez pas les messages d'Annick</strong><p>Activez les notifications pour vos rappels et les réponses.</p></div>
      <div className="push-prompt-actions">
        <Button size="sm" variant="white" loading={busy} onClick={enable}>Activer</Button>
        <button type="button" className="icon-btn" aria-label="Plus tard" onClick={dismiss}><Icon name="x" size={18} /></button>
      </div>
    </div>
  );
}
