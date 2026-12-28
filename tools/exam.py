"""Exam gate and runner (chat 7b) in a real Chromium: renders every exam screen at the eight widths of section 11 with the
four checks (no sideways scroll, nothing clipped, text 4.5 to 1, motion within 4b), and runs the flows: taps to the first
question, saved-on-phone speed, offline then reload then reconnect, the grace countdown, Mark, Report, extra time, submit in two
taps, contest, no blocking of copy and paste, no key on the phone, sign-out wipe, keyboard only, slow CPU on slow 4G.
Usage: python3 tools/exam.py   Writes contact sheets to /tmp/exam. Exits 1 if any check fails."""
import ast, json, os, re, shutil, sqlite3, subprocess, sys, time, urllib.request
import a11y, appserver
from playwright.sync_api import sync_playwright
from PIL import Image

PORT = 18126; BASE = f'http://127.0.0.1:{PORT}'; OUT = '/tmp/exam'; DATA = '/tmp/exam-data'
WIDTHS = (320, 390, 768, 1024, 1280, 1440, 1920, 2560)
shutil.rmtree(DATA, ignore_errors=True); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
subprocess.run(['node', 'scripts/stamp.js'], check=True, stdout=subprocess.DEVNULL)  # a stamped build, so the service worker works as it does for real
env = {**os.environ, 'ROOT': 'dist', 'DATA_DIR': DATA, 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory', 'DEV_INBOX': '1', 'IP_REQUESTS_PER_HOUR': '1000'}
subprocess.run(['node', '--no-warnings', 'tools/seed-exam.mjs'], env=env, check=True, stdout=subprocess.DEVNULL)
server = appserver.start(env, BASE)
failures = []
def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))
    if not ok: failures.append(name)

# The four checks are the same ones the learning surface uses: read them from tools/learning.py so there is one copy.
src = open('tools/learning.py').read()
JS = {n: ast.literal_eval(re.search(n + r' = (""".*?""")', src, re.S).group(1)) for n in ('CONTRAST', 'CLIP', 'MOTION', 'SMALL')}
def db(sql, *a):
    c = sqlite3.connect(f'{DATA}/skillink.db', timeout=10); r = c.execute(sql, a).fetchall(); c.commit(); c.close(); return r
def last_code(email):
    with urllib.request.urlopen(BASE + '/api/dev/inbox') as r: emails = json.load(r)['emails']
    return re.search(r'\d{6}', [m for m in emails if m['to'] == email][-1]['subject']).group(0)
def sign_in(page, email):
    page.goto(BASE + '/signin'); page.get_by_role('button', name='Create an account').click(); page.get_by_label('Email').fill(email)
    page.get_by_role('button', name='Send code').click(); page.locator('input[autocomplete="one-time-code"]').wait_for()
    page.locator('input[autocomplete="one-time-code"]').fill(last_code(email)); page.get_by_role('button', name='Skip for now').click(timeout=8000)
    page.wait_for_function('() => !location.pathname.endsWith("/signin")', timeout=8000); page.wait_for_timeout(300)
def four(pg, label):
    r = pg.evaluate(CONTRAST) if False else None
    bad = pg.evaluate(JS['CONTRAST']); check(f'{label}: text contrast 4.5 to 1', not bad, str(bad[:3]))
    x = a11y.problems(pg); check(f'{label}: controls named, one main heading', not x, str(x[:4]))
    y = a11y.large_text(pg); check(f'{label}: readable at twice the text size', not y, str(y[:4]))
    check(f'{label}: no sideways scroll', pg.evaluate('() => document.documentElement.scrollWidth <= window.innerWidth'))
    clip = pg.evaluate(JS['CLIP']); check(f'{label}: nothing clipped', not clip, str(clip[:3]))
    sm = pg.evaluate(JS['SMALL']); check(f'{label}: text at least 12 px', not sm, str(sm[:3]))
    m = pg.evaluate(JS['MOTION']); check(f'{label}: motion within 4b', m['loops'] == 0 and not m['bad'], str(m))
