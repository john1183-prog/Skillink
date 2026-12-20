"""The recruiter's home (chat 11) in a real Chromium: sign in at the recruiter door, join, and every state the employer can be in
(pending, needs info, approved, not approved, suspended), each at the eight widths of section 11 with the four checks, no text under
12 px, taps at least 44 px, and no stray words like "null". Also: a free-mail address is asked for a CAC number, an edit that changes
something sends needs_info back to pending (E108), an approved employer's identity is fixed on screen, and Download my data holds the
employer record. Usage: python3 tools/hire.py   Writes screenshots to /tmp/hire. Exits 1 if any check fails."""
import ast, atexit, json, os, re, shutil, socket, sqlite3, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

PORT = 18160; BASE = f'http://127.0.0.1:{PORT}'; OUT = '/tmp/hire'; DATA = '/tmp/hire-data'
WIDTHS = (320, 390, 768, 1024, 1280, 1440, 1920, 2560)
shutil.rmtree(DATA, ignore_errors=True); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(DATA); os.makedirs(OUT)
subprocess.run(['node', 'scripts/stamp.js'], check=True, stdout=subprocess.DEVNULL)
env = {**os.environ, 'ROOT': 'dist', 'DATA_DIR': DATA, 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory', 'DEV_INBOX': '1', 'PUBLIC_URL': BASE, 'IP_PAGES_PER_MIN': '5000'}
subprocess.run(['node', '--no-warnings', 'tools/seed-hire.mjs'], env=env, check=True, stdout=subprocess.DEVNULL)
SEED = json.load(open(f'{DATA}/seed.json'))
if socket.socket().connect_ex(('127.0.0.1', PORT)) == 0: sys.exit(f'Port {PORT} is already in use (a server from an earlier run?). Stop it and run again.')
server = subprocess.Popen(['node', 'server/main.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
atexit.register(server.kill)
for _ in range(40):
    try: urllib.request.urlopen(BASE + '/version.json', timeout=1).read(); break
    except Exception: time.sleep(.25)

src = open('tools/learning.py').read()
JS = {n: ast.literal_eval(re.search(n + r' = (""".*?\"\"\")', src, re.S).group(1)) for n in ('CONTRAST', 'SMALL')}
OVER = "() => document.documentElement.scrollWidth - window.innerWidth"
CLIP = """() => { const w = window.innerWidth, bad = [];
  for (const el of document.querySelectorAll('.sheet, .btn, .field input, .verdict, h1, h2')) {
    const r = el.getBoundingClientRect(); if (r.width && (r.left < -1 || r.right > w + 1)) bad.push(el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '..' + Math.round(r.right)); }
  return bad; }"""
TAPS = """() => [...document.querySelectorAll('.sheet .btn, .sheet input, .sheet button')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 44).map((e) => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().height))"""
failures = []
def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))
    if not ok:
        failures.append(name)
        if os.environ.get('GITHUB_ACTIONS'): print('::error title=hire.py check failed::' + name + (' [' + str(detail)[:300] + ']' if detail else ''))
def db(sql, *a):
    c = sqlite3.connect(f'{DATA}/skillink.db', timeout=10); r = c.execute(sql, a).fetchall(); c.commit(); c.close(); return r
def last_code(email):
    emails = json.loads(urllib.request.urlopen(BASE + '/api/dev/inbox').read())['emails']
    return re.search(r'\d{6}', [m for m in emails if m['to'] == email][-1]['subject']).group(0)
def sign_in(pg, email):
    pg.goto(BASE + '/hire/signin'); pg.get_by_role('button', name='Create an account').click()
    pg.get_by_label('Email').fill(email); pg.get_by_role('button', name='Send code').click()
    pg.locator('input[autocomplete="one-time-code"]').wait_for(); pg.locator('input[autocomplete="one-time-code"]').fill(last_code(email))
    pg.get_by_role('button', name='Skip for now').click(timeout=8000)
    pg.wait_for_function('() => location.pathname === "/hire"', timeout=8000); pg.wait_for_selector('.sheet h1', timeout=8000)
def h1(pg): return pg.locator('.sheet h1').inner_text()
def open_home(pg, expect):
    pg.goto(BASE + '/hire'); pg.wait_for_function('(t) => document.querySelector(".sheet h1") && document.querySelector(".sheet h1").innerText === t', arg=expect, timeout=8000)
def set_state(email, state, reason=None):
    db("UPDATE employers SET state = ?, reason = ? WHERE owner_id = (SELECT id FROM users WHERE email = ?)", state, reason, email)
def fill(pg, name='Acme Ltd', site='https://acme-test.example', hire='data entry staff', role='HR manager', cac=None):
    pg.get_by_label('Company or organisation name').fill(name); pg.get_by_label('Website').fill(site)
    pg.get_by_label('What you hire for').fill(hire); pg.get_by_label('Your job title').fill(role)
    if cac is not None: pg.get_by_label('CAC registration number').fill(cac)
def sheet(pg, name):
    for w in WIDTHS:
        pg.set_viewport_size({'width': w, 'height': 900}); pg.wait_for_timeout(120)
        label = f'{name} @{w}'
        stray = re.findall(r'\b(?:null|undefined|NaN)\b', pg.locator('body').inner_text()); check(f'{label}: no stray null, undefined or NaN in the text', not stray, str(stray[:3]))
        check(f'{label}: no sideways scroll', pg.evaluate(OVER) <= 1, pg.evaluate(OVER))
        bad = pg.evaluate(CLIP); check(f'{label}: nothing clipped', not bad, str(bad[:3]))
        bad = pg.evaluate(JS['SMALL']); check(f'{label}: no text under 12 px', not bad, str(bad[:3]))
        bad = pg.evaluate(JS['CONTRAST']); check(f'{label}: text 4.5 to 1', not bad, str(bad[:3]))
        bad = pg.evaluate(TAPS); check(f'{label}: controls at least 44 px tall', not bad, str(bad[:3]))
        if w in (390, 1280): pg.screenshot(path=f'{OUT}/{name}-{w}.png', full_page=True)
    pg.set_viewport_size({'width': 390, 'height': 900})

EMAIL = 'hr@acme-test.example'
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 390, 'height': 900}, accept_downloads=True); pg = c.new_page()
    # ---- a new recruiter joins
    sign_in(pg, EMAIL)
    check('a recruiter lands on the home screen with two tabs', pg.url == BASE + '/hire' and pg.locator('#tabbar a').all_inner_texts() == ['Home', 'Check', 'Account'], pg.locator('#tabbar a').all_inner_texts())
    check('a new recruiter is asked who they hire for', h1(pg) == 'Tell us who you hire for', h1(pg))
    sheet(pg, 'join')
    fill(pg, site='http://acme-test.example'); pg.get_by_role('button', name='Send for checking').click()
    pg.wait_for_selector('.err:not(:empty)', timeout=6000)
    check('a website without https is refused in words, on the form', 'https://' in pg.locator('.err').inner_text() and h1(pg) == 'Tell us who you hire for', pg.locator('.err').inner_text())
    check('nothing was stored for a refused form', db('SELECT COUNT(*) FROM employers')[0][0] == 0)
    pg.get_by_label('Website').fill('https://acme-test.example'); pg.get_by_role('button', name='Send for checking').click()
    pg.wait_for_function('() => document.querySelector(".sheet h1") && document.querySelector(".sheet h1").innerText === "We are checking your details"', timeout=6000)
    row = db('SELECT state, name, website, hiring_for, role_title, cac_number FROM employers')[0]
    check('joining stores a pending employer with the typed details', row == ('pending', 'Acme Ltd', 'https://acme-test.example', 'data entry staff', 'HR manager', None), str(row))
    body = pg.locator('.sheet').inner_text()
    check('the pending screen shows the details and a way to change them', all(t in body for t in ('Acme Ltd', 'https://acme-test.example', 'data entry staff', 'HR manager')) and pg.get_by_role('button', name='Change my details').count() == 1, body[:200])
    sheet(pg, 'pending')
    # ---- pending: an edit is saved and it stays pending
    pg.get_by_role('button', name='Change my details').click()
    pg.get_by_role('button', name='Save changes').click(); pg.wait_for_selector('.err:not(:empty)')
    check('saving with nothing changed says so', 'Change something' in pg.locator('.err').inner_text(), pg.locator('.err').inner_text())
    pg.get_by_label('What you hire for').fill('accounts clerks'); pg.get_by_role('button', name='Save changes').click()
    pg.wait_for_function('() => /accounts clerks/.test(document.querySelector(".sheet").innerText) && !document.querySelector(".sheet form")', timeout=6000)
    check('an edit while pending is saved and it stays pending', db('SELECT state, hiring_for FROM employers')[0] == ('pending', 'accounts clerks') and h1(pg) == 'We are checking your details')
    # ---- needs info: the reason is shown, the form is open, a real change sends it back to pending (E108)
    set_state(EMAIL, 'needs_info', 'Please send your CAC number or a website that loads.'); open_home(pg, 'We need a little more from you')
    check('needs info shows our note and the form already open', 'Please send your CAC number' in pg.locator('.verdict').inner_text() and pg.get_by_role('button', name='Send again').count() == 1)
    sheet(pg, 'needs-info')
    pg.get_by_role('button', name='Send again').click(); pg.wait_for_selector('.err:not(:empty)')
    check('sending again with nothing changed is refused and stays on needs info', db('SELECT state FROM employers')[0][0] == 'needs_info')
    pg.get_by_label('Website').fill('https://www.acme-test.example'); pg.get_by_role('button', name='Send again').click()
    pg.wait_for_function('() => document.querySelector(".sheet h1") && document.querySelector(".sheet h1").innerText === "We are checking your details"', timeout=6000)
    check('E108: a real change moves needs info back to pending', db('SELECT state, website FROM employers')[0] == ('pending', 'https://www.acme-test.example'))
    # ---- approved: identity fixed, the rest editable
    set_state(EMAIL, 'approved', None); open_home(pg, 'Your employer is approved')
    pg.get_by_role('button', name='Change my details').click()
    check('approved: name and website cannot be typed over, hiring and title can', pg.get_by_label('Company or organisation name').count() == 0 and pg.get_by_label('Website').count() == 0 and 'fixed once approved' in pg.locator('.sheet').inner_text() and pg.get_by_label('Your job title').count() == 1)
    sheet(pg, 'approved')
    pg.get_by_label('Your job title').fill('Head of people'); pg.get_by_role('button', name='Save changes').click()
    pg.wait_for_function('() => /Head of people/.test(document.querySelector(".sheet").innerText)', timeout=6000)
    check('approved: an edit of the title is saved', db('SELECT state, role_title FROM employers')[0] == ('approved', 'Head of people'))
    # ---- not approved and suspended: the reason, no editing, a way to write to us
    for state, title, reason in (('not_approved', 'We could not approve this account', 'We could not find your company.'), ('suspended', 'This account is suspended', 'Reported twice by students.')):
        set_state(EMAIL, state, reason); open_home(pg, title)
        check(f'{state}: shows the reason and offers email, not editing', reason in pg.locator('.verdict').inner_text() and pg.get_by_role('button', name='Change my details').count() == 0 and pg.get_by_role('link', name='Email us').count() == 1)
        sheet(pg, state.replace('_', '-'))
    # ---- Download my data holds the employer record
    pg.goto(BASE + '/settings'); pg.wait_for_selector('h1')
    with pg.expect_download() as dl: pg.get_by_role('button', name='Download my data').click()
    data = json.load(open(dl.value.path()))
    check('a recruiter can download their data and it holds their employer record', data.get('employer', {}).get('name') == 'Acme Ltd' and data['employer'].get('state') == 'suspended', str(data.get('employer'))[:160])
    check('the download holds nothing of another employer', 'someone-else' not in json.dumps(data))
    # ---- Check a passport (works in any state: it needs no approval)
    pg.goto(BASE + '/hire/check'); pg.wait_for_selector('.sheet h1')
    field = lambda: pg.get_by_label('Passport link or badge code')
    check('Check is its own tab and Home is not lit on it', pg.locator('#tabbar a[aria-current=page]').all_inner_texts() == ['Check'], pg.locator('#tabbar a[aria-current=page]').all_inner_texts())
    check('Check a passport has one labelled field and no checks yet', h1(pg) == 'Check a passport' and field().count() == 1 and 'No checks yet.' in pg.locator('.recent').inner_text())
    sheet(pg, 'check-empty')
    field().fill(f"{BASE}/p/{'x' * 22}"); pg.get_by_role('button', name='Check').click(); pg.wait_for_selector('.err:not(:empty)')
    check('a dead link is one calm sentence and shows no result', 'could not find a passport' in pg.locator('.err').inner_text() and pg.locator('.result').count() == 0, pg.locator('.err').inner_text())
    field().fill(f"{BASE}/p/{SEED['shareId']}"); pg.get_by_role('button', name='Check').click(); pg.wait_for_selector('.result')
    body = pg.locator('.result').inner_text()
    check('a passport link shows the name, the verdict, the badge and where it stands', all(t in body for t in ('Ada Obi', '1 skill verified', 'Python basics', 'Verified', 'Valid until')), body[:240])
    check('the honest limit is passed on, with a link to read more', 'not supervised' in body and pg.locator('.result a', has_text='Honest limits').count() == 1, body[-160:])
    pg.wait_for_function('() => /1 current skill/.test(document.querySelector(".recent").innerText)', timeout=6000)
    check('the check appears under recent checks, and the error is gone', 'Ada Obi' in pg.locator('.recent').inner_text() and pg.locator('.err').inner_text() == '')
    sheet(pg, 'check-result')
    field().fill(SEED['code']); pg.get_by_role('button', name='Check').click(); pg.wait_for_function('() => /Python basics: Verified/.test(document.querySelector(".result")?.innerText || "")', timeout=6000)
    check('a signed badge code shows that one badge', 'Ada Obi' in pg.locator('.result').inner_text())
    check('two found checks are kept, a dead one is not, and the link was counted as opened', db('SELECT COUNT(*) FROM recruiter_checks')[0][0] == 2 and db('SELECT COUNT(*) FROM link_opens')[0][0] == 1)
    # ---- Help for a recruiter (T7)
    pg.goto(BASE + '/help'); pg.wait_for_selector('.sheet h1')
    body = pg.locator('.sheet').inner_text()
    check('a recruiter gets recruiter Help topics', all(t in body for t in ('After you join', 'Why we ask for a CAC number', 'Check a passport', 'What a badge proves', 'Your data', 'Still stuck?')), body[:240])
    check('the recruiter Help says nothing about practice or the career quiz', not re.search(r'practice|compass|career', body, re.I), re.findall(r'(?i).{25}(?:practice|compass|career).{25}', body)[:3])
    sheet(pg, 'help')
    c.close()
    # ---- a free-mail address is asked for a CAC number
    c = b.new_context(viewport={'width': 390, 'height': 900}); pg = c.new_page()
    sign_in(pg, 'boss@gmail.com'); fill(pg, name='Boss Stores', site='https://boss-stores.example')
    pg.get_by_role('button', name='Send for checking').click(); pg.wait_for_selector('.err:not(:empty)', timeout=6000)
    check('a free-mail address is asked for a CAC number', 'CAC' in pg.locator('.err').inner_text(), pg.locator('.err').inner_text())
    pg.get_by_label('CAC registration number').fill('rc 123456'); pg.get_by_role('button', name='Send for checking').click()
    pg.wait_for_function('() => document.querySelector(".sheet h1") && document.querySelector(".sheet h1").innerText === "We are checking your details"', timeout=6000)
    check('the CAC number is kept tidy and shown', db("SELECT cac_number FROM employers WHERE name = 'Boss Stores'")[0][0] == 'RC 123456' and 'RC 123456' in pg.locator('.sheet').inner_text())
    c.close(); b.close()
server.kill()
print('\nFAILURES: ' + (', '.join(failures) if failures else 'none'))
sys.exit(1 if failures else 0)
