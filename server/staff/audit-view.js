// The audit-log viewer (chat 10). Administrators only. The first page of a search is itself logged, so reading the trail leaves a trail.
import { HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { toCsv } from '../lib/csv.js';

const SAFE = /^[A-Za-z0-9_.:-]{1,80}$/;
const json = (s) => { try { return JSON.parse(s); } catch { return {}; } };
function filters(q) {
  const out = {};
  for (const [k, col] of [['action', 'action'], ['subjectType', 'subject_type'], ['subjectId', 'subject_id']]) {
    const v = q[k];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'string' || !SAFE.test(v)) throw new HttpError(400, 'bad_filter', 'Use letters, numbers, dots and dashes only in a filter.');
    out[col] = v;
  }
  return out;
}
const rowOf = (r) => ({ seq: r.seq, at: r.at, actorId: r.actor_id, actorRole: r.actor_role, action: r.action, subjectType: r.subject_type, subjectId: r.subject_id, detail: json(r.detail) });

export function listAudit(ctx, actor, q = {}) {
  const { db } = ctx;
  const f = filters(q);
  const cur = q.cursor === undefined || q.cursor === '' || q.cursor === null ? null : /^\d{1,15}$/.test(String(q.cursor)) ? Number(q.cursor) : NaN;
  if (Number.isNaN(cur)) throw new HttpError(400, 'bad_cursor', 'That page marker is not valid. Start again from the newest.');
  const n = Math.min(Math.max(Number.parseInt(q.limit, 10) || 50, 1), 200);
  const where = [...Object.keys(f).map((c) => `${c} = ?`), ...(cur ? ['seq < ?'] : [])];
  const rows = db.prepare(`SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY seq DESC LIMIT ?`).all(...Object.values(f), ...(cur ? [cur] : []), n + 1);
  if (!cur) audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'audit.read', subjectType: 'audit', subjectId: 'search', detail: { filters: f } });
  const page = rows.slice(0, n);
  return { items: page.map(rowOf), next: rows.length > n ? String(page[n - 1].seq) : null };
}

// A spreadsheet export of the same search, up to 5,000 rows. Reasons are typed by people, so every cell is neutralised (E40).
export function auditCsv(ctx, actor, q = {}) {
  const { db } = ctx;
  const f = filters(q);
  const rows = db.prepare(`SELECT * FROM audit_log ${Object.keys(f).length ? 'WHERE ' + Object.keys(f).map((c) => `${c} = ?`).join(' AND ') : ''} ORDER BY seq DESC LIMIT 5000`).all(...Object.values(f));
  audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'audit.exported', subjectType: 'audit', subjectId: 'csv', detail: { filters: f, rows: rows.length } });
  return toCsv(['seq', 'at', 'actor_id', 'actor_role', 'action', 'subject_type', 'subject_id', 'detail'],
    rows.map((r) => [r.seq, new Date(r.at).toISOString(), r.actor_id ?? '', r.actor_role, r.action, r.subject_type, r.subject_id, r.detail]));
}
