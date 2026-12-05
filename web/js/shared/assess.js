// One calculation (design lock, ruling 2): required skills minus verified skills. Point it at a career or a job and
// it gives the roadmap order, the gap, the next step and readiness. Pure functions over plain data, so the phone and
// the server give the same answer, online or off.
import { GraphError } from './graph.js';
import { skillState } from './states.js';

// A badge that is valid or about to expire still proves the skill. An expired one no longer does.
const PROVEN = new Set(['verified', 'expiring']);
const stateOf = (states, id) => (Object.hasOwn(states, id) ? states[id] : undefined);
const isProven = (states, id) => PROVEN.has(stateOf(states, id));

function checked(index, ids) {
  const out = [...new Set(ids)];
  for (const id of out) if (!index.byId.has(id)) throw new GraphError('unknown_skill', { id });
  return out;
}

// Order: prerequisites first, and among skills that are free to start, the most important first, then by id.
// The order ignores what the person has verified, so the roadmap never reshuffles under them. A prerequisite that
// the career does not require still orders the skills on either side of it.
function roadmapOrder(index, required) {
  const inSet = new Set(required);
  const nearest = new Map(); // skill -> the nearest required skills it builds on
  for (const id of index.topo) {
    const found = new Set();
    for (const p of index.byId.get(id).prereqs) {
      if (inSet.has(p)) found.add(p);
      else for (const q of nearest.get(p)) found.add(q);
    }
    nearest.set(id, found);
  }
  const waiting = new Map(required.map((id) => [id, nearest.get(id).size]));
  const needers = new Map(required.map((id) => [id, []]));
  for (const id of required) for (const p of nearest.get(id)) needers.get(p).push(id);
  const goesBefore = (a, b) => {
    const d = index.byId.get(a).importance - index.byId.get(b).importance;
    return d !== 0 ? d > 0 : a < b;
  };
  const free = required.filter((id) => waiting.get(id) === 0);
  const order = [];
  while (free.length) {
    let best = 0;
    for (let i = 1; i < free.length; i++) if (goesBefore(free[i], free[best])) best = i;
    const [id] = free.splice(best, 1);
    order.push(id);
    for (const n of needers.get(id)) {
      waiting.set(n, waiting.get(n) - 1);
      if (waiting.get(n) === 0) free.push(n);
    }
  }
  return order;
}

// index: from buildIndex. required: skill ids. states: { skillId: state } from statesFor or skillState.
export function assess(index, required, states = {}) {
  const req = checked(index, required);
  const order = roadmapOrder(index, req);
  const gap = order.filter((id) => !isProven(states, id));
  const renew = order.filter((id) => stateOf(states, id) === 'expiring');
  let count = 0, weight = 0, weightTotal = 0;
  for (const id of req) {
    const w = index.byId.get(id).importance;
    weightTotal += w;
    if (isProven(states, id)) { count++; weight += w; }
  }
  // Rounded down, so 100 is shown only when every skill is proven.
  const percent = weightTotal === 0 ? 0 : Math.floor((100 * weight) / weightTotal);
  return { order, gap, next: gap[0] ?? null, renew, coverage: { count, total: req.length, weight, weightTotal, percent } };
}

// A job lists the skills it requires and, optionally, ones it would like. Only the required skills make the
// number; preferred skills are reported beside it and never move it.
export function jobMatch(index, { required, preferred = [] }, states = {}) {
  const a = assess(index, required, states);
  const req = new Set(required);
  const extra = checked(index, preferred).filter((id) => !req.has(id));
  return {
    ...a.coverage,
    missing: a.gap,
    order: a.order,
    next: a.next,
    renew: a.renew,
    preferred: { count: extra.filter((id) => isProven(states, id)).length, total: extra.length },
  };
}

// Evidence per skill -> state per skill, by the same rules as skillState. Missing evidence means not started.
export function statesFor(ids, evidence, now) {
  return Object.fromEntries([...new Set(ids)].map((id) => [id, skillState(Object.hasOwn(evidence, id) ? evidence[id] : {}, now)]));
}
