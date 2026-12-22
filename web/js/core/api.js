// JSON fetch helper. Never throws: a network failure comes back as status 0 (offline or unreachable).
export async function api(path, { method = 'GET', body } = {}) {
  try {
    const res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await res.json().catch(() => null) : null;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

// Keep each screen's own offline and fallback wording while sharing the server-message lookup.
export const apiMessage = (r, offline, fallback) => r.status === 0 ? offline : r.data?.error?.message || fallback;
