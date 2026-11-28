// Salle de visio intégrée (Daily Prebuilt dans une iframe), commune au client et au cockpit
import React, { useCallback, useEffect, useState } from 'react';
import { get } from '../../lib/api';
import { fmtDateTime, fmtTime } from '../../lib/util';
import { Button, ButtonLink, Card, ErrorBox, Loading, Notice, PageHeader } from '../../ui/kit';

export default function Visio({ id, admin = false }) {
  const base = admin ? '/admin/appointments' : '/me/appointments';
  const back = admin ? '/cockpit/agenda' : '/app/rdv';
  const [state, setState] = useState({ loading: true, data: null, error: null });

  const load = useCallback(async () => {
    setState({ loading: true, data: null, error: null });
    try { setState({ loading: false, data: await get(`${base}/${encodeURIComponent(id)}/video`), error: null }); }
    catch (e) { setState({ loading: false, data: null, error: e }); }
  }, [base, id]);
  useEffect(() => { load(); }, [load]);

  // Salle pas encore ouverte : nouvel essai automatique à l'heure d'ouverture
  const opensAt = state.error && state.error.status === 425 && state.error.details ? state.error.details.opens_at : null;
  useEffect(() => {
    if (!opensAt) return undefined;
    const wait = new Date(opensAt).getTime() - Date.now() + 1000;
    const t = setTimeout(load, Math.min(Math.max(wait, 1000), 2147483647));
    return () => clearTimeout(t);
  }, [opensAt, load]);

  const a = state.data && state.data.appointment;
  const title = a ? (a.kind === 'bilan' ? 'Bilan nutritionnel en visio' : 'Consultation de suivi en visio') : 'Visio';
  const subtitle = a ? `${fmtDateTime(a.starts_at)}${admin && a.client_name ? ' · ' + a.client_name : ''}` : null;

  return (
    <div className="page visio-page">
      <PageHeader title={title} subtitle={subtitle} back={back}
        actions={a && admin ? <ButtonLink to={`/cockpit/clients/${a.client_id}?tab=consultations`} variant="secondary" size="sm" icon="invoice">Dossier</ButtonLink> : null} />
      {state.loading ? <Loading label="Ouverture de la salle…" /> : null}
      {opensAt ? (
        <Card>
          <Notice title="La salle n'est pas encore ouverte">
            Elle ouvrira à {fmtTime(opensAt)} ({fmtDateTime(opensAt)}). Laissez cette page ouverte : vous entrerez automatiquement.
          </Notice>
        </Card>
      ) : null}
      {state.error && !opensAt ? <ErrorBox error={state.error} retry={state.error.status >= 500 ? load : undefined} /> : null}
      {state.data ? (
        <>
          <div className="visio-frame">
            <iframe
              title="Salle de visio"
              src={state.data.url}
              allow="camera; microphone; fullscreen; display-capture; autoplay"
              referrerPolicy="no-referrer"
            />
          </div>
          <p className="muted small visio-help">
            Autorisez la caméra et le micro quand votre navigateur le demande. Un souci ? <Button variant="ghost" size="sm" onClick={load}>Recharger la salle</Button>
          </p>
        </>
      ) : null}
    </div>
  );
}
