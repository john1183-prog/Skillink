// Wording, links and small rules for badges and sharing. Pure, so it is tested without a browser.
export const PROOF_LABEL = { online_quiz_unsupervised: 'Online quiz, not supervised' };
export const IDENTITY_LABEL = { email: 'Email verified', school_email: 'School email verified' };
export const EXPIRY_CHOICES = [{ days: 1, label: '1 day' }, { days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }];
export const DEFAULT_EXPIRY_DAYS = 30;

export const dateOf = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const proofLabel = (p) => PROOF_LABEL[p] ?? 'Online quiz';
export const identityLabel = (i) => IDENTITY_LABEL[i] ?? 'Email verified';
export const howVerified = (b) => `${proofLabel(b.proofLevel)} · ${identityLabel(b.identityLevel)}`;
export const sharable = (b) => b.status === 'valid' || b.status === 'expiring';

// One sentence about where a badge stands, for the passport and the badge screen.
export function standing(b) {
  switch (b.status) {
    case 'valid': return `Valid until ${dateOf(b.expiresAt)}`;
    case 'expiring': return `Expires ${dateOf(b.expiresAt)}. Take the exam again to renew it.`;
    case 'expired': return `Expired on ${dateOf(b.expiresAt)}. Take the exam again to get a new badge.`;
    case 'revoked': return 'Skillink has withdrawn this badge. It no longer counts and links to it will say so.';
    case 'superseded': return 'You have a newer badge for this skill.';
    default: return '';
  }
}

// The link as a person is told about it: when it ends and how often it was opened, never by whom.
export function linkLine(l, now) {
  const opened = l.opens === 0 ? 'not opened yet' : `opened ${l.opens} time${l.opens === 1 ? '' : 's'}`;
  if (l.status === 'revoked') return `Revoked · ${opened}`;
  if (l.status === 'expired' || l.expiresAt <= now) return `Ended ${dateOf(l.expiresAt)} · ${opened}`;
  return `Works until ${dateOf(l.expiresAt)} · ${opened}`;
}

// The print view and the QR view are the public page of the same link (E87). Paths on our own address, so nothing here builds a host.
export const printPath = (id) => `/p/${encodeURIComponent(id)}?print`;
export const qrPath = (id) => `/p/${encodeURIComponent(id)}?qr`;
export const shareText = (url) => `My verified skills on Skillink: ${url}`;
export const whatsappUrl = (text) => 'https://wa.me/?text=' + encodeURIComponent(text);
// The server answers with a path unless it was told its public address; either way the link people get is absolute.
export const absoluteUrl = (url, origin) => new URL(url, origin).href;

// What the roadmap needs from the passport: one entry per skill, in the shape states.js reads.
export function badgeMap(passport) {
  const out = {};
  for (const s of passport?.skills ?? []) {
    if (s?.badge && typeof s.skillId === 'string') out[s.skillId] = { id: s.badge.id, expiresAt: s.badge.expiresAt, revokedAt: s.badge.status === 'revoked' ? s.badge.issuedAt : null };
  }
  return out;
}
export const verifiedCount = (passport) => (passport?.skills ?? []).filter((s) => s.state === 'verified' || s.state === 'expiring').length;
