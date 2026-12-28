"""Badges, passport and sharing (chat 8) in a real Chromium: renders the new screens at the eight widths of section 11 with the
four checks, and runs the flows: result to WhatsApp in three taps, a correct link, copy, revoke in two taps, the three badge states,
visibility with Seen by and blocks, the passport read offline, the sign-out wipe, keyboard only.
Usage: python3 tools/share.py   Writes contact sheets to /tmp/share. Exits 1 if any check fails.
(The public pages and the link preview are checked by tools/pages.py; here the link, the message, and the Print and QR buttons are.)"""
import ast, json, os, re, shutil, sqlite3, subprocess, sys, time, urllib.parse, urllib.request
import a11y, appserver
from playwright.sync_api import sync_playwright
from PIL import Image

PORT = 18127; BASE = f'http://127.0.0.1:{PORT}'; OUT = '/tmp/share'; DATA = '/tmp/share-data'
WIDTHS = (320, 390, 768, 1024, 1280, 1440, 1920, 2560)
shutil.rmtree(DATA, ignore_errors=True); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
subprocess.run(['node', 'scripts/stamp.js'], check=True, stdout=subprocess.DEVNULL)  # a stamped build, so the service worker works as it does for real
env = {**os.environ, 'ROOT': 'dist', 'DATA_DIR': DATA, 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory', 'DEV_INBOX': '1', 'PUBLIC_URL': f'http://127.0.0.1:{PORT}'}
server = appserver.start(env, BASE)
failures = []
def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))
    if not ok: failures.append(name)
    if not ok and os.environ.get('GITHUB_ACTIONS'): print(('::error title=' + __file__.split('/')[-1] + ' check failed::' + name + ((' [' + str(detail)[:300] + ']') if detail else '')).replace('\n', ' ')[:900])

# The four checks are the ones the learning surface uses: read them from tools/learning.py so there is one copy.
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
    bad = pg.evaluate(JS['CONTRAST']); check(f'{label}: text contrast 4.5 to 1', not bad, str(bad[:3]))
    x = a11y.problems(pg); check(f'{label}: controls named, one main heading', not x, str(x[:4]))
    y = a11y.large_text(pg); check(f'{label}: readable at twice the text size', not y, str(y[:4]))
    check(f'{label}: no sideways scroll', pg.evaluate('() => document.documentElement.scrollWidth <= window.innerWidth'))
    clip = pg.evaluate(JS['CLIP']); check(f'{label}: nothing clipped', not clip, str(clip[:3]))
    sm = pg.evaluate(JS['SMALL']); check(f'{label}: text at least 12 px', not sm, str(sm[:3]))
    m = pg.evaluate(JS['MOTION']); check(f'{label}: motion within 4b', m['loops'] == 0 and not m['bad'], str(m))
