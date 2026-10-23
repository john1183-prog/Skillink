// In-process rate limiter (fixed windows). Fine for one server; it resets on restart.
export function createLimiter(now = Date.now) {
  const buckets = new Map();
  function sweep(t) {
    for (const [key, b] of buckets) if (t >= b.reset) buckets.delete(key);
  }
  return {
    // True while the key is within `limit` calls per `windowMs`.
    allow(key, limit, windowMs) {
      const t = now();
      let b = buckets.get(key);
      if (!b || t >= b.reset) {
        b = { count: 0, reset: t + windowMs };
        buckets.set(key, b);
      }
      b.count += 1;
      if (buckets.size > 20000) sweep(t);
      return b.count <= limit;
    },
    // For counting only failures: check() reads, record() counts one, reset() forgets the key.
    check(key, limit) {
      const b = buckets.get(key);
      return !b || now() >= b.reset || b.count < limit;
    },
    record(key, windowMs) {
      const t = now();
      let b = buckets.get(key);
      if (!b || t >= b.reset) {
        b = { count: 0, reset: t + windowMs };
        buckets.set(key, b);
      }
      b.count += 1;
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}
