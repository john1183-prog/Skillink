"""The public pages (chat 9) in a real Chromium with JavaScript switched off: the passport, print, QR, dead-link, check and information
pages at the eight widths of section 11 with the four checks, a hostile name, the verdict above the fold on a small phone, page weight,
first byte, the preview tags and image, the QR code decoded back to the link, and the print layout as a PDF.
Usage: python3 tools/pages.py [chromium|firefox|webkit ...]   Default is Chromium, which also runs the checks that need it (PDF, QR decode, preview, weight).
Firefox and WebKit run only the eight-width renders with the four checks (CI). Writes contact sheets to /tmp/pages. Exits 1 if any check fails.
Needs opencv-python-headless to decode the QR code; without it that one check is skipped and says so."""
import ast, gzip, io, json, os, re, shutil, sqlite3, statistics, subprocess, sys, time, urllib.error, urllib.request
from html.parser import HTMLParser
import a11y
from playwright.sync_api import sync_playwright
from PIL import Image
try:
    import cv2, numpy as np
except ImportError:
    cv2 = None

ENGINES = sys.argv[1:] or ['chromium']
PORT = 18128; BASE = f'http://127.0.0.1:{PORT}'; OUT = '/tmp/pages'; DATA = '/tmp/pages-data'
WIDTHS = (320, 390, 768, 1024, 1280, 1440, 1920, 2560)
shutil.rmtree(DATA, ignore_errors=True); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
subprocess.run(['node', 'scripts/stamp.js'], check=True, stdout=subprocess.DEVNULL)
env = {**os.environ, 'ROOT': 'dist', 'DATA_DIR': DATA, 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory', 'DEV_INBOX': '1', 'PUBLIC_URL': BASE, 'IP_PAGES_PER_MIN': '5000', 'SHOW_LEGAL_DRAFTS': '1'}  # this tool renders hundreds of pages from one address; rate limits have their own tests
server = subprocess.Popen(['node', 'server/main.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
failures = []
def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))
    if not ok: failures.append(name)
    if not ok and os.environ.get('GITHUB_ACTIONS'): print(('::error title=' + __file__.split('/')[-1] + ' check failed::' + name + ((' [' + str(detail)[:300] + ']') if detail else '')).replace('\n', ' ')[:900])
for _ in range(40):
    try: urllib.request.urlopen(BASE + '/version.json', timeout=1).read(); break
    except Exception: time.sleep(0.25)

# The checks the learning surface uses are read from tools/learning.py, so there is one copy; the clip check names this page's own parts.
src = open('tools/learning.py').read()
JS = {n: ast.literal_eval(re.search(n + r' = (""".*?""")', src, re.S).group(1)) for n in ('CONTRAST', 'MOTION', 'SMALL')}
CLIP = """() => { const w = window.innerWidth, bad = [];
  for (const el of document.querySelectorAll('.card, .b, h1, .verdict, .tag, .qr, .qrbox, .check input, .check button, .foot a, .brand')) {
    const r = el.getBoundingClientRect(); if (r.width && (r.left < -1 || r.right > w + 1)) bad.push(el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '..' + Math.round(r.right)); }
  return bad; }"""
TAPS = """() => [...document.querySelectorAll('.foot a, .brand, .check button, .check input')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 44).map((e) => e.className + e.tagName)"""

def db(sql, *a):
    c = sqlite3.connect(f'{DATA}/skillink.db', timeout=10); r = c.execute(sql, a).fetchall(); c.commit(); c.close(); return r
def call(method, path, body=None, cookie=None, accept_gzip=False):
    h = {'Sec-Fetch-Site': 'same-origin'}
    if body is not None: h['Content-Type'] = 'application/json'
    if cookie: h['Cookie'] = cookie
    if accept_gzip: h['Accept-Encoding'] = 'gzip'
    req = urllib.request.Request(BASE + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode())
    try: r = urllib.request.urlopen(req, timeout=15)
    except urllib.error.HTTPError as e: r = e
    raw = r.read(); enc = r.headers.get('Content-Encoding')
    return r.status, r.headers, (gzip.decompress(raw) if enc == 'gzip' else raw), len(raw)
def sign_in(email):
    call('POST', '/api/v1/auth/request', {'email': email})
    emails = json.loads(call('GET', '/api/dev/inbox')[2])['emails']
    code = re.search(r'\d{6}', [m for m in emails if m['to'] == email][-1]['subject']).group(0)
    st, hd, _, _ = call('POST', '/api/v1/auth/verify', {'email': email, 'code': code})
    return hd['Set-Cookie'].split(';')[0], db('SELECT id FROM users WHERE email = ?', email)[0][0]
def seed_pass(uid, skill, minutes=30):
    t = int(time.time() * 1000); aid = f'seed-{uid[:6]}-{skill}'
    db("INSERT INTO attempts (id, state, user_id, skill_id, bank_version, blueprint, pass_mark, issued_at, started_at, deadline_at, submitted_at, graded_at, final_at, score, passed, topics_to_review) VALUES (?, 'final', ?, ?, 1, '{}', 70, ?, ?, ?, ?, ?, ?, 90, 1, '[]')",
       aid, uid, skill, t - 3_600_000, t - 3_600_000, t - 1_800_000, t - 2_000_000, t - 2_000_000, t - minutes * 60_000)
    return aid
def person(email, name, skills):
    cookie, uid = sign_in(email)
    db('UPDATE users SET profile = ? WHERE id = ?', json.dumps({'name': name}), uid)
    ids = []
    for s in skills:
        aid = seed_pass(uid, s); call('GET', f'/api/v1/attempts/{aid}/result', cookie=cookie)  # opening the result issues the badge
        ids.append(db('SELECT id FROM badges WHERE attempt_id = ?', aid)[0][0])
    st, _, body, _ = call('POST', '/api/v1/shares', {'badgeIds': ids, 'expiresInDays': 30}, cookie)
    assert st == 201, body
    return ids, json.loads(body)['id']

ALL = json.loads(subprocess.run(['node', '-e', "import('./server/content/load.js').then(m=>console.log(JSON.stringify(m.loadContent().skills.map(s=>s.id))))"], capture_output=True, text=True, check=True).stdout)
HOSTILE = '"><script>alert(1)</script> \u202eevil & \'quotes\' ' + 'W' * 40
try:
    a_ids, A = person('amara@example.com', 'Amara Okafor', ALL[:4])
    now = int(time.time() * 1000)  # the four states on one page: current, ending soon, ended, withdrawn
    db('UPDATE badges SET expires_at = ? WHERE id = ?', now + 10 * 86_400_000, a_ids[1]); db('UPDATE badges SET issued_at = ?, expires_at = ? WHERE id = ?', now - 2 * 86_400_000, now - 86_400_000, a_ids[2]); db('UPDATE badges SET revoked_at = ?, revoke_reason = ? WHERE id = ?', now, 'checked by the pages tool', a_ids[3])
    h_ids, H = person('hostile@example.com', 'x', ALL[:1]); db('UPDATE users SET profile = ? WHERE email = ?', json.dumps({'name': HOSTILE}), 'hostile@example.com')
    b_ids, B = person('bulk@example.com', 'B' * 100, ALL)
    DEAD = 'Z' * 22
    PAGES = [('passport', f'/p/{A}'), ('hostile', f'/p/{H}'), ('print', f'/p/{A}?print'), ('qr', f'/p/{A}?qr'), ('dead', f'/p/{DEAD}'), ('verify', '/verify'),
             ('verify-result', f'/verify?code={a_ids[0]}'), ('badge', f'/b/{a_ids[0]}'), ('how', '/verify/how'), ('limits', '/verify/limits'), ('privacy', '/privacy'), ('terms', '/terms')]
    OPEN = {'passport': '.b', 'hostile': '.b', 'print': '.qr', 'qr': '.qr', 'dead': '.verdict', 'verify': '.check', 'verify-result': '.b', 'badge': '.b', 'how': 'h2', 'limits': 'h2', 'privacy': 'h2', 'terms': 'h2'}

    def four(pg, label):
        bad = pg.evaluate(JS['SMALL']); check(f'{label}: no text under 12 px', not bad, str(bad[:3]))
        check(f'{label}: no sideways scroll', pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
        bad = pg.evaluate(CLIP); check(f'{label}: nothing clipped', not bad, str(bad[:3]))
        bad = pg.evaluate(JS['CONTRAST']); check(f'{label}: text 4.5 to 1', not bad, str(bad[:3]))
        x = a11y.problems(pg); check(f'{label}: controls named, one main heading', not x, str(x[:4]))
        y = a11y.large_text(pg); check(f'{label}: readable at twice the text size', not y, str(y[:4]))
        m = pg.evaluate(JS['MOTION']); check(f'{label}: motion within 4b', m['loops'] == 0 and not m['bad'], str(m))
        bad = pg.evaluate(TAPS); check(f'{label}: links and buttons at least 44 px tall', not bad, str(bad[:3]))

    with sync_playwright() as p:
        browsers = {e: getattr(p, e).launch() for e in ENGINES}; browser = browsers.get('chromium')
        for engine, eb in browsers.items():
          tag = '' if engine == 'chromium' else f'-{engine}'
          for name, path in PAGES:
              shots = []
              for w in WIDTHS:
                  c = eb.new_context(viewport={'width': w, 'height': 900}, java_script_enabled=False); pg = c.new_page()
                  csp = []; pg.on('console', lambda m, csp=csp: csp.append(m.text) if m.type == 'error' and re.search(r'Content Security Policy|Refused to', m.text) else None)
                  pg.goto(BASE + path); pg.wait_for_selector(OPEN[name]); pg.wait_for_timeout(120)
                  four(pg, f'{name}{tag} @{w}')
                  if w == 390: check(f'{name}{tag}: no script element and nothing refused by the page policy', pg.locator('script').count() == 0 and not csp, str(csp[:2]))
                  f = f'{OUT}/{name}{tag}-{w}.png'; pg.screenshot(path=f, full_page=True); shots.append(f)
                  c.close()
              ims = [Image.open(f) for f in shots]; SH = 700; ims = [i.resize((max(1, int(i.width * SH / min(i.height, 4 * SH))), SH)) if i.height <= 4 * SH else i.crop((0, 0, i.width, 4 * SH)).resize((max(1, int(i.width * SH / (4 * SH))), SH)) for i in ims]
              sheet = Image.new('RGB', (max(sum(i.width for i in ims[:5]), sum(i.width for i in ims[5:])) + 40, SH * 2 + 10), 'white'); x = 0
              for i in ims[:5]: sheet.paste(i, (x, 0)); x += i.width + 8
              x = 0
              for i in ims[5:]: sheet.paste(i, (x, SH + 10)); x += i.width + 8
              sheet.save(f'{OUT}/sheet-{name}{tag}.png')

        if browser is None:
            for eb in browsers.values(): eb.close()
            print(f'\n{len(failures)} failed' if failures else '\nall checks passed'); sys.exit(1 if failures else 0)

        # -- what the passport says, and the verdict above the fold on a small phone
        c = browser.new_context(viewport={'width': 360, 'height': 640}, java_script_enabled=False); pg = c.new_page(); pg.goto(BASE + f'/p/{A}')
        text = pg.inner_text('main')
        check('the passport names the person, the verdict and the four states', all(w in text for w in ('Amara Okafor', '2 skills verified', 'Verified', 'Expiring soon', 'Expired', 'Revoked')), text[:200])
        check('revoked and ended badges do not count in the verdict', 'Skillink has withdrawn this badge. It no longer counts.' in text)
        box = pg.evaluate("() => { const v = document.querySelector('.verdict').getBoundingClientRect(), b = document.querySelector('.b').getBoundingClientRect(); return [v.bottom, b.bottom, innerHeight]; }")
        check('on a 360 by 640 phone the verdict and the first badge are on screen without scrolling', box[0] < box[2] and box[1] < box[2], str(box))
        check('the recruiter line points to the recruiter door', pg.locator('a[href="/hire/signin"]').count() == 1 and 'Hiring?' in text)
        c.close()
        c = browser.new_context(viewport={'width': 390, 'height': 800}, java_script_enabled=False); pg = c.new_page(); pg.goto(BASE + f'/p/{H}')
        html = pg.content(); parts = {'one bdi': pg.locator('h1 bdi').count() == 1, 'no script': pg.locator('script').count() == 0, 'bidi gone': '\u202e' not in html,
                                      'not raw': '<script>alert' not in html, 'escaped': '&lt;script&gt;alert(1)' in html}
        check('a hostile name is text: one bdi, no script, nothing evaluated, bidi override gone', all(parts.values()), f'{parts} {pg.locator("h1").inner_text()[:60]!r}')
        c.close()
        c = browser.new_context(viewport={'width': 390, 'height': 800}, color_scheme='dark', java_script_enabled=False); pg = c.new_page(); pg.goto(BASE + f'/p/{A}'); pg.wait_for_selector('.b')
        check('a phone set to dark mode still gets a readable page', not pg.evaluate(JS['CONTRAST']))
        c.close()

        # -- the QR code is the link, and it is on paper
        c = browser.new_context(viewport={'width': 1280, 'height': 900}, java_script_enabled=False); pg = c.new_page()
        want = f'{BASE}/p/{A}'
        if cv2 is None: print('SKIP the QR code decode: opencv-python-headless is not installed')
        for label, path in (('print view', f'/p/{A}?print'), ('QR view', f'/p/{A}?qr')):
            pg.goto(BASE + path); pg.wait_for_selector('svg.qr'); png = pg.locator('svg.qr').screenshot()
            if cv2 is not None:
                img = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE); got = ''
                for scale in (1, 2):
                    big = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_NEAREST)
                    got = cv2.QRCodeDetector().detectAndDecode(big)[0] or cv2.QRCodeDetectorAruco().detectAndDecode(big)[0]
                    if got: break
                check(f'the QR code on the {label} decodes to the link', got == want, got)
        pg.goto(BASE + f'/p/{A}'); check('on a normal screen the QR block stays out of the way', not pg.locator('.qrbox').is_visible())
        pg.emulate_media(media='print'); check('on paper the QR block shows and the footer links do not', pg.locator('.qrbox').is_visible() and not pg.locator('.foot').is_visible() and not pg.locator('.rec').is_visible())
        for label, path, most in (('three-badge passport', f'/p/{A}', 1), ('thirteen-badge passport', f'/p/{B}?print', 3)):
            pg.goto(BASE + path); pdf = pg.pdf(format='A4'); pages = len(re.findall(rb'/Type\s*/Page[^s]', pdf))
            check(f'the {label} prints on at most {most} A4 page{"s" if most > 1 else ""}', 1 <= pages <= most, str(pages))
        c.close()

        # -- the dead page is one page; the preview tags and image
        codes = {call('GET', f'/p/{x}')[0] for x in (DEAD, 'abc', '%E0%A4%A')}; bodies = {call('GET', f'/p/{x}')[2] for x in (DEAD, 'abc', '%E0%A4%A')}
        check('a dead, a malformed and a broken-escape link are one 404 page', codes == {404} and len(bodies) == 1)
        class Meta(HTMLParser):
            def __init__(self): super().__init__(); self.m = {}
            def handle_starttag(self, tag, a):
                a = dict(a)
                if tag == 'meta' and (a.get('property') or a.get('name')): self.m[a.get('property') or a.get('name')] = a.get('content', '')
        st, hd, body, _ = call('GET', f'/p/{A}'); mp = Meta(); mp.feed(body.decode()); m = mp.m
        check('the preview tags: title, description, url, image, card', m.get('og:title') == 'Amara Okafor on Skillink' and m.get('og:url') == want and m.get('og:image') == f'{BASE}/share-preview.png' and m.get('twitter:card') == 'summary_large_image' and 0 < len(m.get('og:description', '')) <= 160, str(m))
        check('a preview never claims a state, because others keep it', 'verified' not in (m.get('og:title', '') + m.get('og:description', '')).lower())
        st, hd, img, _ = call('GET', '/share-preview.png'); im = Image.open(io.BytesIO(img))
        check('the preview image is a 1200 by 630 PNG under 30 KB', st == 200 and im.size == (1200, 630) and len(img) < 30 * 1024 and hd['Content-Type'] == 'image/png', f'{im.size} {len(img)}')
        check('the robots header and tag keep every page out of search', all(call('GET', x)[1]['X-Robots-Tag'] == 'noindex, nofollow, noarchive' for x in (f'/p/{A}', '/verify', '/verify/how', f'/p/{DEAD}')))

        # -- weight and first byte
        st, hd, body, gz = call('GET', f'/p/{B}?print', accept_gzip=True); css = gzip.compress(open('web/css/public.css', 'rb').read())
        check('a thirteen-badge passport with the QR is under 20 KB raw and under 20 KB compressed with its stylesheet', len(body) < 20 * 1024 and gz + len(css) < 20 * 1024, f'raw {len(body)}, gz {gz} + css {len(css)}')
        ts = []
        for _ in range(12):
            t0 = time.perf_counter(); r = urllib.request.urlopen(BASE + f'/p/{A}'); r.read(1); ts.append((time.perf_counter() - t0) * 1000); r.read()
        check('the first byte arrives in under 300 ms (median of 12)', statistics.median(ts) < 300, f'{statistics.median(ts):.0f} ms')
        browser.close()
except Exception as _e:
    if os.environ.get('GITHUB_ACTIONS'): print('::error title=' + __file__.split('/')[-1] + ' stopped::' + repr(_e).replace('\n', ' ')[:800])
    raise
finally:
    server.terminate()
print(f'\n{len(failures)} failed' if failures else '\nall checks passed')
sys.exit(1 if failures else 0)
