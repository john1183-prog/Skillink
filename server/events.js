// Usage counts (E18): a name, a day and a browser family, added up. No user id, no cookie, no address is kept.
export const APP_EVENTS = ['first_answer_90s', 'first_answer_5m', 'first_answer_later', 'practice_done', 'practice_done_offline', 'app_error'];
// Counted here, where they happen, so nobody outside can inflate them. Drop-off is exam_start less exam_submit.
export const SERVER_EVENTS = ['signup', 'exam_start', 'exam_submit'];

export function browserFamily(userAgent = '') {
  const ua = String(userAgent);
  const found = [['opera-mini', /Opera Mini/], ['samsung', /SamsungBrowser/], ['opera', /OPR\/|Opera/], ['edge', /Edg/], ['firefox', /Firefox|FxiOS/], ['chrome', /Chrome|CriOS/], ['safari', /Safari/]]
    .find(([, re]) => re.test(ua));
  return found ? found[0] : 'other';
}

// A count must never fail the thing being counted.
export function countEvent({ db, now }, name, userAgent) {
  try {
    db.prepare('INSERT INTO event_counts (day, name, browser, n) VALUES (?, ?, ?, 1) ON CONFLICT(day, name, browser) DO UPDATE SET n = n + 1')
      .run(new Date(now()).toISOString().slice(0, 10), name, browserFamily(userAgent));
  } catch { /* lose the count, not the request */ }
}
