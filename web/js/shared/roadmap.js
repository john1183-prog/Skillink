// The roadmap for one career: required skills in learning order, each with its state, the readiness number and the
// next skill. One calculation (ruling 2): it goes through assess.js, and states come from evidence, never from claims.
import { buildIndex } from './graph.js';
import { assess, statesFor } from './assess.js';
import { evidence } from './practice.js';

// logs: { skillId: [answers] } from this device. badges: { skillId: { expiresAt, ... } } from the server (chat 8).
export function roadmap(catalog, careerId, logs = {}, now = Date.now(), badges = {}) {
  const career = catalog.careers.find((c) => c.id === careerId);
  if (!career) return null;
  const index = buildIndex(catalog.skills);
  const ids = [...career.required, ...career.preferred];
  const ev = Object.fromEntries(ids.map((id) => [id, { ...evidence(logs[id] ?? []), badge: Object.hasOwn(badges, id) ? badges[id] : null }]));
  const states = statesFor(ids, ev, now);
  const a = assess(index, career.required, states);
  const byId = new Map(catalog.skills.map((s) => [s.id, s]));
  const row = (id, required) => ({ ...byId.get(id), required, state: states[id], evidence: ev[id] });
  return {
    career,
    states,
    skills: a.order.map((id) => row(id, true)),
    preferred: career.preferred.map((id) => row(id, false)),
    next: a.next,
    renew: a.renew,
    coverage: a.coverage,
  };
}