def idb(pg):
    return pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('skillink'); r.onsuccess = () => { const d = r.result; const out = {};
      const names = [...d.objectStoreNames]; let n = names.length; if (!n) return res(out);
      for (const s of names) { const q = d.transaction(s).objectStore(s).getAllKeys(); q.onsuccess = () => { out[s] = q.result; if (--n === 0) res(out); }; } }; r.onerror = () => res({}); })""")
def sheet(browser, name, state, path, ready, setup=None):
    """One screen at every width, signed in as the same person, with the four checks; stitched into a contact sheet."""
    shots = []
    for w in WIDTHS:
        c = browser.new_context(viewport={'width': w, 'height': 900}, storage_state=state); pg = c.new_page()
        pg.goto(BASE + path); pg.wait_for_selector(ready); (setup(pg) if setup else None); pg.wait_for_timeout(500)
        four(pg, f'{name} @{w}'); f = f'{OUT}/{name}-{w}.png'; pg.screenshot(path=f); shots.append(f); c.close()
    ims = [Image.open(f) for f in shots]; H = 700
    ims = [i.resize((max(1, int(i.width * H / i.height)), H)) for i in ims]
    im = Image.new('RGB', (sum(i.width for i in ims[:5]) + 40, H * 2 + 10), 'white'); x = 0
    for i in ims[:5]: im.paste(i, (x, 0)); x += i.width + 8
    x = 0
    for i in ims[5:]: im.paste(i, (x, H + 10)); x += i.width + 8
    im.save(f'{OUT}/sheet-{name}.png')
def seed_pass(uid, skill, minutes=30):
    t = int(time.time() * 1000); aid = f'seed-{skill}'
    db("INSERT INTO attempts (id, state, user_id, skill_id, bank_version, blueprint, pass_mark, issued_at, started_at, deadline_at, submitted_at, graded_at, final_at, score, passed, topics_to_review) VALUES (?, 'final', ?, ?, 1, '{}', 70, ?, ?, ?, ?, ?, ?, 90, 1, '[]')",
       aid, uid, skill, t - 3_600_000, t - 3_600_000, t - 1_800_000, t - 2_000_000, t - 2_000_000, t - minutes * 60_000)
    return aid

try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        # -- a guest is asked to sign in, and nothing breaks
        g = browser.new_context(viewport={'width': 390, 'height': 800}); gp = g.new_page(); errors = []; gp.on('pageerror', lambda e: errors.append(str(e)))
        for path, text in (('/passport', 'Sign in to keep your progress'), ('/passport/share', 'Sign in to share'), ('/passport/visibility', 'Sign in first'), ('/badges/anything', 'Sign in to see this badge')):
            gp.goto(BASE + path); gp.wait_for_selector(f'text={text}', timeout=6000); check(f'guest at {path} is asked to sign in', True)
        g.close()

        ctx = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='allow'); ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        ctx.route('https://wa.me/**', lambda r: r.fulfill(status=200, body='ok', content_type='text/plain'))
        page = ctx.new_page(); page.on('pageerror', lambda e: errors.append(str(e)))
        sign_in(page, 'ann@example.com'); uid = db('SELECT id FROM users WHERE email = ?', 'ann@example.com')[0][0]
        state = ctx.storage_state()

        # -- nothing yet: three honest empty states
        page.goto(BASE + '/passport'); page.wait_for_selector('text=No verified skills yet.'); check('empty passport says so and points to exams', page.get_by_role('link', name='Go to exams').count() == 1)
        page.goto(BASE + '/passport/share'); page.wait_for_selector('text=Nothing to share yet'); check('empty share screen says so and points to exams', page.get_by_role('link', name='Go to exams').count() >= 1)
        page.goto(BASE + '/passport/visibility'); page.wait_for_selector('text=You have no current badges yet'); check('visibility starts off, with no badges to choose and no employers', not page.locator('#on').is_checked() and page.locator('text=No employer has looked at you yet').count() == 1)

        # -- two passes seeded as final results; opening the result makes the badge
        a1 = seed_pass(uid, 'python-basics'); a2 = seed_pass(uid, 'sql-basics', 40)
        page.goto(BASE + f'/exam/result/{a1}'); page.wait_for_selector('text=Your badge is ready.')
        check('a pass says the badge is ready, with Share and See your badge', page.get_by_role('link', name='Share').count() == 1 and page.get_by_role('link', name='See your badge').count() == 1)
        check('the badge exists, signed, once', db('SELECT COUNT(*) FROM badges WHERE attempt_id = ?', a1)[0][0] == 1 and db('SELECT COUNT(*) FROM badge_log WHERE event = ? AND badge_id = (SELECT id FROM badges WHERE attempt_id = ?)', 'issued', a1)[0][0] == 1)
        bid1 = db('SELECT id FROM badges WHERE attempt_id = ?', a1)[0][0]

        # -- result to WhatsApp in three taps: Share, Create link, WhatsApp
        taps = 0
        page.get_by_role('link', name='Share').click(); taps += 1; page.wait_for_selector('text=Choose badges')
        boxes = page.locator('.check-row input'); only_this = [b.is_checked() for b in boxes.all()]
        check('from a result, Share has that badge ticked and nothing else', only_this.count(True) == 1 and len(only_this) == 2, str(only_this))
        page.get_by_role('button', name='Create link').click(); taps += 1; page.wait_for_selector('text=Your link is ready')
        wa = page.get_by_role('link', name='WhatsApp'); href = wa.get_attribute('href')
        with ctx.expect_page() as pop: wa.click(); taps += 1
        text = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)['text'][0]; url = re.search(r'https?://\S+', text).group(0)
        check('result to WhatsApp takes three taps', taps == 3, str(taps))
        pop.value.wait_for_load_state(); check('WhatsApp opens with the message', pop.value.url.startswith('https://wa.me/?text='), pop.value.url); pop.value.close()
        check('the link is a full address ending in 22 random characters', re.fullmatch(re.escape(BASE) + r'/p/[A-Za-z0-9_-]{22}', url) is not None, url)
        check('nothing about the person is in the link or the message', 'ann' not in text.replace('Skillink', '').lower().replace('learn', '') and 'example.com' not in text, text)
        row = db('SELECT id, badge_ids, expires_at - created_at FROM share_links')[0]
        check('the link covers the one badge and lasts 30 days', row[0] == url.rsplit('/', 1)[1] and json.loads(row[1]) == [bid1] and row[2] == 30 * 86_400_000, str(row))
        page.get_by_role('button', name='Copy link', exact=True).click(); page.wait_for_selector('text=Link copied')
        lid = url.rsplit('/', 1)[1]
        box = page.locator('.linkbox'); pr = box.get_by_role('link', name='Print view of this link, opens in a new tab'); qrb = box.get_by_role('link', name='QR code for this link, opens in a new tab')
        check('the new link has Print and QR code beside WhatsApp and Copy, for the same link', pr.count() == 1 and qrb.count() == 1 and pr.get_attribute('href') == f'/p/{lid}?print' and qrb.get_attribute('href') == f'/p/{lid}?qr' and pr.get_attribute('target') == '_blank' and 'noopener' in pr.get_attribute('rel'))
        with ctx.expect_page() as pop: pr.click()
        pop.value.wait_for_load_state(); pop.value.wait_for_selector('svg.qr')
        check('Print opens the print view of that link in a new tab, with its QR code and address', pop.value.url == f'{BASE}/p/{lid}?print' and pop.value.locator('.qrbox').is_visible() and url in pop.value.inner_text('.qrbox'), pop.value.url); pop.value.close()
        with ctx.expect_page() as pop: qrb.click()
        pop.value.wait_for_load_state(); pop.value.wait_for_selector('svg.qr')
        check('QR code opens the QR view of that link in a new tab', pop.value.url == f'{BASE}/p/{lid}?qr' and pop.value.locator('.view-qr svg.qr').count() == 1, pop.value.url); pop.value.close()
        check('an open link in the list has Copy link, Print, QR code and Revoke', page.locator('.link-row .row-actions').count() == 1 and page.locator('.link-row .row-actions a').count() == 2 and page.locator('.link-row .row-actions button').count() == 2)
        page.evaluate("() => navigator.clipboard.writeText('')")
        page.locator('.link-row .row-actions').get_by_role('button', name='Copy link from your list').click(); page.wait_for_timeout(400)
        check('an earlier link can be copied again', page.evaluate('() => navigator.clipboard.readText()') == url, page.evaluate('() => navigator.clipboard.readText()'))
        sp = ctx.new_page(); sp.goto(BASE + '/skills/python-basics'); sp.wait_for_selector('.sheet h1'); sp.wait_for_timeout(600)
        check('a verified skill says so on its own page too', 'Verified' in sp.inner_text('.sheet .meta'), sp.inner_text('.sheet .meta')); sp.close()
        check('the print view and the QR view are opens by a person, so each is counted once', db('SELECT COUNT(*) FROM link_opens')[0][0] == 2, str(db('SELECT COUNT(*) FROM link_opens')))
        check('Copy link puts the link on the clipboard', page.evaluate('() => navigator.clipboard.readText()') == url)
        check('the new link is listed as not opened yet', page.locator('.link-row', has_text='not opened yet').count() == 1)

        # -- revoking: from the passport, Share then Revoke is two taps, and it is final at once
        page.goto(BASE + '/passport'); page.wait_for_selector('.big-row')
        rev = 0; page.get_by_role('link', name='Share', exact=True).click(); rev += 1; page.wait_for_selector('text=Your links')
        page.get_by_role('button', name='Revoke this link').click(); rev += 1; page.wait_for_selector('text=No link is open right now.')
        check('revoking a link takes two taps from the passport', rev == 2)
        check('the link is revoked on the server, and listed under ended links', db('SELECT revoked_at IS NOT NULL FROM share_links')[0][0] == 1 and page.locator('summary', has_text='Ended links (1)').count() == 1)

        # -- the passport and the three badge states
        page.goto(BASE + '/passport'); page.wait_for_selector('.big-row')
        check('the passport lists both badges, how they were verified, and counts them', page.locator('.big-row').count() == 2 and page.locator('text=Online quiz, not supervised').count() == 2 and page.locator('text=2 verified skills').count() == 1, page.locator('.sheet').inner_text()[:200])
        page.goto(BASE + f'/badges/{bid1}'); page.wait_for_selector('.fact')
        check('a current badge: Verified, how it was verified, the bank version, Share', page.locator('.state.verified').count() == 1 and page.locator('text=Question bank version 1').count() == 1 and page.get_by_role('link', name='Share').count() == 1)
        stray = re.findall(r'\b(?:null|undefined|NaN)\b', page.locator('body').inner_text()); check('a badge without a revoke reason shows no stray null, undefined or NaN', not stray, str(stray))
        db('UPDATE badges SET expires_at = ? WHERE id = ?', int(time.time() * 1000) + 20 * 86_400_000, bid1)
        page.reload(); page.wait_for_selector('.fact')
        check('an expiring badge says so and offers the exam again', page.locator('.state.expiring').count() == 1 and page.get_by_role('link', name='Take the exam again').count() == 1)
        db('UPDATE badges SET revoked_at = ?, revoke_reason = ? WHERE id = ?', int(time.time() * 1000), 'checked by test', bid1)
        page.reload(); page.wait_for_selector('.fact')
        check('a revoked badge says it was withdrawn and cannot be shared', page.locator('.state.revoked').count() == 1 and page.locator('text=withdrawn').count() >= 1 and page.get_by_role('link', name='Share').count() == 0)
        page.goto(BASE + '/badges/not-a-real-id'); page.wait_for_selector('text=We could not find that badge'); check('an unknown badge is a calm not-found with a way back', page.get_by_role('link', name='Passport').count() >= 1)
        db('UPDATE badges SET revoked_at = NULL, revoke_reason = NULL WHERE id = ?', bid1)

        # -- visibility, Seen by and blocks
        now = int(time.time() * 1000)
        db('INSERT INTO users (id, email, role, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)', 'rec-1', 'rec@example.com', 'recruiter', now, now)
        db('INSERT INTO employers (id, owner_id, name, website, hiring_for, role_title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', 'emp-1', 'rec-1', 'Acme Ltd', 'https://acme.example', 'engineers', 'HR lead', now, now)
        db('INSERT INTO employer_views (employer_id, candidate_id, at) VALUES (?, ?, ?)', 'emp-1', uid, now - 86_400_000)
        page.goto(BASE + '/passport/visibility'); page.wait_for_selector('text=Acme Ltd')
        check('visibility is off by default and Seen by names the employer, not a person', not page.locator('#on').is_checked() and page.locator('text=rec@example.com').count() == 0 and page.locator('text=rec-1').count() == 0)
        page.locator('#on').check(); page.locator('.check-row input[id^="v-"]').first.check(); page.get_by_role('button', name='Save').click(); page.wait_for_selector('text=Approved employers can now find you')
        v = db('SELECT discoverable, shown_badge_ids, handle FROM candidate_visibility')[0]
        check('saving turns discovery on for the chosen badge only, with a handle that names no one', v[0] == 1 and len(json.loads(v[1])) == 1 and re.fullmatch(r'sk-[a-z2-9]{8}', v[2]) is not None, str(v))
        page.reload(); page.wait_for_selector('#on'); check('the setting is still there after a reload', page.locator('#on').is_checked())
        page.get_by_role('button', name='Block', exact=True).click(); page.wait_for_selector('text=blocked')
        check('Block takes one tap and is recorded', db('SELECT COUNT(*) FROM employer_blocks')[0][0] == 1)
        page.get_by_role('button', name='Unblock').click(); page.wait_for_function('() => !document.body.innerText.includes("blocked")')
        check('Unblock takes it back', db('SELECT COUNT(*) FROM employer_blocks')[0][0] == 0)
        page.locator('#on').uncheck(); page.get_by_role('button', name='Save').click(); page.wait_for_selector('text=Nobody can find you'); check('turning it off says nobody can find you', db('SELECT discoverable FROM candidate_visibility')[0][0] == 0)

        # -- Report next to Block in Seen by (T6): nothing is sent by the first tap, Cancel closes it, a blocked employer can still be reported
        report = lambda: page.get_by_role('button', name='Report', exact=True)
        check('each Seen by row offers Report next to Block', report().count() == 1 and page.get_by_role('button', name='Block', exact=True).count() == 1)
        report().click(); page.wait_for_selector('text=What happened?')
        check('Report opens a note box with Send report and Cancel, and sends nothing yet', page.get_by_role('button', name='Send report').count() == 1 and page.get_by_role('button', name='Cancel').count() == 1 and db('SELECT COUNT(*) FROM reports')[0][0] == 0)
        page.get_by_role('button', name='Cancel').click()
        check('Cancel closes the box and sends nothing', page.get_by_label('What happened?').count() == 0 and db('SELECT COUNT(*) FROM reports')[0][0] == 0)
        report().click(); page.get_by_label('What happened?').fill('They asked me to pay a fee for the interview.'); page.get_by_role('button', name='Send report').click(); page.wait_for_selector('text=Thanks. A person will read your report.')
        r = db("SELECT kind, target_id, note FROM reports WHERE kind = 'recruiter'"); check('Send report files one report about that employer with the note', r == [('recruiter', 'emp-1', 'They asked me to pay a fee for the interview.')], str(r))
        page.get_by_role('button', name='Block', exact=True).click(); page.wait_for_selector('text=blocked')
        report().click(); page.get_by_role('button', name='Send report').click(); page.wait_for_selector('text=Thanks. A person will read your report.')
        check('a blocked employer can still be reported, and a repeat is thanked, not filed twice', db("SELECT COUNT(*) FROM reports WHERE kind = 'recruiter'")[0][0] == 1 and page.get_by_role('button', name='Unblock').count() == 1)
        page.get_by_role('button', name='Unblock').click(); page.wait_for_function('() => !document.body.innerText.includes("blocked")')
        stray = re.findall(r'\b(?:null|undefined|NaN)\b', page.locator('body').inner_text()); check('Seen by shows no stray null, undefined or NaN after reporting', not stray, str(stray))
        db("DELETE FROM reports WHERE kind = 'recruiter'")

        # -- Report a problem on the exam result screen (T5): a separate box from the contest, a real report row, no stray words
        page.goto(BASE + f'/exam/result/{a1}'); page.wait_for_selector('.good-line')
        box = page.locator('details', has_text='Something went wrong with this exam?')
        check('the result screen offers a separate report box, closed at first', box.count() == 1 and box.get_attribute('open') is None)
        box.locator('summary').click(); page.wait_for_selector('text=What went wrong?')
        check('the box says it is about the exam and does not change the result', 'does not change your result' in box.inner_text(), box.inner_text()[:160])
        page.get_by_role('button', name='Send report').click(); page.wait_for_selector('text=Thanks. A person will read your report.')
        r = db("SELECT kind, target_id, note FROM reports WHERE kind = 'result'"); check('sending with no note files a result report about this attempt', r == [('result', a1, '')], str(r))
        page.goto(BASE + f'/exam/result/{a1}'); page.wait_for_selector('.good-line'); page.locator('details', has_text='Something went wrong with this exam?').locator('summary').click()
        page.get_by_label('What went wrong?').fill('  Question 4 showed two right answers.  '); page.get_by_role('button', name='Send report').click(); page.wait_for_selector('text=Thanks. A person will read your report.')
        check('a second send is thanked and not filed twice', db("SELECT COUNT(*) FROM reports WHERE kind = 'result'")[0][0] == 1, str(db("SELECT kind, target_id, note FROM reports")))
        stray = re.findall(r'\b(?:null|undefined|NaN)\b', page.locator('body').inner_text()); check('the result screen shows no stray null, undefined or NaN after reporting', not stray, str(stray))
        db("DELETE FROM reports WHERE kind = 'result'")

        # -- keyboard only: Create link with Enter
        page.goto(BASE + '/passport/share'); page.wait_for_selector('text=Choose badges'); before = db('SELECT COUNT(*) FROM share_links')[0][0]
        page.get_by_role('button', name='Create link').focus(); page.keyboard.press('Enter'); page.wait_for_selector('text=Your link is ready')
        check('the whole share flow works from the keyboard', db('SELECT COUNT(*) FROM share_links')[0][0] == before + 1)

        # -- the passport read offline: the last copy on the phone
        page.goto(BASE + '/passport'); page.wait_for_selector('.big-row'); page.wait_for_timeout(500)
        check('the passport is kept on the phone', 'p:passport' in idb(page).get('kv', []))
        ctx.set_offline(True); page.wait_for_timeout(200); page.goto(BASE + '/passport'); page.wait_for_selector('.big-row', timeout=8000)
        check('offline, the passport shows the last copy and says so', page.locator('.big-row').count() == 2 and page.locator('text=what the phone last saw').count() == 1)
        page.goto(BASE + '/passport/share'); page.wait_for_selector('text=You are offline'); check('offline, Share says it needs the internet and does not pretend', True)
        ctx.set_offline(False); page.wait_for_timeout(300)

        # -- contact sheets: open links and ended ones, at all eight widths with the four checks
        t = int(time.time() * 1000)
        db('INSERT INTO share_links (id, user_id, badge_ids, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', 'seedlinkOPEN0000000000a', uid, json.dumps([bid1]), t - 86_400_000, t + 6 * 86_400_000)
        db('INSERT INTO link_opens (link_id, at) VALUES (?, ?)', 'seedlinkOPEN0000000000a', t - 3_600_000); db('INSERT INTO link_opens (link_id, at) VALUES (?, ?)', 'seedlinkOPEN0000000000a', t - 1_800_000)
        db('INSERT INTO share_links (id, user_id, badge_ids, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', 'seedlinkOLD00000000000b', uid, json.dumps([bid1]), t - 20 * 86_400_000, t - 2 * 86_400_000)
        db('UPDATE badges SET expires_at = ? WHERE id = (SELECT id FROM badges WHERE attempt_id = ?)', t + 20 * 86_400_000, a2)
        db('INSERT OR IGNORE INTO employer_views (employer_id, candidate_id, at) VALUES (?, ?, ?)', 'emp-1', uid, t - 3_600_000)
        sheet(browser, 'passport', state, '/passport', '.big-row')
        sheet(browser, 'share', state, '/passport/share', '.check-row')
        sheet(browser, 'share-ready', state, '/passport/share', '.check-row', lambda pg: (pg.get_by_role('button', name='Create link').click(), pg.wait_for_selector('text=Your link is ready')))
        sheet(browser, 'badge', state, f'/badges/{bid1}', '.fact')
        sheet(browser, 'visibility', state, '/passport/visibility', '.check-row')
        sheet(browser, 'seenby-report', state, '/passport/visibility', '.check-row', lambda pg: pg.get_by_role('button', name='Report', exact=True).click())
        sheet(browser, 'result', state, f'/exam/result/{a1}', '.good-line')
        sheet(browser, 'result-report', state, f'/exam/result/{a1}', '.good-line', lambda pg: pg.locator('details', has_text='Something went wrong with this exam?').locator('summary').click())

        # -- sign-out wipes the passport from the phone
        page.goto(BASE + '/settings'); page.wait_for_selector('text=Sign out'); check('before sign-out the passport copy is on the phone', 'p:passport' in idb(page).get('kv', []))
        page.get_by_role('button', name='Sign out').click(); page.wait_for_timeout(800)
        check('sign-out wipes the passport copy', not any(str(k).startswith('p:') for k in idb(page).get('kv', [])), str(idb(page)))
        # -- Invitations (T12): what employers wrote to a person. Service workers are blocked here so that answers can be faked.
        inv = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='block')
        ip = inv.new_page(); ip.on('pageerror', lambda e: errors.append(str(e)))
        sign_in(ip, 'bea@example.com'); bea = db('SELECT id FROM users WHERE email = ?', 'bea@example.com')[0][0]
        ip.goto(BASE + '/passport'); ip.wait_for_selector('text=No verified skills yet.')
        ip.get_by_role('link', name='Invitations').click(); ip.wait_for_selector('text=No invitations yet')
        check('with no invitations the screen says so, under the warning about money', 'Never pay money to get a job' in ip.locator('.sheet').inner_text())
        sheet(browser, 'invitations-none', inv.storage_state(), '/passport/invitations', '.sheet p.muted')
        now = int(time.time() * 1000)
        LONG = 'a' * 160
        odd = {0: ('Ola <img src=x onerror=alert(1)> Ltd', 'sent', 'Hello Bea.\nWe liked your badges.\n\nReply when you can.', 'jobs+x?bcc=other@ola.example'),
               1: ('Link Co', 'sent', '', 'https://link.example/apply'),
               2: ('Odd Co', 'sent', LONG, 'javascript:alert(1)'),
               3: ('Said No Ltd', 'declined', 'x', 'a@said.example'),
               4: ('Stopped Ltd', 'blocked', 'x', 'a@stopped.example')}
        for i in range(22):
            name, st, msg, to = odd.get(i, (f'Company {i}', 'sent', 'We have a role.', f'hr@c{i}.example'))
            db('INSERT INTO users (id, email, role, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)', f'inv-u{i}', f'inv{i}@example.com', 'recruiter', now, now)
            db("INSERT INTO employers (id, owner_id, state, name, website, hiring_for, role_title, created_at, updated_at) VALUES (?, ?, 'approved', ?, ?, ?, ?, ?, ?)", f'inv-e{i}', f'inv-u{i}', name, 'https://x.example', 'staff', 'HR', now, now)
            db('INSERT INTO invites (id, state, employer_id, candidate_id, role_title, message, reply_to, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', f'invite-{i}', st, f'inv-e{i}', bea, 'Data entry clerk', msg, to, now - i * 60_000)
        ip.reload(); cards = ip.locator('.sheet article'); ip.wait_for_function('() => document.querySelectorAll(".sheet article").length === 20')
        first = cards.nth(0)
        check('an invitation names the employer and the role, and typed markup stays text', 'invited you for: Data entry clerk' in first.inner_text() and '<img' in first.inner_text() and ip.locator('.sheet article img').count() == 0)
        check('the message keeps its line breaks', first.locator('.invite-message').evaluate('(e) => getComputedStyle(e).whiteSpace') == 'pre-line')
        href = first.locator('a').get_attribute('href')
        check('an email reply address cannot add mail headers', href == 'mailto:jobs%2Bx%3Fbcc%3Dother@ola.example', href)
        a = cards.nth(1).locator('a')
        check('a web reply address opens apart, sending no referrer', a.get_attribute('href') == 'https://link.example/apply' and a.get_attribute('rel') == 'noopener noreferrer' and a.get_attribute('target') == '_blank')
        check('any other reply address is never a link', cards.nth(2).locator('a').count() == 0 and 'javascript:alert(1)' in cards.nth(2).inner_text())
        check('answered invitations say how, with no buttons', 'You said no.' in cards.nth(3).inner_text() and 'You blocked this employer' in cards.nth(4).inner_text() and cards.nth(3).locator('button').count() == 0 and cards.nth(4).locator('button').count() == 0)
        ip.route('**/api/v1/invites/*/decline', lambda r: r.abort())
        first.get_by_role('button', name='Say no').click(); first.locator('.err:not(:empty)').wait_for()
        check('offline, a No says why and can be tried again', 'offline' in first.locator('.err').inner_text() and first.get_by_role('button', name='Say no').is_enabled())
        ip.unroute('**/api/v1/invites/*/decline')
        first.get_by_role('button', name='Say no').click(); ip.wait_for_function('() => /You said no/.test(document.querySelector(".sheet article").innerText)')
        check('Say no is recorded, and the keyboard lands on the answer', db("SELECT state FROM invites WHERE id = 'invite-0'")[0][0] == 'declined' and first.locator('button').count() == 0 and ip.evaluate('() => document.activeElement?.getAttribute("role")') == 'status')
        second = cards.nth(1)
        second.get_by_role('button', name='Block this employer').click()
        check('blocking asks a second tap, with Keep focused', second.get_by_role('button', name='Yes, block them').count() == 1 and ip.evaluate('() => document.activeElement?.textContent') == 'Keep')
        check('nothing is blocked after one tap', db('SELECT COUNT(*) FROM employer_blocks WHERE candidate_id = ?', bea)[0][0] == 0)
        second.get_by_role('button', name='Keep').click()
        check('Keep goes back', second.get_by_role('button', name='Block this employer').count() == 1)
        second.get_by_role('button', name='Block this employer').click(); second.get_by_role('button', name='Yes, block them').click()
        ip.wait_for_function('() => /You blocked this employer/.test(document.querySelectorAll(".sheet article")[1].innerText)')
        check('the second tap blocks the employer', db('SELECT employer_id FROM employer_blocks WHERE candidate_id = ?', bea) == [('inv-e1',)])
        ip.get_by_role('button', name='Show more').click(); ip.wait_for_function('() => document.querySelectorAll(".sheet article").length === 22')
        check('Show more adds the rest, goes away, and moves the keyboard to the first new one', ip.get_by_role('button', name='Show more').count() == 0 and ip.evaluate('() => [...document.querySelectorAll(".sheet article [role=status]")].indexOf(document.activeElement)') == 20)
        st = inv.storage_state()
        sheet(browser, 'invitations', st, '/passport/invitations', '.sheet article')
        sheet(browser, 'invitations-block', st, '/passport/invitations', '.sheet article', lambda pg: pg.get_by_role('button', name='Block this employer').first.click())
        low = ip.evaluate("() => [...document.querySelectorAll('.sheet button')].filter((b) => b.checkVisibility() && b.getBoundingClientRect().height < 44).length")
        check('every button is at least 44 px tall', low == 0, str(low))
        words = ip.locator('body').inner_text()
        check('no stray null or undefined', not re.search(r'\b(null|undefined|NaN)\b', words))
        ip.route('**/api/v1/me/invites', lambda r: r.abort()); ip.reload(); ip.wait_for_selector('text=You are offline')
        check('offline, it does not claim the invitations are kept on the phone', 'not kept on this phone' in ip.locator('.sheet').inner_text() and 'will be kept' not in ip.locator('.sheet').inner_text())
        inv.close()

        # -- opportunities (chat 12): an honest count against real badges, a guest without one, ended and hostile listings
        now = int(time.time() * 1000)
        def job(i, title, skills, expires, company='Acme Ltd'):
            db("INSERT INTO jobs (id, title, company, apply_url, required_skill_ids, listed_at, expires_at, created_by) VALUES (?, ?, ?, 'https://acme.example/apply', ?, ?, ?, 'seed')", i, title, company, json.dumps(skills), now - 1000, expires)
        def stray(pg, label):
            found = re.findall(r'\b(?:null|undefined|NaN)\b', pg.locator('.sheet').inner_text()); check(f'{label}: no stray null, undefined or NaN', not found, str(found))
        guest = browser.new_context(viewport={'width': 390, 'height': 800}); jp = guest.new_page(); jp.on('pageerror', lambda e: errors.append(str(e)))
        jp.goto(BASE + '/jobs'); jp.wait_for_selector('text=No open jobs yet'); stray(jp, 'empty list')
        job('job-two', 'Junior data analyst', ['python-basics', 'sql-basics'], now + 9 * 86_400_000)
        job('job-long', '<img src=x>' + 'A' * 100, ['python-basics', 'ml-basics'], now + 9 * 86_400_000, 'B' * 80)
        job('job-over', 'Ended role', ['python-basics'], now - 10)
        jp.reload(); jp.wait_for_selector('.big-row')
        words = jp.locator('.sheet').inner_text()
        check('a guest sees open listings only, with no invented count', jp.locator('.big-row').count() == 2 and 'Ended role' not in words and 'You have' not in words and 'Sign in to see your skill match' in words)
        check('typed markup in a title stays text', jp.locator('.sheet img').count() == 0)
        stray(jp, 'guest list')
        jp.goto(BASE + '/jobs/job-over'); jp.wait_for_selector('text=no longer available'); check('an ended listing says it is gone', True)
        jp.goto(BASE + '/jobs/job-two'); jp.wait_for_selector('text=Skills this job needs')
        link = jp.get_by_role('link', name='Apply on employer site')
        check('Apply opens the employer site in a new tab, telling it nothing', link.get_attribute('href') == 'https://acme.example/apply' and link.get_attribute('target') == '_blank' and {'noopener', 'noreferrer'} <= set(link.get_attribute('rel').split()))
        check('a guest is asked to sign in to report', jp.get_by_role('link', name='Sign in to report this listing').count() == 1)
        stray(jp, 'guest listing')
        sheet(browser, 'jobs-guest', guest.storage_state(), '/jobs', '.big-row')
        jp.goto(BASE + '/jobs'); jp.get_by_role('link', name='Market at a glance').click(); jp.wait_for_selector('.figure')
        figs = jp.locator('.figure')
        check('the market is counted from the two open listings only', figs.count() == 2 and 'n = 2' in figs.first.inner_text() and 'Python basics' in figs.first.inner_text(), jp.locator('.sheet').inner_text()[:300])
        check('it claims nothing beyond the listings', 'not the whole job market' in jp.locator('.sheet').inner_text() and not re.search(r'salary|demand', jp.locator('.sheet').inner_text(), re.I))
        stray(jp, 'market'); sheet(browser, 'market', guest.storage_state(), '/insights/market', '.figure')
        guest.close()
        me = browser.new_context(viewport={'width': 390, 'height': 800}); mp = me.new_page(); mp.on('pageerror', lambda e: errors.append(str(e)))
        sign_in(mp, 'jo@example.com'); jo = db('SELECT id FROM users WHERE email = ?', 'jo@example.com')[0][0]
        db("INSERT INTO attempts (id, state, user_id, skill_id, bank_version, blueprint, pass_mark, issued_at, started_at, deadline_at, submitted_at, graded_at, final_at, score, passed, topics_to_review) VALUES ('seed-jo', 'final', ?, 'python-basics', 1, '{}', 70, ?, ?, ?, ?, ?, ?, 90, 1, '[]')", jo, now - 3_600_000, now - 3_600_000, now - 1_800_000, now - 2_000_000, now - 2_000_000, now - 1_800_000)
        mp.goto(BASE + '/jobs'); mp.wait_for_selector('.big-row')
        first = mp.locator('.big-row', has_text='Junior data analyst').inner_text()
        check('a verified skill counts: You have 1 of 2, and the missing one is named', 'You have 1 of 2' in first and 'Still needed: ' in first, first)
        stray(mp, 'signed list')
        sheet(browser, 'jobs', me.storage_state(), '/jobs', '.big-row')
        mp.get_by_role('link', name='Junior data analyst').click(); mp.wait_for_selector('text=Skills this job needs'); stray(mp, 'signed listing')
        mp.get_by_role('button', name='Report this listing').click(); mp.wait_for_selector('text=A person will read your report')
        check('the report is stored once, for this listing', db("SELECT COUNT(*) FROM reports WHERE kind = 'listing' AND target_id = 'job-two'")[0][0] == 1)
        sheet(browser, 'job-detail', me.storage_state(), '/jobs/job-two', '.sheet ul.plain')
        me.close()
        check('no script errors on any screen', not errors, str(errors[:3]))
        browser.close()
except Exception as _e:
    if os.environ.get('GITHUB_ACTIONS'): print('::error title=' + __file__.split('/')[-1] + ' stopped::' + repr(_e).replace('\n', ' ')[:800])
    raise
finally:
    server.terminate()
print('\nFAILED: ' + ', '.join(failures) if failures else '\nALL SHARE CHECKS PASSED'); sys.exit(1 if failures else 0)