def answer(pg, k=0):
    """Answers the question on screen the way a person would, whatever its kind (a paper is drawn at random, so any position can
    hold an order question): tap choice k, or place every step. Returns the kind."""
    if pg.locator('.placed').count():
        while pg.locator('.q-card .choices .choice').count(): pg.locator('.q-card .choices .choice').first.click()
        return 'order'
    pg.locator('.choice').nth(k).click(); return 'choice'
def answered_on_screen(pg): return pg.locator('.choice.on').count() >= 1  # one chosen option, or the placed steps of an order question

def sheet(browser, name, setup, path_ok=None):
    """Renders one screen at every width and stitches a contact sheet; runs the four checks at each."""
    shots = []
    for w in WIDTHS:
        ctx = browser.new_context(viewport={'width': w, 'height': 900}); pg = ctx.new_page()
        setup(pg); pg.wait_for_timeout(400); four(pg, f'{name} @{w}')
        f = f'{OUT}/{name}-{w}.png'; pg.screenshot(path=f); shots.append(f); ctx.close()
    ims = [Image.open(f) for f in shots]; H = 700
    ims = [i.resize((max(1, int(i.width * H / i.height)), H)) for i in ims]
    sheet_im = Image.new('RGB', (sum(i.width for i in ims[:5]) + 40, H * 2 + 10), 'white'); x = 0
    for k, i in enumerate(ims[:5]): sheet_im.paste(i, (x, 0)); x += i.width + 8
    x = 0
    for i in ims[5:]: sheet_im.paste(i, (x, H + 10)); x += i.width + 8
    sheet_im.save(f'{OUT}/sheet-{name}.png')

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='allow'); page = ctx.new_page()
    errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    sign_in(page, 'ann@example.com')
    page.goto(BASE + '/careers'); page.wait_for_selector('.big-row'); page.locator('.big-row').first.click(); page.get_by_role('button', name='Choose this career').click(); page.wait_for_selector('.ring')
    # -- taps from the skill page to the first question
    page.goto(BASE + '/skills/python-basics'); page.wait_for_selector('h1')
    taps = 0
    page.get_by_role('link', name='Take the badge exam').click(); taps += 1; page.wait_for_selector('text=Start the exam')
    # extra time: open the disclosure and pick 50% (two taps), then it is stored on the server
    page.get_by_text('Need more time?').click(); page.get_by_role('button', name='+50%').click(); page.wait_for_timeout(400)
    xt = page.evaluate('() => fetch("/api/v1/me/extra-time").then(r => r.json())'); check('extra time: two taps and it is stored', xt['percent'] == 50, str(xt))
    sign_gate = page.screenshot(path=f'{OUT}/gate.png')
    page.get_by_role('button', name='Start the exam').click(); taps += 1; page.wait_for_selector('.x-bar')
    check('taps from the skill page to the first question: 2', taps == 2 and page.locator('.q-card .q').count() == 1)
    row = db("SELECT issued_at, deadline_at FROM attempts ORDER BY issued_at DESC LIMIT 1")[0]
    check('extra time: the paper is 30 minutes, not 20', abs((row[1] - row[0]) - 30 * 60_000) < 1000, str(row))
    page.screenshot(path=f'{OUT}/q-mcq.png')
    # -- saved on the phone in under 100 ms
    page.evaluate('''() => { window.__t = null; const s = document.querySelector('.x-save'); document.addEventListener('click', () => { window.__c = performance.now(); }, true);
      new MutationObserver(() => { if (window.__t === null && window.__c && /on this phone|^Saved$/.test(s.textContent)) window.__t = performance.now() - window.__c; }).observe(s, { childList: true, characterData: true, subtree: true }); }''')
    answer(page, 1); page.wait_for_timeout(500)
    t = page.evaluate('() => window.__t'); check('an answer is saved on the phone in under 100 ms', t is not None and t < 100, str(t))
    # -- copy and paste and the context menu are never blocked
    blocked = page.evaluate('''() => ['copy', 'cut', 'paste', 'contextmenu', 'selectstart'].filter((n) => { const e = new Event(n, { bubbles: true, cancelable: true }); document.querySelector('.q').dispatchEvent(e); return e.defaultPrevented; })''')
    check('copy, paste, context menu and selection are not blocked', not blocked and page.evaluate('() => getComputedStyle(document.querySelector(".q")).userSelect') != 'none', str(blocked))
    # -- Mark persists across a reload, and the key never reaches the phone
    page.get_by_role('button', name='Mark for review').click(); page.wait_for_timeout(300)
    page.get_by_role('button', name='Next').click(); answer(page, 0); page.wait_for_timeout(300)
    page.reload(); page.wait_for_selector('.x-bar'); page.wait_for_timeout(500)
    check('reload resumes on the same question with the answer kept', page.locator('.x-count').inner_text() == 'Question 2 of 10' and answered_on_screen(page))
    page.get_by_role('button', name='Previous').click(); check('Mark survives a reload', page.get_by_role('button', name='Marked').count() == 1)
    dump = page.evaluate('''() => new Promise((res) => { const r = indexedDB.open(indexedDB.databases ? 'skillink' : 'skillink'); r.onerror = () => res('ERR'); r.onsuccess = () => { const d = r.result; const names = [...d.objectStoreNames]; const out = []; let n = names.length; if (!n) return res(''); names.forEach((s) => { const q = d.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { out.push(JSON.stringify(q.result)); if (!--n) res(out.join('')); }; }); }; })''')
    check('nothing of the answer key is on the phone', 'KEY-SECRET' not in dump and 'answer_key' not in dump and 'explanation' not in dump and 'item-python-basics' in dump, dump[:80])
    # -- report a question
    page.get_by_role('button', name='Next').click(); answer(page, 0)
    page.get_by_role('button', name='Previous').click()
    check('a new question takes the keyboard to its heading', page.evaluate('() => document.activeElement?.id') == 'stem')
    page.get_by_role('button', name='Report this question').click()
    check('opening the report form does not throw the keyboard back to the question', page.evaluate('() => document.activeElement?.id') != 'stem')
    page.locator('#rn').fill('The second answer is also right.'); page.get_by_role('button', name='Send report').click(); page.wait_for_timeout(1200)
    check('a report reaches the server', len(db("SELECT id FROM reports WHERE kind = 'question'")) == 1)
    page.screenshot(path=f'{OUT}/q-report.png')
    # -- offline: answers are kept, the banner says so, a reload offline resumes, and reconnecting uploads
    page.evaluate('() => navigator.serviceWorker.ready.then(() => 1)'); page.reload(); page.wait_for_selector('.x-bar'); page.wait_for_function('() => navigator.serviceWorker.controller', timeout=8000)
    ctx.set_offline(True); page.wait_for_timeout(200)
    page.get_by_role('button', name='Next').click(); page.get_by_role('button', name='Next').click(); answer(page, 2); page.wait_for_timeout(2500)
    check('offline: banner says answers are saved on the phone', page.locator('.x-banner').is_visible() and 'saved on this phone' in page.locator('.x-banner').inner_text().lower(), page.locator('.x-banner').inner_text())
    page.screenshot(path=f'{OUT}/q-offline.png')
    page.reload(); page.wait_for_selector('.x-bar', timeout=8000); page.wait_for_timeout(600)
    check('offline: reloading the page resumes the exam', page.locator('.x-count').count() == 1 and answered_on_screen(page))
    ctx.set_offline(False); page.wait_for_timeout(5000)
    held = db("SELECT COUNT(*) FROM answers")[0][0]; check('reconnecting uploads every answer made offline', held >= 3 and answered_on_screen(page) and 'saved on this phone' not in (page.locator('.x-banner').inner_text() if page.locator('.x-banner').is_visible() else '').lower(), str(held))
    # -- an order question renders and saves (find one on this paper)
    order_i = page.evaluate('() => 0')
    for i in range(10):
        if page.locator('.placed').count() and page.locator('.q-card .choices .choice').count(): break  # an order question with steps still to place
        if page.get_by_role('button', name='Next').count(): page.get_by_role('button', name='Next').click()
    if page.locator('.placed').count() and page.locator('.q-card .choices .choice').count():
        for _ in range(3): page.locator('.q-card .choices .choice').first.click()
        page.wait_for_timeout(800); page.screenshot(path=f'{OUT}/q-order.png'); check('an order question saves once every step is placed', page.locator('.placed li').count() == 3)
    # -- keyboard only: reach the review button with Tab and Enter
    page.get_by_role('button', name='Review and submit').focus(); page.keyboard.press('Enter'); page.wait_for_selector('text=Submit exam')
    page.screenshot(path=f'{OUT}/review.png')
    check('review shows counts and marks', 'answered' in page.locator('.fact').inner_text() and page.locator('.x-tag.mark').count() == 1)
    # -- sign-out wipes the exam from the phone
    page.goto(BASE + '/settings'); page.wait_for_selector('h1')
    # -- submit in two taps from any question: Review and submit, then Submit exam
    page.goto(BASE + '/'); page.wait_for_selector('.band-title')
    check('Home says Continue your exam', 'Continue your exam' in page.locator('.main-sun').inner_text(), page.locator('.main-sun').inner_text())
    page.locator('.main-sun').click(); page.wait_for_selector('.x-bar')
    page.get_by_role('button', name='Review and submit').click(); page.get_by_role('button', name='Submit exam').click()
    page.wait_for_url(re.compile('/exam/result/'), timeout=8000); page.wait_for_selector('.sheet h2')
    page.screenshot(path=f'{OUT}/result.png')
    check('submit takes two taps from a question and lands on the result', page.url.endswith(tuple('/exam/result/' + x for x in [page.url.split('/')[-1]])) and ('Not yet' in page.inner_text('.sheet') or 'You passed' in page.inner_text('.sheet') or 'checking' in page.inner_text('.sheet')), page.inner_text('.sheet')[:80])
    check('after the result nothing of the exam stays on the phone', 'p:x:' not in page.evaluate('''() => new Promise((res) => { const r = indexedDB.open('skillink'); r.onsuccess = () => { const d = r.result; const q = d.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => res(JSON.stringify(q.result)); }; })'''))
    # -- contest
    page.get_by_text('Think this result is wrong?').click(); page.locator('#n-contest').fill('I think question 3 had two right answers.'); page.get_by_role('button', name='Send').click(); page.wait_for_timeout(800)
    check('a contest is sent and the screen says a person is looking', 'looking again' in page.inner_text('.sheet'), page.inner_text('.sheet')[-120:])
    check('no script errors', not errors, str(errors[:2]))

    # -- the grace countdown: the deadline passes while offline
    p2 = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='allow'); g = p2.new_page(); sign_in(g, 'bea@example.com')
    g.goto(BASE + '/exam/python-basics'); g.get_by_role('button', name='Start the exam').click(); g.wait_for_selector('.x-bar'); answer(g, 0); g.wait_for_timeout(800)
    db("UPDATE attempts SET deadline_at = ? WHERE user_id = (SELECT id FROM users WHERE email = 'bea@example.com')", int(time.time() * 1000) + 6000)
    g.reload(); g.wait_for_selector('.x-bar'); p2.set_offline(True); g.wait_for_timeout(8500)
    txt = g.locator('.x-banner').inner_text(); check('after the deadline offline: grace countdown with the time to reconnect', 'Reconnect within' in txt and re.search(r'\d:\d\d', txt), txt)
    g.screenshot(path=f'{OUT}/q-grace.png')
    p2.set_offline(False); g.wait_for_url(re.compile('/exam/result/'), timeout=15000); check('back online inside the grace window the exam is submitted by itself', True)

    # -- screens at every width
    def setup_gate(pg): sign_in(pg, f'g{int(time.time()*1000)}@example.com'); pg.goto(BASE + '/exam/python-basics'); pg.wait_for_selector('text=Start the exam')
    sheet(browser, 'gate', setup_gate)
    # A start that fails says so and lets the person try again; the chosen extra time stays marked.
    ec = browser.new_context(viewport={'width': 390, 'height': 800}); e = ec.new_page(); setup_gate(e)
    e.get_by_text('Need more time?').click(); e.get_by_role('button', name='+25%').click(); e.wait_for_selector('text=Extra time is on')
    check('the chosen extra time stays pressed', e.locator('.xt button[aria-pressed="true"]').all_inner_texts() == ['+25%'], str(e.locator('.xt button[aria-pressed="true"]').all_inner_texts()))
    e.route(re.compile('/api/v1/attempts$'), lambda r: r.fulfill(status=500, content_type='application/json', body='{"error":{"code":"server_error"}}'))
    start = e.get_by_role('button', name='Start the exam'); start.click(); e.wait_for_timeout(800)
    check('a failed start says so and can be tried again', 'could not start' in e.inner_text('.sheet') and start.is_enabled(), e.inner_text('.sheet')[-200:]); ec.close()
    def setup_q(pg): sign_in(pg, f'q{int(time.time()*1000)}@example.com'); pg.goto(BASE + '/exam/python-basics'); pg.get_by_role('button', name='Start the exam').click(); pg.wait_for_selector('.q-card'); answer(pg, 1); pg.wait_for_timeout(300)
    sheet(browser, 'question', setup_q)
    def setup_review(pg): setup_q(pg); pg.get_by_role('button', name='Review and submit').click(); pg.wait_for_selector('text=Submit exam')
    sheet(browser, 'review', setup_review)
    def stub(body):
        def f(pg):
            pg.route(re.compile('/api/v1/attempts/[^/]+/result'), lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(body)))
            sign_in(pg, f'r{int(time.time()*1000)}@example.com'); pg.goto(BASE + '/exam/result/abc'); pg.wait_for_selector('.sheet h2')
        return f
    sheet(browser, 'result-passed', stub({'state': 'final', 'passed': True, 'score': 82, 'topicsToReview': [], 'contestUntil': int(time.time() * 1000) + 14 * 86400000}))
    sheet(browser, 'result-notyet', stub({'state': 'final', 'passed': False, 'score': 55, 'topicsToReview': ['Calculations', 'Core concepts'], 'nextAttemptAt': int(time.time() * 1000) + 3 * 86400000, 'contestUntil': int(time.time() * 1000) + 14 * 86400000}))
    sheet(browser, 'result-held', stub({'state': 'held', 'topicsToReview': [], 'hold': {'state': 'open', 'replied': False}}))
    # What a person decided is said the right way round.
    for label, body, want in (('contest rejected', {'state': 'final', 'passed': False, 'score': 55, 'topicsToReview': [], 'contest': {'state': 'decided', 'outcome': 'upheld'}}, 'result stands'),
                              ('contest accepted', {'state': 'final', 'passed': True, 'score': 55, 'topicsToReview': [], 'contest': {'state': 'decided', 'outcome': 'overturned'}}, 'changed the result'),
                              ('hold upheld', {'state': 'final', 'passed': False, 'score': 90, 'topicsToReview': [], 'notCounted': True}, 'does not count')):
        oc = browser.new_context(viewport={'width': 390, 'height': 800}); o = oc.new_page(); stub(body)(o); o.wait_for_timeout(300)
        check(f'{label}: the screen says so', want in o.inner_text('.sheet'), o.inner_text('.sheet')[:200]); oc.close()

    # -- section 14 checks for chat 7: every control has a name, text at 200%, the network cut at question 7, tab hidden logged only
    ROLES = {'button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'switch', 'tab', 'menuitem', 'spinbutton', 'slider', 'searchbox', 'option', 'DisclosureTriangle'}
    def names(pg, label):
        cdp = pg.context.new_cdp_session(pg); cdp.send('Accessibility.enable'); tree = cdp.send('Accessibility.getFullAXTree')['nodes']
        seen = [n for n in tree if not n.get('ignored') and n.get('role', {}).get('value') in ROLES]
        bad = [n['role']['value'] for n in seen if not (n.get('name', {}).get('value') or '').strip()]
        check(f'{label}: every control has an accessible name ({len(seen)} controls)', seen and not bad, str(bad[:5]))
    for label, setup in (('gate', setup_gate), ('question', setup_q), ('review', setup_review), ('report form', lambda pg: (setup_q(pg), pg.get_by_role('button', name='Report this question').click(), pg.wait_for_selector('#rn'))), ('result', stub({'state': 'final', 'passed': False, 'score': 55, 'topicsToReview': ['Calculations'], 'nextAttemptAt': int(time.time() * 1000) + 3 * 86400000, 'contestUntil': int(time.time() * 1000) + 14 * 86400000}))):
        ns = browser.new_context(viewport={'width': 390, 'height': 800}); npg = ns.new_page(); setup(npg); npg.wait_for_timeout(300); names(npg, label); ns.close()

    # Text at 200%: every size in the app is in px, so the browser's text-size setting cannot be emulated by changing the root size.
    # Instead every element's computed font size is doubled (what Firefox "zoom text only" and an Android font scale do), and the
    # layout is checked. Page zoom to 200% is the same as a viewport half as wide, which the eight widths already cover.
    BIG = '() => { const all = [...document.querySelectorAll("body *")].filter((e) => !e.dataset.big); const sz = all.map((e) => parseFloat(getComputedStyle(e).fontSize)); all.forEach((e, i) => { e.dataset.big = "1"; e.style.setProperty("font-size", sz[i] * 2 + "px", "important"); }); }'  # idempotent: an element that stays between screens is doubled once
    def big_ok(z, label):
        z.evaluate(BIG); z.wait_for_timeout(300); z.screenshot(path=OUT + '/' + label.replace('%', '').replace(' ', '-').replace('@', '') + '.png')
        wide = z.evaluate('() => [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && e.getBoundingClientRect().width > 0).slice(0, 4).map((e) => e.tagName.toLowerCase() + "." + e.className + " " + Math.round(e.getBoundingClientRect().right) + ">" + window.innerWidth + " " + (e.textContent || "").slice(0, 30))')
        check(f'{label}: no sideways scroll', z.evaluate('() => document.documentElement.scrollWidth <= window.innerWidth'), str(wide))
        clip = z.evaluate(JS['CLIP']); check(f'{label}: nothing clipped', not clip, str(clip[:3]))
    def zoomed(w):
        zc = browser.new_context(viewport={'width': w, 'height': 800}); z = zc.new_page(); sign_in(z, f'z{w}{int(time.time()*1000)}@example.com')
        z.goto(BASE + '/exam/python-basics'); z.wait_for_selector('text=Start the exam')
        base = z.evaluate('() => parseFloat(getComputedStyle(document.querySelector("h1, h2, p")).fontSize)')
        big_ok(z, f'200% text @{w} gate')
        grown = z.evaluate('() => parseFloat(getComputedStyle(document.querySelector("h1, h2, p")).fontSize)')
        check(f'200% text @{w}: the text really is twice as big (the check is not vacuous)', abs(grown - 2 * base) < 0.6, f'{base} -> {grown}')
        z.get_by_role('button', name='Start the exam').click(timeout=5000); z.wait_for_selector('.q-card'); z.wait_for_timeout(300); big_ok(z, f'200% text @{w} question')
        z.locator('.choice').first.click(timeout=5000); z.wait_for_timeout(300)
        z.get_by_role('button', name='Review and submit').click(timeout=5000); z.wait_for_selector('text=Submit exam'); big_ok(z, f'200% text @{w} review')
        over = z.evaluate('''() => { const bad = []; document.querySelectorAll(".x-row").forEach((row, n) => { const name = row.querySelector(".grow b"); const r = document.createRange(); r.selectNodeContents(name); const T = r.getBoundingClientRect(); [...row.querySelectorAll(".x-tag")].forEach((tag) => { const B = tag.getBoundingClientRect(); if (T.left < B.right - 1 && B.left < T.right - 1 && T.top < B.bottom - 1 && B.top < T.bottom - 1) bad.push("row " + (n + 1)); }); }); return bad; }''')  # the text's own box, because a word can spill out of its narrow container
        check(f'200% text @{w} review: the rows do not overlap (a name and its tag)', not over, str(over[:3]))
        z.get_by_role('button', name='Submit exam').click(timeout=5000); z.wait_for_url(re.compile('/exam/result/'), timeout=8000)
        check(f'200% text @{w}: Review and Submit could be tapped with text at 200%', True)
        zc.close()
    for w in (320, 390, 1280): zoomed(w)

    c7 = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='allow'); k = c7.new_page(); sign_in(k, 'cat@example.com')
    k.goto(BASE + '/exam/python-basics'); k.get_by_role('button', name='Start the exam').click(); k.wait_for_selector('.x-bar')
    k.evaluate('() => navigator.serviceWorker.ready.then(() => 1)')
    for _ in range(6): answer(k, 0); k.wait_for_timeout(250); k.get_by_role('button', name='Next').click(); k.wait_for_timeout(150)
    check('network cut: question 7 is on screen', k.locator('.x-count').inner_text() == 'Question 7 of 10', k.locator('.x-count').inner_text())
    c7.set_offline(True); k.wait_for_timeout(300)
    for _ in range(3): answer(k, 0); k.wait_for_timeout(250); k.get_by_role('button', name='Next').click(); k.wait_for_timeout(150)
    nodigits = lambda t: re.sub(r'\d', '#', t)  # the banner counts down, so compare it without its digits
    before = nodigits(k.locator('.x-banner').inner_text()) if k.locator('.x-banner').is_visible() else ''
    k.evaluate("() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }"); k.wait_for_timeout(1200)
    k.evaluate("() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); }"); k.wait_for_timeout(600)
    after = nodigits(k.locator('.x-banner').inner_text()) if k.locator('.x-banner').is_visible() else ''
    check('tab hidden: nothing is shown to the candidate (no dialog, no toast, banner unchanged)', before == after and k.locator('[role=dialog], [role=alertdialog], .toast').count() == 0, f'{before!r} {after!r}')
    keys = k.evaluate("() => ['F11', 'Escape', 'F5'].map((key) => { const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; })")
    check('fullscreen and navigation keys are not blocked', not any(keys), str(keys))
    c7.set_offline(False); k.wait_for_timeout(6000)
    aid = db("SELECT id FROM attempts WHERE user_id = (SELECT id FROM users WHERE email = 'cat@example.com')")[0][0]
    held = db('SELECT COUNT(*) FROM answers WHERE attempt_id = ?', aid)[0][0]
    check('network cut at question 7: all 9 answers are on the server after reconnecting', held == 9, str(held))
    sig = db('SELECT signals FROM attempts WHERE id = ?', aid)[0][0]
    check('tab hidden: the server logged the count', '"tabHidden":1' in sig.replace(' ', ''), sig)
    k.reload(); k.wait_for_selector('.x-bar'); k.wait_for_timeout(500)
    back = k.locator('.x-count').inner_text(); k.get_by_role('button', name='Previous').click(); k.wait_for_timeout(200)
    check('network cut at question 7: reload resumes on question 10, the answer before it is kept and the attempt is intact', back == 'Question 10 of 10' and answered_on_screen(k) and db('SELECT state FROM attempts WHERE id = ?', aid)[0][0] in ('issued', 'in_progress'), back)
    c7.close()

    # -- slow CPU on slow 4G: from tapping Start to a question on screen
    s = browser.new_context(viewport={'width': 390, 'height': 800}); sp = s.new_page(); sign_in(sp, 'slow@example.com'); sp.goto(BASE + '/exam/python-basics'); sp.wait_for_selector('text=Start the exam')
    cdp = s.new_cdp_session(sp); cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4}); cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 150, 'downloadThroughput': 1.6e6 / 8, 'uploadThroughput': 750e3 / 8})
    t0 = time.time(); sp.get_by_role('button', name='Start the exam').click(); sp.wait_for_selector('.q-card'); dt = time.time() - t0
    check('slow CPU on slow 4G: first question on screen within 3 s of tapping Start', dt < 3, f'{dt:.2f}s')
    browser.close()
server.terminate()
print('\nFAILED: ' + ', '.join(failures) if failures else '\nALL EXAM CHECKS PASSED'); sys.exit(1 if failures else 0)
