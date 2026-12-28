import { createHash } from 'node:crypto';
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
    // For a slow check such as a password: the try is counted before it starts, so a burst cannot slip past the limit,
    // and handed back with give() when it turns out to be right.
    take(key, limit, windowMs) {
      if (!this.check(key, limit)) return false;
      this.record(key, windowMs);
      return true;
    },
    give(key) {
      const b = buckets.get(key);
      if (b && b.count > 0) b.count -= 1;
    },
  };
}

// The same limiter kept in SQLite, so counters survive a restart (E6). Keys are hashed before they are stored.
export function createSqlLimiter(db, now = Date.now) {
  const id = (key) => createHash('sha256').update(key).digest('hex');
  const get = db.prepare('SELECT count, reset_at FROM rate_buckets WHERE key = ?');
  const put = db.prepare('INSERT INTO rate_buckets (key, count, reset_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET count = excluded.count, reset_at = excluded.reset_at');
  const del = db.prepare('DELETE FROM rate_buckets WHERE key = ?');
  const sweep = db.prepare('DELETE FROM rate_buckets WHERE reset_at <= ?');
  const less = db.prepare('UPDATE rate_buckets SET count = count - 1 WHERE key = ? AND count > 0');
  let calls = 0;
  function bump(key, windowMs) {
    const t = now();
    const k = id(key);
    const b = get.get(k);
    const fresh = !b || t >= b.reset_at;
    const count = (fresh ? 0 : b.count) + 1;
    put.run(k, count, fresh ? t + windowMs : b.reset_at);
    if (++calls % 200 === 0) sweep.run(t);
    return count;
  }
  const check = (key, limit) => {
    const b = get.get(id(key));
    return !b || now() >= b.reset_at || b.count < limit;
  };
  return {
    allow: (key, limit, windowMs) => bump(key, windowMs) <= limit,
    check,
    record: (key, windowMs) => { bump(key, windowMs); },
    reset: (key) => { del.run(id(key)); },
    take(key, limit, windowMs) {
      if (!check(key, limit)) return false;
      bump(key, windowMs);
      return true;
    },
    give: (key) => { less.run(id(key)); },
  };
}
