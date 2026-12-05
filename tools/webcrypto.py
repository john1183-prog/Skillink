"""Does this browser verify Ed25519 signatures with WebCrypto (decision E4)? Browser-side verification is optional,
so "not supported" is an acceptable answer; a wrong answer (accepting a tampered token) is not.
Usage: python3 tools/webcrypto.py [chromium|firefox|webkit ...]   Prints one line per browser; exits 1 on a wrong answer."""
import json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright

PORT = 18124
BASE = f'http://127.0.0.1:{PORT}'
fixture = json.loads(subprocess.check_output(['node', 'tools/webcrypto-fixture.mjs']))
env = {**os.environ, 'DATA_DIR': '/tmp/webcrypto-data', 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory'}
server = subprocess.Popen(['node', 'server/main.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.5)

PAGE_JS = """async ({token, tampered, jwk}) => {
  const out = {secure: window.isSecureContext, subtle: !!(window.crypto && crypto.subtle)};
  if (!out.subtle) return {...out, support: 'no-subtle'};
  const b = (s) => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
  try {
    const key = await crypto.subtle.importKey('jwk', jwk, {name: 'Ed25519'}, false, ['verify']);
    const check = (t) => { const [h, p, s] = t.split('.'); return crypto.subtle.verify('Ed25519', key, b(s), new TextEncoder().encode(h + '.' + p)); };
    const t0 = performance.now();
    const good = await check(token);
    const ms = performance.now() - t0;
    return {...out, support: 'yes', good, bad: await check(tampered), ms: Math.round(ms * 10) / 10};
  } catch (e) { return {...out, support: 'no', error: e.name}; }
}"""

wrong = []
try:
    with sync_playwright() as p:
        for name in (sys.argv[1:] or ['chromium']):
            try:
                b = getattr(p, name).launch()
            except Exception as e:
                print(f'{name}: could not launch ({str(e).splitlines()[0][:60]})'); continue
            page = b.new_page()
            page.goto(BASE + '/')
            r = page.evaluate(PAGE_JS, {'token': fixture['token'], 'tampered': fixture['tampered'], 'jwk': fixture['publicJwk']})
            ok = r['support'] != 'yes' or (r['good'] is True and r['bad'] is False)
            print(f"{name} {b.version}: Ed25519 {r['support']}" + (f", valid token {'accepted' if r['good'] else 'REJECTED'}, tampered {'REJECTED' if not r['bad'] else 'ACCEPTED'}, {r['ms']} ms" if r['support'] == 'yes' else f" ({r.get('error', 'no subtle crypto')})") + ('' if ok else '  <-- WRONG ANSWER'))
            if not ok: wrong.append(name)
            b.close()
finally:
    server.terminate()
sys.exit(1 if wrong else 0)
