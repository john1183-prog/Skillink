"""Learning surface (chat 6) in a real Chromium: renders every screen at the eight widths of section 11, runs the four checks
(no sideways scroll, nothing clipped, text 4.5 to 1, motion within section 4b), writes one contact sheet per screen to
/tmp/learning, and checks the flows: taps to a first answer, practice with the network cut mid-session, resume after a
reload, local data wiped on sign-out, keyboard-only practice, slow CPU and slow 4G timing.
Usage: python3 tools/learning.py   Exits 1 if any check fails."""
import json, os, re, shutil, subprocess, sys, time, urllib.request
import a11y
from playwright.sync_api import sync_playwright
from PIL import Image

PORT = 18125; BASE = f'http://127.0.0.1:{PORT}'; OUT = '/tmp/learning'; DATA = '/tmp/learning-data'
WIDTHS = (320, 390, 768, 1024, 1280, 1440, 1920, 2560)
shutil.rmtree(DATA, ignore_errors=True); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
env = {**os.environ, 'DATA_DIR': DATA, 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory', 'DEV_INBOX': '1'}
subprocess.run(['node', '--no-warnings', 'tools/seed-live.mjs'], env=env, check=True, stdout=subprocess.DEVNULL)
server = subprocess.Popen(['node', 'server/main.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.5)
failures = []
def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))
    if not ok: failures.append(name)

CONTRAST = """() => {
  const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const parse = (s) => { const m = s.match(/[\\d.]+/g).map(Number); return { c: m.slice(0, 3), a: m.length > 3 ? m[3] : 1 }; };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const p = parse(getComputedStyle(e).backgroundColor); if (p.a > 0.9) return p.c; } return [246, 241, 228]; };
  const bad = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el instanceof SVGElement && el.tagName !== 'text') continue;
    if (!el.checkVisibility || !el.checkVisibility()) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (el.closest('[disabled]') || el.closest('.toasts')) continue;
    const cs = getComputedStyle(el), fg = parse(el.tagName === 'text' ? cs.fill : cs.color).c, bg = bgOf(el);
    const a = lum(fg), b = lum(bg), r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (r < 4.5) bad.push(el.tagName + '.' + (el.getAttribute('class') || '') + ' ' + r.toFixed(2) + ' ' + el.textContent.trim().slice(0, 30));
  }
  return bad;
}"""
CLIP = """() => { const w = window.innerWidth, bad = [];
  for (const el of document.querySelectorAll('.sheet, .q-card, .btn, h1, .choice, .big-row, .figure, .passport, .hero, .state-box')) {
    const r = el.getBoundingClientRect(); if (r.width && (r.left < -1 || r.right > w + 1)) bad.push(el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '..' + Math.round(r.right)); }
  return bad; }"""
# Motion (4b): only position, opacity and stroke drawing move; at most two endless loops on a screen.
MOTION = """() => { const ok = new Set(['transform', 'opacity', 'strokeDashoffset', 'stroke-dashoffset', 'offset', 'translate', 'composite', 'easing', 'computedOffset']);
  let loops = 0, bad = [];
  for (const a of document.getAnimations()) { const t = a.effect && a.effect.getComputedTiming(); if (t && t.iterations === Infinity) loops++;
    for (const kf of (a.effect && a.effect.getKeyframes ? a.effect.getKeyframes() : [])) for (const k of Object.keys(kf)) if (!ok.has(k)) bad.push(k); }
  return { loops, bad: [...new Set(bad)] }; }"""
SMALL = """() => { const bad = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!el.checkVisibility || !el.checkVisibility()) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    let px = parseFloat(getComputedStyle(el).fontSize);
    if (el instanceof SVGElement) { const svg = el.ownerSVGElement; if (svg) { const vb = svg.viewBox.baseVal; const scale = vb && vb.width ? svg.getBoundingClientRect().width / vb.width : 1; px = parseFloat(el.getAttribute('font-size') || getComputedStyle(el).fontSize) * scale; } }
    if (px < 11.5) bad.push(el.tagName + '.' + (el.getAttribute('class') || '') + ' ' + px.toFixed(1) + 'px ' + el.textContent.trim().slice(0, 20)); }
  return bad; }"""
def four(pg, label, loops_max=0):
    bad = pg.evaluate(SMALL); check(f'{label}: no text under 12 px', not bad, str(bad[:3]))
    check(f'{label}: no sideways scroll', pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    bad = pg.evaluate(CLIP); check(f'{label}: nothing clipped', not bad, str(bad[:3]))
    bad = pg.evaluate(CONTRAST); check(f'{label}: text 4.5 to 1', not bad, str(bad[:3]))
    x = a11y.problems(pg); check(f'{label}: controls named, one main heading', not x, str(x[:4]))
    y = a11y.large_text(pg); check(f'{label}: readable at twice the text size', not y, str(y[:4]))
    m = pg.evaluate(MOTION); check(f'{label}: motion within 4b', m['loops'] <= loops_max and not m['bad'], str(m))

def sheet(pg, name, loops_max=0, full=False):
    """Render one screen at all widths, run the four checks, save the contact sheet."""
    tiles = []
    for w in WIDTHS:
        pg.set_viewport_size({'width': w, 'height': 900 if w < 1024 else 1000}); pg.wait_for_timeout(250)
        four(pg, f'{name} @{w}', loops_max)
        f = f'{OUT}/{name}-{w}.png'; pg.screenshot(path=f, full_page=full); tiles.append(Image.open(f))
    H = 520; tl = [t.resize((max(1, int(t.width * H / t.height)), H)) for t in tiles]
    sh = Image.new('RGB', (sum(t.width for t in tl) + 8 * len(tl), H), 'white'); x = 0
    for t in tl: sh.paste(t, (x, 0)); x += t.width + 8
    sh.save(f'{OUT}/_sheet-{name}.png')
    pg.set_viewport_size({'width': 390, 'height': 800})

def last_code(email):
    with urllib.request.urlopen(BASE + '/api/dev/inbox') as r: emails = json.load(r)['emails']
    return re.search(r'\d{6}', [m for m in emails if m['to'] == email][-1]['subject']).group(0)
def sign_in(page, email):
    page.goto(BASE + '/signin'); page.get_by_role('button', name='Create an account').click(); page.get_by_label('Email').fill(email)
    page.get_by_role('button', name='Send code').click(); page.locator('input[autocomplete="one-time-code"]').wait_for()
    page.locator('input[autocomplete="one-time-code"]').fill(last_code(email)); page.get_by_role('button', name='Skip for now').click(timeout=8000)
    page.wait_for_function('() => !location.pathname.endsWith("/signin")', timeout=8000); page.wait_for_timeout(300)
def idb_count(pg):
    return pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('skillink'); r.onsuccess = () => { const db = r.result; const out = {};
      const names = [...db.objectStoreNames]; let n = names.length; if (!n) return res(out);
      for (const s of names) { const q = db.transaction(s).objectStore(s).getAllKeys(); q.onsuccess = () => { out[s] = q.result; if (--n === 0) res(out); }; } }; r.onerror = () => res({}); })""")
def answer_one(pg, pick=0):
    pg.locator('.choice').nth(pick).click(); pg.wait_for_selector('.verdict'); pg.get_by_role('button', name=re.compile('Next|See how you did')).click(); pg.wait_for_timeout(150)

try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 800}); pg = ctx.new_page()
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

        # Usage counts (E18): record what is sent. A cookie is planted so that leaving it off can be seen.
        ctx.add_cookies([{'name': 'skillink_sid', 'value': 'planted', 'url': BASE}])
        answered = []; pg.on('response', lambda r: answered.append(r.status) if r.url.endswith('/api/v1/events') else None)
        sent = []; pg.on('request', lambda r: sent.append((r.post_data_json['name'], 'cookie' in r.all_headers())) if r.url.endswith('/api/v1/events') else None)

        # Landing, then the taster: a first practice answer in 3 taps.
        pg.goto(BASE + '/'); pg.wait_for_selector('.hero h1'); pg.wait_for_timeout(1200)
        sheet(pg, 'landing', loops_max=2)
        taps = 0
        pg.get_by_role('link', name='Try one question').click(); taps += 1; pg.wait_for_selector('.choice')
        pg.locator('.choice').first.click(); taps += 1; pg.wait_for_selector('.verdict')
        check('first practice answer and its reason within 3 taps from the landing page', taps <= 3 and pg.locator('.verdict').count() == 1, str(taps))
        pg.wait_for_timeout(300); sheet(pg, 'taster-feedback')
        stray = re.findall(r'\b(?:null|undefined|NaN)\b', pg.locator('body').inner_text()); check('taster feedback: no stray null, undefined or NaN in the text', not stray, str(stray[:3]))
        check('taster feedback: no report button for a guest', pg.get_by_role('button', name='Report this question').count() == 0)
        pg.get_by_role('button', name='Next').click(); pg.wait_for_timeout(120); answer_one(pg, 0); answer_one(pg, 0)
        pg.wait_for_selector('text=/You got \\d of 3/'); check('the taster ends after three questions and leads to the picker', pg.get_by_role('link', name='Pick a career').count() == 1)
        pg.wait_for_timeout(400)
        check('the first answer and the finished practice are each counted once, without cookies', sorted(sent) == [('first_answer_90s', False), ('practice_done', False)], str(sent))
        check('the server takes the counts from a real browser', answered == [204, 204], str(answered))
        ctx.clear_cookies()

        # Picker, the Compass in under 90 seconds, detail.
        pg.goto(BASE + '/careers'); pg.wait_for_selector('.big-row'); sheet(pg, 'careers')
        t0 = time.time(); pg.get_by_role('link', name=re.compile('Not sure')).click(); pg.wait_for_selector('.q-card')
        sheet(pg, 'compass-question')
        for i in range(10): pg.locator('.choice').nth(i % 2).click(); pg.wait_for_timeout(100)
        pg.wait_for_selector('.big-row'); secs = time.time() - t0
        check('the Compass takes 10 taps and under 90 seconds', secs < 90, f'{secs:.1f}s')
        check('the picker is re-ranked and says so', pg.locator('.tag.best').count() == 1)
        sheet(pg, 'careers-ranked')
        pg.locator('.big-row').first.click(); pg.wait_for_selector('h1'); sheet(pg, 'career-detail')
        pg.get_by_role('button', name='Choose this career').click(); pg.wait_for_selector('.ring')
        check('choosing a career lands on the roadmap with a ring and one next step', pg.locator('.btn.sun.main-sun').count() == 1 and 'verified' in pg.locator('.band-title').inner_text())
        sheet(pg, 'home-roadmap')

        # Practice: Home button -> question; network cut mid-session; resume after a reload.
        pg.locator('.btn.sun.main-sun').click(); pg.wait_for_selector('.choice'); sheet(pg, 'practice-question')
        answer_one(pg, 0)
        ctx.set_offline(True); answer_one(pg, 1); pg.wait_for_selector('.choice')
        check('practice keeps working with the network cut mid-session', pg.locator('.choice').count() >= 2 and not errors, str(errors[:2]))
        # The dev server has no service worker, so an offline reload of the shell is a CI job (dist build). Here: leave and come back inside the app.
        spa = lambda path: pg.evaluate("(p) => { history.pushState(null, '', p); dispatchEvent(new PopStateEvent('popstate')); }", path)
        spa('/'); pg.wait_for_selector('.ring'); spa('/practice/python-basics'); pg.wait_for_selector('.choice')
        check('leaving and returning offline resumes at question 3 of 5', pg.locator('.q-top .muted').inner_text() == '3 of 5', pg.locator('.q-top .muted').inner_text())
        ctx.set_offline(False)
        pg.reload(); pg.wait_for_selector('.choice')
        check('a reload resumes at question 3 of 5', pg.locator('.q-top .muted').inner_text() == '3 of 5', pg.locator('.q-top .muted').inner_text())
        for _ in range(3): answer_one(pg, 0)
        pg.wait_for_selector('text=/You got \\d of 5/'); sheet(pg, 'practice-summary')
        pg.goto(BASE + '/'); pg.wait_for_selector('.ring'); sheet(pg, 'home-practising')
        pg.goto(BASE + '/skills/python-basics'); pg.wait_for_selector('h1'); sheet(pg, 'skill')
        pg.goto(BASE + '/insights'); pg.wait_for_selector('.figure'); sheet(pg, 'insights', full=True)
        pg.goto(BASE + '/exams'); pg.wait_for_selector('.big-row'); sheet(pg, 'exams')

        # Keyboard only: tab to a choice, press Enter, then Enter on Next.
        pg.goto(BASE + '/practice/sql-basics'); pg.wait_for_selector('.choice')
        pg.keyboard.press('Tab'); pg.keyboard.press('Tab')
        pg.keyboard.press('Tab'); focused = pg.evaluate('document.activeElement.className')
        pg.keyboard.press('Enter'); pg.wait_for_selector('.verdict, .state-box', timeout=3000)
        check('keyboard only: a choice can be reached and answered with Tab and Enter', pg.locator('.verdict').count() == 1, focused)

        # The four states: offline with nothing cached, empty (no live questions), unknown skill.
        c2 = b.new_context(viewport={'width': 390, 'height': 800}); p2 = c2.new_page()
        p2.goto(BASE + '/help'); p2.wait_for_selector('h1'); p2.evaluate("() => import('/js/features/careers.js')"); c2.set_offline(True)  # the service worker holds screens in production; the dev server has none
        p2.goto(BASE + '/careers') if False else None
        p2.evaluate("() => { history.pushState(null, '', '/careers'); dispatchEvent(new PopStateEvent('popstate')); }"); p2.wait_for_selector('.state-box.offline'); sheet(p2, 'state-offline')
        check('offline with nothing saved says what to do', 'Connect to the internet' in p2.locator('.state-box').inner_text())
        c2.set_offline(False)
        p2.goto(BASE + '/practice/troubleshooting'); p2.wait_for_selector('.state-box'); sheet(p2, 'state-empty')
        check('a skill with no live questions says so and leads back', 'No practice questions are live' in p2.locator('.state-box').inner_text())
        p2.goto(BASE + '/skills/nope'); p2.wait_for_selector('.state-box'); check('an unknown skill is not a dead end', p2.get_by_role('link', name='Back to Home').count() == 1)
        c2.close()

        # Sign-out wipes local progress (shared phones).
        c3 = b.new_context(viewport={'width': 390, 'height': 800}); p3 = c3.new_page()
        sign_in(p3, 'shared@example.com'); p3.goto(BASE + '/'); p3.wait_for_selector('.band-title'); sheet(p3, 'home-newvisitor')
        check('a signed-in learner with no career sees Home, new visitor, not the landing page', 'Welcome to Skillink' in p3.locator('.band-title').inner_text())
        p3.goto(BASE + '/careers'); p3.wait_for_selector('.big-row'); p3.locator('.big-row').first.click(); p3.get_by_role('button', name='Choose this career').click(); p3.wait_for_selector('.ring')
        p3.locator('.btn.sun.main-sun').click(); p3.wait_for_selector('.choice')
        p3.locator('.choice').first.click(); p3.wait_for_selector('.verdict')
        check('a signed-in learner can report a question after its feedback', p3.get_by_role('button', name='Report this question').count() == 1)
        sheet(p3, 'practice-feedback-report')
        p3.get_by_role('button', name='Report this question').click(); p3.wait_for_selector('text=Thanks. A person will read your report.', timeout=5000)
        check('reporting a question thanks the learner and removes the button', p3.get_by_role('button', name='Report this question').count() == 0)
        stray = re.findall(r'\b(?:null|undefined|NaN)\b', p3.locator('body').inner_text()); check('practice feedback for a signed-in learner: no stray null, undefined or NaN', not stray, str(stray[:3]))
        p3.get_by_role('button', name=re.compile('Next|See how you did')).click(); p3.wait_for_timeout(150)
        before = idb_count(p3); check('progress is on the device before sign-out', any(str(k).startswith('p:') for k in before.get('kv', [])), str(before))
        p3.goto(BASE + '/settings'); p3.wait_for_selector('h1'); p3.get_by_role('button', name='Sign out').first.click(); p3.wait_for_timeout(900)
        after = idb_count(p3); check('sign-out wipes progress, the outbox and cached packs', not any(str(k).startswith('p:') for k in after.get('kv', [])) and not after.get('outbox') and not after.get('packs'), str(after))
        p3.goto(BASE + '/careers'); p3.wait_for_selector('.big-row'); check('the next person sees no "Yours" career', p3.locator('.tag.good').count() == 0)
        c3.close()

        # Speed: slow 4G and a CPU slowed 4 times. Largest content under 2.5 s; first useful screen under 3 s.
        c4 = b.new_context(viewport={'width': 390, 'height': 800}); p4 = c4.new_page(); cdp = c4.new_cdp_session(p4)
        cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 150, 'downloadThroughput': int(1.6 * 1024 * 1024 / 8), 'uploadThroughput': int(750 * 1024 / 8)})
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
        p4.add_init_script("""window.__lcp = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });""")
        t0 = time.time(); p4.goto(BASE + '/'); p4.wait_for_selector('.hero h1'); first = time.time() - t0; p4.wait_for_timeout(1500)
        lcp = p4.evaluate('window.__lcp')
        print(f'  slow 4G profile: 150 ms round trip, 1.6 Mbps down, 750 kbps up; CPU x4')
        check('slow 4G, CPU x4: first useful screen under 3 s', first < 3.0, f'{first:.2f}s')
        check('slow 4G, CPU x4: largest content under 2.5 s', 0 < lcp < 2500, f'{lcp:.0f}ms')
        c4.close(); b.close()
        check('no console or page errors in the main flow', not errors, str(errors[:3]))
finally:
    server.terminate()
print('\\n%d failure(s)' % len(failures)); sys.exit(1 if failures else 0)
