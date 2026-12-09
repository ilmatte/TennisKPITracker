import './Share.css';
import { useState } from 'react';
import { buildEmailShareLink, describeResource, formatShareMoment, groupShares, RESOURCE_LABELS } from '../features/shares/shareState';
import { readShareLink } from '../features/shares/shareStorage';
import type { ShareRow, ShareState } from '../features/shares/types';
import { CopyIcon, LinkIcon, MailIcon } from './sharingIcons';

const GROUPS: { state: ShareState; title: string; badge: string }[] = [
  { state: 'active', title: 'ATTIVE', badge: 'Attiva' },
  { state: 'expired', title: 'SCADUTE', badge: 'Scaduta' },
  { state: 'revoked', title: 'REVOCATE', badge: 'Revocata' },
];

/** The link that can be copied again: an email share's link (not a secret), a public link only on the device that
 *  created it (only the token hash is on the server). */
function copyableLink(share: Pick<ShareRow, 'id' | 'mode'>): string | null {
  return share.mode === 'email' ? buildEmailShareLink(share.id) : readShareLink(share.id);
}

/** Condivisioni › "Link condivisi": the read-only shares created, grouped as Attive, Scadute and Revocate. */
export function SharedLinksCard({ shares, loading, currentUserId, disabled, busy, onCopy, onRevoke }: {
  shares: ShareRow[];
  loading: boolean;
  currentUserId: string | null;
  disabled: boolean;
  busy: boolean;
  onCopy: (link: string) => void;
  onRevoke: (share: ShareRow) => Promise<void>;
}) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const groups = groupShares(shares);
  const activeCount = groups.active.length;
  return <section className="shr-card tight" aria-labelledby="shs-links-title">
    <h2 className="shr-card-title" id="shs-links-title">Link condivisi<span className="shr-count" aria-label={`${activeCount} attive`}>{activeCount}</span></h2>
    <p className="shr-text" style={{ marginTop: -4 }}>Statistiche e KPI condivisi in sola lettura. Si creano con il pulsante Condividi nelle schermate Statistiche e KPI.</p>
    {loading && !shares.length && <div className="shr-empty" aria-busy="true">Caricamento…</div>}
    {!loading && !shares.length && <div className="shr-empty">Nessuna condivisione creata.</div>}
    {GROUPS.map(group => groups[group.state].length > 0 && <div key={group.state} role="group" aria-label={group.title}>
      <h3 className="shs-group-title">{group.title} · {groups[group.state].length}</h3>
      {groups[group.state].map(share => {
        const link = group.state === 'active' ? copyableLink(share) : null;
        const confirming = confirmId === share.id;
        const panelId = `shs-revoke-${share.id}`;
        return <div className="shs-item" key={share.id}>
          <div className="shs-item-head">
            <span className="shr-invite-icon" aria-hidden="true">{share.mode === 'link' ? <LinkIcon size={20} /> : <MailIcon />}</span>
            <div className="shr-member-text">
              <div className="shs-item-title">{RESOURCE_LABELS[share.resource_type]}</div>
              <div className="shs-item-meta">{describeResource(share.resource_type, share.summary)}</div>
              <div className="shs-badges">
                <span className={`shs-badge ${group.state}`}>{group.badge}</span>
                <span className="shs-badge">{share.mode === 'link' ? 'Link pubblico' : `Email · ${share.recipient_email}`}</span>
                {share.owner_id !== currentUserId && <span className="shs-badge">di {share.owner_name || 'un collaboratore'}</span>}
              </div>
              <div className="shs-item-meta">
                {group.state === 'revoked' && share.revoked_at ? `Revocata il ${formatShareMoment(share.revoked_at)}`
                  : share.expires_at ? `${group.state === 'expired' ? 'Scaduta' : 'Scade'} il ${formatShareMoment(share.expires_at)}`
                  : 'Nessuna scadenza'}
                {' · '}
                {share.last_accessed_at
                  ? `Ultimo accesso ${formatShareMoment(share.last_accessed_at)} (${share.access_count} ${share.access_count === 1 ? 'apertura' : 'aperture'})`
                  : 'Mai aperta'}
              </div>
            </div>
          </div>
          {group.state === 'active' && <>
            <div className="shs-item-actions">
              <button className="shr-btn light" disabled={!link} onClick={() => link && onCopy(link)}
                title={link ? undefined : 'Il link si può copiare solo dal dispositivo che l’ha creato'}><CopyIcon />Copia link</button>
              <button className="shr-btn cancel" disabled={disabled} aria-expanded={confirming} aria-controls={confirming ? panelId : undefined}
                onClick={() => setConfirmId(confirming ? null : share.id)}>Revoca</button>
            </div>
            {!link && share.mode === 'link' && <div className="shs-item-meta">Il link si può copiare solo dal dispositivo che l’ha creato: per mandarlo da qui crea una nuova condivisione.</div>}
            {confirming && <div className="shr-confirm" id={panelId} style={{ marginTop: 10 }}>
              <p>Revocare la condivisione? {share.mode === 'link' ? 'Il link smette di funzionare subito per tutti.' : `${share.recipient_email} non la vedrà più.`}</p>
              <div className="shr-two">
                <button className="shr-btn outline" onClick={() => setConfirmId(null)}>Annulla</button>
                <button className="shr-btn danger" disabled={disabled} onClick={() => void onRevoke(share).then(() => setConfirmId(null))}>
                  {busy ? 'Attendi…' : 'Revoca'}
                </button>
              </div>
            </div>}
          </>}
        </div>;
      })}
    </div>)}
  </section>;
}
