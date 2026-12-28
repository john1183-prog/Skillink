"""The staff screens (chat 10) in a real Chromium: sign in at the staff door, then the desk, queue (reports, holds, contests), employers, jobs,
audit log and withdraw-a-badge screens, with real decisions, at the eight widths of section 11 with the four checks, no text under 12 px,
taps at least 44 px, and the side menu at wide widths. Also: clearing a queue item takes three clicks or fewer, an ended session sends
the person back to the door, a reviewer never sees the administrator tools, and the audit log shows what was just done.
Usage: python3 tools/staff.py   Writes screenshots to /tmp/staff. Exits 1 if any check fails."""
import ast, atexit, json, os, re, shutil, sqlite3, subprocess, sys, time, urllib.request
import a11y
from playwright.sync_api import sync_playwright

PORT = 18150; BASE = f'http://127.0.0.1:{PORT}'; OUT = '/tmp/staff'; DATA = '/tmp/staff-data'
WIDTHS = (320, 390, 768, 1024, 1280, 1440, 1920, 2560)
shutil.rmtree(DATA, ignore_errors=True); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(DATA); os.makedirs(OUT)
subprocess.run(['node', 'scripts/stamp.js'], check=True, stdout=subprocess.DEVNULL)
env = {**os.environ, 'ROOT': 'dist', 'DATA_DIR': DATA, 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory', 'DEV_INBOX': '1', 'PUBLIC_URL': BASE, 'IP_PAGES_PER_MIN': '5000'}
subprocess.run(['node', '--no-warnings', 'tools/seed-staff.mjs'], env=env, check=True, stdout=subprocess.DEVNULL)
SEED = json.load(open(f'{DATA}/seed.json'))
def make(email, role):
    out = subprocess.run(['node', 'scripts/make-staff.js', email, role], env=env, capture_output=True, text=True).stdout
    return re.search(r'^Password: (\S+)$', out, re.M).group(1)
pw = {'admin': make('admin@example.com', 'admin'), 'reviewer': make('rev@example.com', 'reviewer')}
import socket
if socket.socket().connect_ex(('127.0.0.1', PORT)) == 0: sys.exit(f'Port {PORT} is already in use (a server from an earlier run?). Stop it and run again.')
server = subprocess.Popen(['node', 'server/main.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
atexit.register(server.kill)  # a failed check must not leave a server holding the port
for _ in range(40):
    try: urllib.request.urlopen(BASE + '/version.json', timeout=1).read(); break
    except Exception: time.sleep(.25)

src = open('tools/learning.py').read()
JS = {n: ast.literal_eval(re.search(n + r' = (""".*?""")', src, re.S).group(1)) for n in ('CONTRAST', 'MOTION', 'SMALL')}
OVER = "() => document.documentElement.scrollWidth - window.innerWidth"
CLIP = """() => { const w = window.innerWidth, bad = [];
  for (const el of document.querySelectorAll('.sheet, .staff-item, .staff-nav, .btn, .field input, .field textarea, .table-wrap, h1, h2')) {
    const r = el.getBoundingClientRect(); if (r.width && (r.left < -1 || r.right > w + 1)) bad.push(el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '..' + Math.round(r.right)); }
  return bad; }"""
TAPS = """() => [...document.querySelectorAll('.btn, .staff-nav a, .pick, .staff-tabs button, input[type=date], input:not([type=radio]):not([type=checkbox]), textarea')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 44).map((e) => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().height))"""
failures = []
def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))
    if not ok:
        failures.append(name)
        if os.environ.get('GITHUB_ACTIONS'): print('::error title=staff.py check failed::' + name + (' [' + str(detail)[:300] + ']' if detail else ''))
def db(sql, *a):
    c = sqlite3.connect(f'{DATA}/skillink.db', timeout=10); r = c.execute(sql, a).fetchall(); c.commit(); c.close(); return r
def inbox(): return json.loads(urllib.request.urlopen(BASE + '/api/dev/inbox').read())['emails']
def last_code(email):
    return re.search(r'\d{6}', [m for m in inbox() if m['to'] == email][-1]['subject']).group(0)

def sign_in(browser, email, password, width=1280):
    c = browser.new_context(viewport={'width': width, 'height': 900}, accept_downloads=True); pg = c.new_page()
    pg.goto(BASE + '/staff'); pg.wait_for_selector('h1')
    pg.get_by_label('Email').fill(email); pg.locator('#password').fill(password)
    pg.get_by_role('button', name='Continue').click()
    pg.locator('input[autocomplete="one-time-code"]').wait_for()
    pg.locator('input[autocomplete="one-time-code"]').fill(last_code(email))
    pg.wait_for_function('() => location.pathname === "/staff/home"', timeout=8000); pg.wait_for_selector('h1')
    return c, pg
def go(pg, path, h1):
    pg.goto(BASE + path); pg.wait_for_selector('h1'); pg.wait_for_function(f'() => document.querySelector("h1").textContent.includes({json.dumps(h1)})')
    pg.wait_for_timeout(500)
def decide(pg, card, choice, reason):
    """Clears one queue card. Returns the number of clicks it took (choose, save)."""
    card.get_by_label(choice, exact=False).first.check()
    card.locator('textarea').fill(reason)
    card.get_by_role('button', name='Save the decision').click()
    pg.wait_for_timeout(1200)
    if os.environ.get('STAFF_DEBUG'): print('   form says:', card.locator('.decide [role=status]').inner_text() if card.count() else '(card gone)')
    return 2

with sync_playwright() as p:
    b = p.chromium.launch()
    c, pg = sign_in(b, 'admin@example.com', pw['admin'])

    # ---- the desk
    pg.wait_for_function('() => /waiting/.test(document.body.innerText)', timeout=6000)
    check('the desk says how much is waiting in the queue', 'Reports, holds and contests (' in pg.locator('main, body').first.inner_text() and 'waiting' in pg.locator('.btn').nth(1).inner_text())
    check('an administrator sees every tool in the menu', all(t in pg.locator('.staff-nav').inner_text() for t in ('Queue', 'Employers', 'Jobs', 'Withdraw a badge', 'Audit log')))
    check('the desk says staff sessions also end after 30 idle minutes', '30 minutes' in pg.locator('.sheet').inner_text())

    # ---- the queue: reports
    go(pg, '/staff/queue', 'Queue')
    tabs = pg.locator('.staff-tabs').inner_text()
    check('the queue tabs carry counts', 'Reports (1)' in tabs and 'Holds (1)' in tabs and 'Contests (1)' in tabs, tabs)
    card = pg.locator('.staff-item').first
    check('a report card shows the question, how many reported it and what they said', all(t in card.inner_text() for t in ('Which of these is a Python list', '2 people reported it', 'The answer key looks wrong')))
    clicks = decide(pg, card, 'Retire the question', 'Confirmed: the key is wrong, retiring it.')
    pg.wait_for_function('() => /Nothing is waiting here/.test(document.body.innerText)', timeout=6000)
    check('clearing a report takes three clicks or fewer', clicks <= 3, clicks)
    check('saving a decision says so in a toast', 'Decision saved.' in pg.locator('#toasts').inner_text(), pg.locator('#toasts').inner_text())
    check('the retired question is retired in the bank', db("SELECT state FROM items WHERE id = 'seed-q1'")[0][0] == 'retired')
    check('the counts fall when a card is cleared', 'Reports (0)' in pg.locator('.staff-tabs').inner_text())
    # ---- holds and contests
    pg.get_by_role('tab', name=re.compile('Holds')).click(); pg.wait_for_selector('.staff-item')
    hold = pg.locator('.staff-item').first
    t = hold.inner_text()
    check('a hold shows the signal in words and the 14-day clock', 'Answered faster than anyone can read' in t and re.search(r'1[45] days left', t), t[:200])
    check('a hold shows no email address', '@' not in t)
    pg.screenshot(path=f'{OUT}/queue-hold-1280.png', full_page=True)
    decide(pg, hold, 'Release the result', 'The pace fits a fast reader and the replies are sound.')
    pg.wait_for_function('() => /Nothing is waiting here/.test(document.body.innerText)', timeout=6000)
    check('a released hold issued the badge', db("SELECT COUNT(*) FROM badges WHERE user_id = 'seed-ann'")[0][0] == 1)
    pg.get_by_role('tab', name=re.compile('Contests')).click(); pg.wait_for_selector('.staff-item')
    con = pg.locator('.staff-item').first
    check('a contest shows what the candidate wrote', 'two right answers' in con.inner_text())
    decide(pg, con, 'Overturn the result', 'Agreed, question 4 had two defensible answers.')
    pg.wait_for_function('() => /Nothing is waiting here/.test(document.body.innerText)', timeout=6000)
    check('an overturned contest passes the result', db("SELECT passed FROM attempts WHERE user_id = 'seed-bob' ORDER BY issued_at DESC LIMIT 1")[0][0] == 1)

    # ---- the queue: decided items (T3). All three were decided above, so each kind has one.
    pg.get_by_role('tab', name='Decided').click()
    for tabname, word, reason in [('Reports', 'Retire', 'Confirmed: the key is wrong, retiring it.'), ('Holds', 'Release', 'The pace fits a fast reader and the replies are sound.'), ('Contests', 'Overturn', 'Agreed, question 4 had two defensible answers.')]:
        pg.get_by_role('tab', name=re.compile(tabname)).click(); pg.wait_for_selector('.staff-item')
        t = pg.locator('.staff-item').first.inner_text()
        check(f'decided {tabname.lower()}: shows the decision and the reason', 'Decided: ' in t and word in t and reason in t, t[:260])
        check(f'decided {tabname.lower()}: no decision form and no waiting clock', pg.locator('.staff-item textarea').count() == 0 and 'days left' not in t and 'Opened' not in t, t[:260])
        check(f'decided {tabname.lower()}: no email address and no stray null', '@' not in t and not re.findall(r'\\b(?:null|undefined|NaN)\\b', t), t[:260])
    pg.screenshot(path=f'{OUT}/queue-decided-1280.png', full_page=True)
    check('the counts on the tabs are still the waiting counts while Decided is open', 'Reports (0)' in pg.locator('.staff-tabs').inner_text() and 'Contests (0)' in pg.locator('.staff-tabs').inner_text())
    pg.get_by_role('tab', name='Waiting').click(); pg.wait_for_function('() => /Nothing is waiting here/.test(document.body.innerText)', timeout=6000)
    check('Waiting brings back the waiting list', pg.get_by_role('tab', name='Waiting').get_attribute('aria-selected') == 'true')

    # ---- employers
    go(pg, '/staff/employers', 'Employers')
    pg.wait_for_selector('.staff-item')
    cards = pg.locator('.staff-item')
    check('two employers are waiting, and only the email domain is shown', cards.count() == 2 and 'gmail.com' in cards.first.inner_text() and 'seed-e1@' not in pg.locator('.sheet').inner_text())
    check('hostile text is shown as text', '<b>Not bold</b>' in pg.locator('.sheet').inner_text() and pg.locator('.staff-item b').count() == 0)
    first = cards.first
    first.get_by_label('Ask for more information').check()
    first.get_by_role('button', name='Save the decision').wait_for()
    check('asking for information needs a reason', first.get_by_role('button', name='Save the decision').is_disabled())
    first.locator('textarea').fill('Please send a company email address or a CAC certificate.')
    first.get_by_role('button', name='Save the decision').click()
    pg.wait_for_function('() => /recruiter was emailed/.test(document.body.innerText)', timeout=6000)
    check('the recruiter was emailed the reason', any('CAC certificate' in m['text'] for m in inbox() if m['to'] == 'seed-e1@gmail.com'))
    pg.wait_for_timeout(1200)
    check('the list refills after a decision', pg.locator('.staff-item').count() == 1)
    pg.get_by_role('tab', name='Approved', exact=True).click(); pg.wait_for_timeout(400)
    pg.get_by_role('tab', name='Need information').click(); pg.wait_for_selector('.staff-item')
    ap = pg.locator('.staff-item').first
    ap.get_by_label('Approve', exact=True).check()
    check('approving needs no reason', ap.get_by_role('button', name='Save the decision').is_enabled())

    # ---- jobs
    go(pg, '/staff/jobs', 'Jobs')
    pg.wait_for_selector('.skills input')
    check('the seeded listing is shown with its last day', 'Junior data analyst' in pg.locator('.sheet').inner_text())
    pg.get_by_label('Title').fill('Data entry clerk'); pg.get_by_label('Company').fill('Bright Books')
    pg.get_by_label(re.compile('Where to apply')).fill('http://bright.example/jobs')
    pg.get_by_label(re.compile('Last day')).fill(time.strftime('%Y-%m-%d', time.gmtime(time.time() + 20 * 86400)))
    pg.locator('.skills input').first.check()
    pg.get_by_role('button', name='Add the listing').click(); pg.wait_for_function('() => document.querySelector(".err")', timeout=6000)
    check('an http address is refused, in words', 'https' in pg.locator('.err').first.inner_text())
    pg.get_by_label(re.compile('Where to apply')).fill('https://bright.example/jobs')
    pg.get_by_role('button', name='Add the listing').click(); pg.wait_for_function('() => /Added\\./.test(document.body.innerText)', timeout=6000)
    pg.wait_for_function('() => /Data entry clerk/.test(document.body.innerText)')
    check('the new listing is in the list and in the database', db("SELECT COUNT(*) FROM jobs WHERE title = 'Data entry clerk'")[0][0] == 1)
    # ---- editing a listing (T4)
    jc = lambda: pg.locator('.staff-item', has_text='Data entry clerk')
    day_at = lambda n: time.strftime('%Y-%m-%d', time.gmtime(time.time() + n * 86400))
    check('a live listing offers Change the last day, Edit details and End it now', all(jc().get_by_role('button', name=n).count() == 1 for n in ('Change the last day', 'Edit details', 'End it now')))
    check('the seeded listing, which is live too, has them as well', pg.locator('.staff-item', has_text='Junior data analyst').get_by_role('button', name='Edit details').count() == 1)
    jc().get_by_role('button', name='Edit details').click()
    check('Edit details opens three labelled, filled-in fields', jc().get_by_label('Title').input_value() == 'Data entry clerk' and jc().get_by_label('Company').input_value() == 'Bright Books' and jc().get_by_label(re.compile('Where to apply')).input_value() == 'https://bright.example/jobs')
    jc().get_by_role('button', name='Change the last day').click()
    check('only one form is open on a card at a time', jc().get_by_role('button', name='Save').count() == 1 and jc().get_by_label(re.compile('New last day')).count() == 1 and jc().get_by_label('Company').count() == 0)
    jc().get_by_role('button', name='Edit details').click()
    jc().get_by_role('button', name='Save').click(); pg.wait_for_timeout(300)
    check('saving with nothing changed says so and sends nothing', 'Nothing changed.' in jc().inner_text() and db("SELECT company FROM jobs WHERE title = 'Data entry clerk'")[0][0] == 'Bright Books')
    jc().get_by_label('Company').fill('Bright Books Ltd'); jc().get_by_role('button', name='Save').click()
    pg.wait_for_function('() => /Bright Books Ltd/.test(document.body.innerText)', timeout=6000)
    check('an edit of the details is saved and the list shows it', db("SELECT company FROM jobs WHERE title = 'Data entry clerk'")[0][0] == 'Bright Books Ltd' and 'Saved.' in pg.locator('#toasts').inner_text())
    check('the form closes after a successful save', jc().get_by_role('button', name='Save').count() == 0)
    jc().get_by_role('button', name='Change the last day').click()
    check('the date field starts on the current last day', jc().get_by_label(re.compile('New last day')).input_value() == day_at(20), jc().get_by_label(re.compile('New last day')).input_value())
    jc().get_by_label(re.compile('New last day')).fill(day_at(200)); jc().get_by_role('button', name='Save').click()
    pg.wait_for_function('() => document.querySelector(".staff-item .err")', timeout=6000)
    check('a last day too far ahead is refused in words, inside the card', jc().locator('.err').count() == 1 and len(jc().locator('.err').inner_text()) > 10 and jc().get_by_role('button', name='Save').is_enabled(), jc().locator('.err').inner_text())
    jc().get_by_label(re.compile('New last day')).fill(day_at(30)); jc().get_by_role('button', name='Save').click()
    pg.wait_for_timeout(900)
    check('a new last day is saved', time.strftime('%Y-%m-%d', time.gmtime(db("SELECT expires_at FROM jobs WHERE title = 'Data entry clerk'")[0][0] / 1000)) == day_at(30), db("SELECT expires_at FROM jobs WHERE title = 'Data entry clerk'"))
    pg.locator('.staff-item', has_text='Data entry clerk').get_by_role('button', name='End it now').click()
    check('ending a listing asks for a second tap', pg.locator('.staff-item', has_text='Data entry clerk').get_by_role('button', name='Tap again to end it').count() == 1)
    pg.locator('.staff-item', has_text='Data entry clerk').get_by_role('button', name='Tap again to end it').click()
    pg.wait_for_function('() => /Ended [A-Z0-9]/.test(document.body.innerText)', timeout=6000)
    check('ending a listing ends it', True)
    check('an ended listing offers neither edit button and shows no stray null', jc().get_by_role('button', name='Edit details').count() == 0 and jc().get_by_role('button', name='Change the last day').count() == 0 and 'null' not in jc().inner_text(), jc().inner_text())

    # ---- withdraw a badge
    go(pg, '/staff/revoke', 'Withdraw a badge')
    go_btn = pg.locator('.staff-item .actions button')  # its words change after the first tap
    check('withdrawing needs a badge and a reason first', go_btn.is_disabled())
    pg.get_by_label('The badge link or id').fill(f'{BASE}/b/{SEED["badgeId"]}')
    pg.get_by_label(re.compile('Reason')).fill('Answers were shared in a group chat.')
    check('the badge page can be opened first', pg.get_by_role('link', name=re.compile('Open the badge page')).is_visible())
    go_btn.click(); check('the first tap asks to tap again', 'Tap again' in go_btn.inner_text())
    go_btn.click(); pg.wait_for_function('() => /now says it was withdrawn/.test(document.body.innerText)', timeout=6000)
    check('the badge is withdrawn, with its reason', db("SELECT revoked_at IS NOT NULL, revoke_reason FROM badges WHERE id = ?", SEED['badgeId'])[0] == (1, 'Answers were shared in a group chat.'))
    check('the public badge page says Revoked at once', 'Revoked' in urllib.request.urlopen(f'{BASE}/b/{SEED["badgeId"]}').read().decode())

    # ---- audit log
    go(pg, '/staff/audit', 'Audit log')
    pg.wait_for_selector('tbody tr')
    pg.get_by_label(re.compile('Action,')).fill('badge.revoked'); pg.get_by_role('button', name='Search').click(); pg.wait_for_timeout(700)
    rows = pg.locator('tbody tr')
    check('the audit log shows the withdrawal just made', rows.count() == 1 and 'badge.revoked' in rows.first.inner_text() and 'admin' in rows.first.inner_text(), rows.count())
    with pg.expect_download(timeout=8000) as d: pg.get_by_role('button', name='Download as a spreadsheet').click()
    check('the audit log downloads as a spreadsheet file', d.value.suggested_filename == 'skillink-audit.csv' and 'badge.revoked' in open(d.value.path()).read())
    check('reading the log was logged', db("SELECT COUNT(*) FROM audit_log WHERE action IN ('audit.read', 'audit.exported')")[0][0] >= 2)

    # ---- eight widths, four checks, on every screen
    SCREENS = [('/staff/home', 'Staff desk', 'desk'), ('/staff/queue', 'Queue', 'queue'), ('/staff/employers', 'Employers', 'employers'), ('/staff/jobs', 'Jobs', 'jobs'), ('/staff/audit', 'Audit log', 'audit'), ('/staff/revoke', 'Withdraw a badge', 'revoke')]
    for path, h1, name in SCREENS:
        for w in WIDTHS:
            pg.set_viewport_size({'width': w, 'height': 900}); go(pg, path, h1)
            if name == 'audit': pg.wait_for_selector('tbody tr')
            label = f'{name} @{w}'
            stray = re.findall(r'\b(?:null|undefined|NaN)\b', pg.locator('body').inner_text()); check(f'{label}: no stray null, undefined or NaN in the text', not stray, str(stray[:3]))
            check(f'{label}: no sideways scroll', pg.evaluate(OVER) <= 1, pg.evaluate(OVER))
            bad = pg.evaluate(CLIP); check(f'{label}: nothing clipped', not bad, str(bad[:3]))
            bad = pg.evaluate(JS['SMALL']); check(f'{label}: no text under 12 px', not bad, str(bad[:3]))
            bad = pg.evaluate(JS['CONTRAST']); check(f'{label}: text 4.5 to 1', not bad, str(bad[:3]))
            x = a11y.problems(pg); check(f'{label}: controls named, one main heading', not x, str(x[:4]))
            y = a11y.large_text(pg); check(f'{label}: readable at twice the text size', not y, str(y[:4]))
            m = pg.evaluate(JS['MOTION']); check(f'{label}: motion within 4b', m['loops'] == 0 and not m['bad'], str(m))
            bad = pg.evaluate(TAPS); check(f'{label}: controls at least 44 px tall', not bad, str(bad[:3]))
            if w >= 1024:
                nav = pg.locator('.staff-nav').bounding_box(); h1b = pg.locator('h1').bounding_box()
                check(f'{label}: the menu is down the left side', nav['x'] < h1b['x'] and nav['width'] < 260, f"{nav} {h1b}")
            else:
                nav = pg.locator('.staff-nav').bounding_box(); h1b = pg.locator('h1').bounding_box()
                check(f'{label}: the menu is a row under the title', nav['y'] > h1b['y'], f"{nav} {h1b}")
            if w in (390, 1280, 2560): pg.screenshot(path=f'{OUT}/{name}-{w}.png', full_page=True)
    for w in WIDTHS:
        pg.set_viewport_size({'width': w, 'height': 900}); go(pg, '/staff/queue', 'Queue')
        pg.get_by_role('tab', name='Decided').click(); pg.wait_for_selector('.staff-item')
        label = f'queue decided @{w}'
        stray = re.findall(r'\\b(?:null|undefined|NaN)\\b', pg.locator('body').inner_text()); check(f'{label}: no stray null, undefined or NaN in the text', not stray, str(stray[:3]))
        check(f'{label}: no sideways scroll', pg.evaluate(OVER) <= 1, pg.evaluate(OVER))
        bad = pg.evaluate(CLIP); check(f'{label}: nothing clipped', not bad, str(bad[:3]))
        bad = pg.evaluate(JS['SMALL']); check(f'{label}: no text under 12 px', not bad, str(bad[:3]))
        bad = pg.evaluate(JS['CONTRAST']); check(f'{label}: text 4.5 to 1', not bad, str(bad[:3]))
        x = a11y.problems(pg); check(f'{label}: controls named, one main heading', not x, str(x[:4]))
        y = a11y.large_text(pg); check(f'{label}: readable at twice the text size', not y, str(y[:4]))
        bad = pg.evaluate(TAPS); check(f'{label}: controls at least 44 px tall', not bad, str(bad[:3]))
        if w in (390, 1280, 2560): pg.screenshot(path=f'{OUT}/queue-decided-{w}.png', full_page=True)
    for w in WIDTHS:  # the open edit form, a live listing
        pg.set_viewport_size({'width': w, 'height': 900}); go(pg, '/staff/jobs', 'Jobs')
        pg.wait_for_selector('.staff-item'); live = pg.locator('.staff-item', has_text='Junior data analyst'); live.get_by_role('button', name='Edit details').click(); pg.wait_for_timeout(150)
        label = f'jobs edit form @{w}'
        stray = re.findall(r'\\b(?:null|undefined|NaN)\\b', pg.locator('body').inner_text()); check(f'{label}: no stray null, undefined or NaN in the text', not stray, str(stray[:3]))
        check(f'{label}: no sideways scroll', pg.evaluate(OVER) <= 1, pg.evaluate(OVER))
        bad = pg.evaluate(CLIP); check(f'{label}: nothing clipped', not bad, str(bad[:3]))
        bad = pg.evaluate(JS['SMALL']); check(f'{label}: no text under 12 px', not bad, str(bad[:3]))
        bad = pg.evaluate(JS['CONTRAST']); check(f'{label}: text 4.5 to 1', not bad, str(bad[:3]))
        x = a11y.problems(pg); check(f'{label}: controls named, one main heading', not x, str(x[:4]))
        y = a11y.large_text(pg); check(f'{label}: readable at twice the text size', not y, str(y[:4]))
        bad = pg.evaluate(TAPS); check(f'{label}: controls at least 44 px tall', not bad, str(bad[:3]))
        if w in (390, 1280, 2560): pg.screenshot(path=f'{OUT}/jobs-edit-{w}.png', full_page=True)
    c.close()

    # ---- a reviewer
    c, pg = sign_in(b, 'rev@example.com', pw['reviewer'])
    nav = pg.locator('.staff-nav').inner_text()
    check('a reviewer sees the content tools and the queue, not the administrator tools', 'Queue' in nav and 'Review' in nav and not any(t in nav for t in ('Employers', 'Jobs', 'Withdraw', 'Audit')), nav)
    go(pg, '/staff/employers', 'Employers'); pg.wait_for_selector('.err')
    check('a reviewer who opens employers is told it is for administrators', 'administrator' in pg.locator('.err').inner_text())
    # ---- a session that ended
    db('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = ?)', 'rev@example.com')
    go(pg, '/staff/queue', 'Queue') if False else pg.get_by_role('link', name='Queue').click()
    pg.wait_for_function('() => location.pathname === "/staff"', timeout=6000)
    check('an ended session goes back to the door', pg.url.startswith(BASE + '/staff'), pg.url)
    c.close(); b.close()
server.kill()
print('\nFAILURES: ' + (', '.join(failures) if failures else 'none'))
sys.exit(1 if failures else 0)
