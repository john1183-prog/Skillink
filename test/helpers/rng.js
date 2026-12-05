// Seeded random numbers for property tests (E15): the same seed gives the same run, so a failure can be replayed.
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  next.pick = (arr) => arr[next.int(arr.length)];
  next.shuffle = (arr) => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) { const j = next.int(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  };
  return next;
}

// A random acyclic skill graph: skill i may only depend on skills with a smaller number.
export function randomGraph(rand, n, maxPrereqs = 3) {
  const ids = Array.from({ length: n }, (_, i) => `s${String(i).padStart(3, '0')}`);
  return ids.map((id, i) => ({
    id,
    importance: 1 + rand.int(5),
    prereqs: i === 0 ? [] : [...new Set(Array.from({ length: rand.int(maxPrereqs + 1) }, () => ids[rand.int(i)]))],
  }));
}
