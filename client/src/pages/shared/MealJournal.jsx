import React, { useState } from 'react';
import { fmtDay, fmtTime, slotLabel, SLOTS } from '../../lib/util';
import { Button, Card, Empty, Textarea, askConfirm } from '../../ui/kit';
import { Icon } from '../../ui/icons';

// Journal des repas regroupé par jour. Partagé : client (suppression) et cockpit (commentaire).
const SLOT_ORDER = Object.fromEntries(SLOTS.map((s, i) => [s.key, i]));

export function groupByDay(logs) {
  const days = new Map();
  for (const l of logs) {
    if (!days.has(l.eaten_on)) days.set(l.eaten_on, []);
    days.get(l.eaten_on).push(l);
  }
  return [...days.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, items]) => [day, items.sort((a, b) => SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot] || (a.created_at < b.created_at ? -1 : 1))]);
}

function CommentForm({ log, onComment, busy }) {
  const [text, setText] = useState(log.comment || '');
  const [open, setOpen] = useState(false);
  if (!open) {
    return <Button variant="ghost" size="sm" icon="message" onClick={() => setOpen(true)}>{log.comment ? 'Modifier mon conseil' : 'Commenter'}</Button>;
  }
  return (
    <form className="stack journal-comment-form" onSubmit={async (e) => { e.preventDefault(); await onComment(log, text.trim()); setOpen(false); }}>
      <Textarea aria-label="Votre conseil" placeholder="Ex. Très bien ! Ajoutez une portion de légumes au dîner." value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row-actions">
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Annuler</Button>
        <Button type="submit" size="sm" icon="send" loading={busy}>Envoyer</Button>
      </div>
    </form>
  );
}

export default function MealJournal({ logs, onDelete, onComment, busy, practitioner = 'Annick', emptyText }) {
  if (!logs.length) return <Empty icon="camera" title="Aucun repas noté sur cette période">{emptyText}</Empty>;
  return (
    <div className="stack">
      {groupByDay(logs).map(([day, items]) => (
        <Card key={day} title={<span className="journal-day">{fmtDay(day)}</span>} pad={false}>
          <ul className="list">
            {items.map((l) => (
              <li key={l.id} className="list-row journal-row">
                {l.photo ? (
                  <a href={`/api/files/${l.photo}`} target="_blank" rel="noreferrer" className="journal-photo">
                    <img src={`/api/files/${l.photo}`} alt={`Photo du ${slotLabel(l.slot).toLowerCase()}`} loading="lazy" />
                  </a>
                ) : <span className="list-icon"><Icon name="menu" size={18} /></span>}
                <div className="grow">
                  <strong>{slotLabel(l.slot)}</strong> <span className="muted small">· noté à {fmtTime(l.created_at)}</span>
                  {l.note ? <p className="journal-note">{l.note}</p> : null}
                  {l.comment ? (
                    <p className="journal-advice"><Icon name="leaf" size={14} /> <strong>{practitioner} :</strong> {l.comment}</p>
                  ) : null}
                  {onComment ? <CommentForm log={l} onComment={onComment} busy={busy} /> : null}
                </div>
                {onDelete ? (
                  <button type="button" className="icon-btn" aria-label={`Supprimer le ${slotLabel(l.slot).toLowerCase()} du ${fmtDay(day)}`}
                    onClick={async () => { if (await askConfirm({ title: 'Supprimer ce repas ?', message: 'Le repas et sa photo seront retirés de votre journal.', confirmLabel: 'Supprimer', danger: true })) onDelete(l); }}>
                    <Icon name="x" size={18} />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
