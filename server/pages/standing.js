// A badge's standing right now and whose name it carries (chat 9). The public pages and, since chat 11, a recruiter's checks both ask
// here, so what a recruiter is told can never differ from what the public page shows.
import { badgeStatus } from '../../web/js/shared/states.js';
import { statusList } from '../credentials/badges.js';
import { keySet } from '../credentials/keys.js';
import { verifyBadge } from '../lib/jws.js';
import { logError } from '../lib/log.js';
import { loadContent } from '../content/load.js';
import { cleanName, fmtDate } from './html.js';

const WORD = { valid: 'Verified', expiring: 'Expiring soon', expired: 'Expired', revoked: 'Revoked', superseded: 'Replaced', unchecked: 'Could not be checked' };
const COUNTS = new Set(['valid', 'expiring']);
const PROOF_NOTE = { online_quiz_unsupervised: 'Online quiz, not supervised: nobody watched the person take it.' };

export { WORD, COUNTS, PROOF_NOTE };
// The sentence under a badge, in plain text. server/pages/public.js says the same in HTML, with the date in a time tag.
export const detailPlain = (state, expiresAt) => ({
  valid: `Valid until ${fmtDate(expiresAt)}`, expiring: `Ends ${fmtDate(expiresAt)}`, expired: `Ended ${fmtDate(expiresAt)}`,
  revoked: 'Skillink has withdrawn this badge. It no longer counts.', superseded: 'The holder has a newer badge for this skill.',
}[state] ?? 'Skillink could not check this badge just now. Do not rely on it. Try again later.');
export const skillName = (id) => loadContent().skills.find((s) => s.id === id)?.name ?? id;
export function verdict(states) {
  const ok = states.filter((x) => COUNTS.has(x)).length, bad = states.filter((x) => x === 'unchecked').length;
  if (!ok && bad) return 'These badges could not be checked right now';
  const head = ok ? `${ok} ${ok === 1 ? 'skill' : 'skills'} verified` : 'No current badges';
  return bad ? `${head}. ${bad} could not be checked` : head;
}

export function createStanding(ctx) {
  // One badge, three questions: does the database say it counts, does its signature and the status list agree, and is it this badge's own token.
  function check(row, t, keys, list) {
    let state = badgeStatus({ expiresAt: row.expires_at, revokedAt: row.revoked_at, supersededBy: row.superseded_by }, t);
    let r;
    try { r = verifyBadge(row.jws, keys, { now: t, statusList: list }); } catch { r = { ok: false, reason: 'error' }; }
    const signed = r.ok || ['expired', 'revoked', 'status_unavailable', 'not_yet_valid'].includes(r.reason);
    if (state === 'valid' || state === 'expiring') {
      const p = r.payload;
      if (r.ok) {
        const bound = p.jti === row.id && p.vc?.credentialSubject?.achievement?.id === `skillink:skill:${row.skill_id}` && p.vc?.credentialStatus?.statusListIndex === row.seq;
        if (!bound) { state = 'unchecked'; logError('page', new Error('a badge token does not belong to its record')); }
      } else if (r.reason === 'revoked') state = 'revoked';
      else if (r.reason === 'expired') state = 'expired';
      else { state = 'unchecked'; if (r.reason !== 'status_unavailable') logError('page', new Error(`a badge failed its check: ${r.reason}`)); }
    }
    return { state, signed, listRead: r.reason !== 'status_unavailable' };
  }
  function checker() {
    let keys; try { keys = keySet(ctx); } catch { keys = new Map(); }
    let list = null; try { list = statusList(ctx).token; } catch { /* no usable list: badges come back as could not be checked */ }
    const t = ctx.now();
    return (row) => check(row, t, keys, list);
  }
  const nameOf = (userId) => { try { return cleanName(JSON.parse(ctx.db.prepare('SELECT profile FROM users WHERE id = ?').get(userId)?.profile ?? '{}').name); } catch { return ''; } };
  return { checker, nameOf };
}
