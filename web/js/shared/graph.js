// The skill graph (design lock, section 1): skills with an importance and the skills they build on.
// Pure and dependency-free; the server imports it by path and the browser serves it as a module.
// Careers and jobs are just lists of skill ids, checked against this graph by assess.js.

export class GraphError extends Error {
  constructor(code, detail = {}) {
    super(code);
    this.name = 'GraphError';
    this.code = code;
    if (detail.id !== undefined) this.id = detail.id;
    if (detail.path) this.path = detail.path;
  }
}

export const IMPORTANCE = { min: 1, max: 5, fallback: 3 };

// skills: [{ id, importance?: 1..5 (default 3), prereqs?: [id] }].
// Returns { byId: Map(id -> { id, importance, prereqs }), topo: [id] }, with prerequisites before the skills
// that need them. Throws GraphError with a code for every fault, and for a cycle also the path that forms it.
export function buildIndex(skills) {
  if (!Array.isArray(skills)) throw new GraphError('bad_graph');
  const byId = new Map();
  for (const raw of skills) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || raw.id === '') throw new GraphError('bad_id');
    if (byId.has(raw.id)) throw new GraphError('duplicate_skill', { id: raw.id });
    const importance = raw.importance === undefined ? IMPORTANCE.fallback : raw.importance;
    if (!Number.isInteger(importance) || importance < IMPORTANCE.min || importance > IMPORTANCE.max) throw new GraphError('bad_importance', { id: raw.id });
    const prereqs = raw.prereqs === undefined ? [] : raw.prereqs;
    if (!Array.isArray(prereqs) || prereqs.some((p) => typeof p !== 'string')) throw new GraphError('bad_prereqs', { id: raw.id });
    byId.set(raw.id, { id: raw.id, importance, prereqs: [...new Set(prereqs)] });
  }
  const waiting = new Map(); // skill -> how many of its prerequisites are not placed yet
  const needers = new Map(); // skill -> the skills that need it
  for (const s of byId.values()) {
    waiting.set(s.id, s.prereqs.length);
    for (const p of s.prereqs) {
      if (!byId.has(p)) throw new GraphError('unknown_prereq', { id: s.id });
      if (!needers.has(p)) needers.set(p, []);
      needers.get(p).push(s.id);
    }
  }
  const topo = [];
  const ready = [...byId.keys()].filter((id) => waiting.get(id) === 0);
  while (ready.length) {
    const id = ready.pop();
    topo.push(id);
    for (const n of needers.get(id) ?? []) {
      waiting.set(n, waiting.get(n) - 1);
      if (waiting.get(n) === 0) ready.push(n);
    }
  }
  if (topo.length !== byId.size) throw new GraphError('cycle', { path: findCycle(byId, new Set(topo)) });
  return { byId, topo };
}

// Every skill left over after the ordering has a prerequisite that is also left over, so walking those links
// must come back to a skill already seen. That stretch is a cycle.
function findCycle(byId, placed) {
  const start = [...byId.keys()].find((id) => !placed.has(id));
  const seenAt = new Map();
  const walk = [];
  let cur = start;
  while (!seenAt.has(cur)) {
    seenAt.set(cur, walk.length);
    walk.push(cur);
    cur = byId.get(cur).prereqs.find((p) => !placed.has(p));
  }
  return [...walk.slice(seenAt.get(cur)), cur];
}
