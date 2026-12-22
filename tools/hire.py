"""The recruiter's home (chat 11) in a real Chromium: sign in at the recruiter door, join, and every state the employer can be in
(pending, needs info, approved, not approved, suspended), each at the eight widths of section 11 with the four checks, no text under
12 px, taps at least 44 px, and no stray words like "null". Also: a free-mail address is asked for a CAC number, an edit that changes
something sends needs_info back to pending (E108), an approved employer's identity is fixed on screen, and Download my data holds the
employer record. An approved employer's Find people screen: tabs, the first page, Show more, every filter, the empty, capped, limit,
offline and not-approved states. Usage: python3 tools/hire.py   Writes screenshots to /tmp/hire. Exits 1 if any check fails."""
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
TAPS = """() => [...document.querySelectorAll('.sheet .btn, .sheet input, .sheet button')].map((e) => (e.type === 'checkbox' || e.type === 'radio') && e.checkVisibility() ? e.closest('label') || e : e).filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 44).map((e) => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().height))"""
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
    c.close()
    # ---- Find people (T8): an approved employer's search. Service workers are blocked here so that answers can be faked below.
    c = b.new_context(viewport={'width': 390, 'height': 900}, service_workers='block'); pg = c.new_page()
    REC = 'rec@findco.example'; sign_in(pg, REC); fill(pg, name='Find Co', site='https://findco.example')
    pg.get_by_role('button', name='Send for checking').click()
    pg.wait_for_function('() => document.querySelector(".sheet h1") && document.querySelector(".sheet h1").innerText === "We are checking your details"', timeout=6000)
    tabs = lambda: [t.strip() for t in pg.locator('#tabbar a').all_inner_texts()]
    check('an employer still waiting has three tabs', tabs() == ['Home', 'Check', 'Account'], tabs())
    set_state(REC, 'approved'); open_home(pg, 'Your employer is approved')
    pg.wait_for_function('() => document.querySelectorAll("#tabbar a").length === 5', timeout=6000)
    check('an approved employer also gets People and Shortlist', tabs() == ['Home', 'People', 'Shortlist', 'Check', 'Account'], tabs())
    for w in WIDTHS:
        pg.set_viewport_size({'width': w, 'height': 900}); pg.wait_for_timeout(80)
        bad = pg.evaluate("""() => { const n = document.querySelector('#tabbar').getBoundingClientRect(); return [...document.querySelectorAll('#tabbar a')].filter((a) => { const r = a.getBoundingClientRect(); return r.left < n.left - 1 || r.right > n.right + 1 || a.scrollWidth > a.clientWidth + 1 || r.height < 44; }).map((a) => a.innerText); }""")
        check(f'five tabs fit the bar @{w}', not bad, str(bad))
    pg.set_viewport_size({'width': 390, 'height': 900})
    rows = pg.locator('.sheet .rows a.row'); note = pg.locator('.sheet [role=status]'); alert = pg.locator('.sheet > p.err'); more = pg.get_by_role('button', name='Show more people')
    wait_rows = lambda n: pg.wait_for_function('(n) => document.querySelectorAll(".sheet .rows a.row").length === n', arg=n, timeout=8000)
    search = lambda: pg.get_by_role('button', name='Search').click()
    pg.locator('#tabbar a', has_text='People').click(); wait_rows(20)
    check('opening Find people shows the first 20 at once', note.inner_text() == '20 people shown' and more.count() == 1, note.inner_text())
    check('the People tab is lit', pg.locator('#tabbar a[aria-current=page]').inner_text().strip() == 'People')
    check('the person with the most badges comes first', rows.first.inner_text().startswith('Chi Nwosu'), rows.first.inner_text()[:80])
    more.click(); wait_rows(28)
    names = [t.split('\n')[0] for t in rows.all_inner_texts()]
    check('Show more adds the rest once each, and then goes away', len(set(rows.evaluate_all('(a) => a.map((e) => e.getAttribute("href"))'))) == 28 and more.count() == 0, f'{len(names)} rows, {more.count()} buttons')
    check('focus moves to the first new person', pg.evaluate('() => [...document.querySelectorAll(".sheet .rows a.row")].indexOf(document.activeElement)') == 20)
    check('hidden, private and ended-only people are never listed', not {'Hidden Hana', 'Private Pat', 'Gus Okon'} & set(names), str(names))
    check('a person with no name is said so', 'Name not given' in names)
    check('typed markup is shown as text', any('<img' in n for n in names) and pg.locator('.sheet .rows img, .sheet .rows b').count() == 0)
    check('an ending badge says so', 'Expiring soon' in rows.filter(has_text='Ife Adeyemi').inner_text())
    sheet(pg, 'people-results')
    pg.get_by_label('Career').select_option('data-analyst'); search(); wait_rows(20)
    check('a career says how many of its skills each person has', 'Has 3 of the 4 skills this career needs' in rows.first.inner_text(), rows.first.inner_text())
    pg.get_by_label('Career').select_option('')
    summary = pg.locator('.sheet details summary')
    check('the skills control shows that it opens', summary.evaluate('(e) => getComputedStyle(e, "::after").borderBottomWidth') == '2px')
    summary.click(); sheet(pg, 'people-skills')
    pg.get_by_label('Python basics').check(); pg.get_by_label('SQL basics').check()
    check('the closed control says how many skills are chosen', summary.inner_text().strip() == 'Skills chosen: 2', summary.inner_text())
    search(); wait_rows(6)
    check('skills mean all of them', all('Python basics' in t and 'SQL basics' in t for t in rows.all_inner_texts()))
    boxes = pg.locator('.sheet .picks input')
    for i in range(boxes.count()):
        if not boxes.nth(i).is_checked(): boxes.nth(i).click()
    check('an eleventh skill is refused', pg.locator('.sheet .picks input:checked').count() == 10 and 'up to 10' in pg.locator('.sheet form .err').inner_text())
    for i in range(boxes.count()): boxes.nth(i).uncheck()
    pg.get_by_label('Email').select_option('school_email'); search(); wait_rows(5)
    check('school email only narrows to those badges', note.inner_text() == '5 people shown', note.inner_text())
    pg.get_by_label('Email').select_option(''); pg.get_by_label('HTML and CSS').check(); pg.get_by_label('Statistics for analysis').check(); search()
    pg.wait_for_function('() => /Nobody matches/.test(document.querySelector(".sheet [role=status]").innerText)', timeout=8000)
    check('nobody matching is said plainly', rows.count() == 0 and more.count() == 0)
    sheet(pg, 'people-none')
    pg.get_by_label('HTML and CSS').uncheck(); pg.get_by_label('Statistics for analysis').uncheck(); summary.click()
    API = '**/api/v1/candidates?**'
    person = {'handle': 'sk-aaaaaaaa', 'name': 'Onepersonwithanamethathasnospacesatall' * 3, 'matched': 1, 'shownBadges': [{'skillId': 'python-basics', 'status': 'valid'}]}
    pg.route(API, lambda r: r.fulfill(json={'items': [person], 'next': None, 'capped': True})); search(); wait_rows(1)
    check('a capped list says it is the first 100', 'first 100 people' in note.inner_text(), note.inner_text())
    sheet(pg, 'people-capped'); pg.unroute(API)
    pg.route(API, lambda r: r.fulfill(status=429, json={'error': {'code': 'search_limit', 'message': 'You have searched a lot today. Try again tomorrow.'}})); search()
    pg.wait_for_selector('.sheet > p.err:not(:empty)', timeout=8000)
    check('the daily limit is shown in the server’s words', 'searched a lot today' in alert.inner_text() and rows.count() == 0)
    sheet(pg, 'people-limit'); pg.unroute(API)
    search(); wait_rows(20); check('the error goes when the next search works', alert.inner_text() == '')
    pg.route(API, lambda r: r.abort()); more.click(); pg.wait_for_selector('.sheet > p.err:not(:empty)', timeout=8000)
    box = alert.bounding_box(); btn = more.bounding_box()
    check('a failed Show more keeps the list and says why next to the button', rows.count() == 20 and 'offline' in alert.inner_text() and more.is_enabled() and 0 <= btn['y'] - box['y'] < 120, f'{box} {btn}')
    sheet(pg, 'people-offline'); pg.unroute(API)
    more.click(); wait_rows(28); check('and Show more works again', alert.inner_text() == '')
    # ---- One person's profile (T9)
    pid = lambda n: db('SELECT handle FROM candidate_visibility WHERE user_id = ?', SEED['people'][n])[0][0]
    pg.get_by_label('Career').select_option('data-analyst'); search(); wait_rows(20)
    rows.first.click(); h1 = pg.locator('.sheet h1'); pg.wait_for_function('() => document.querySelector(".sheet h1")?.innerText === "Chi Nwosu"', timeout=8000)
    text = pg.locator('.sheet').inner_text()
    check('a profile shows each badge, how it was earned and until when', all(k in text for k in ('Statistics for analysis', 'SQL basics', 'Python basics', 'Valid until', 'Verified')), text)
    check('it says what the person can see of the visit', 'never see your name or email' in text)
    check('the People tab stays lit on a profile', pg.locator('#tabbar a[aria-current=page]').inner_text().strip() == 'People')
    on_list = lambda: db('SELECT COUNT(*) FROM shortlist_entries WHERE candidate_id = ?', SEED['people']['Chi Nwosu'])[0][0]
    add = pg.get_by_role('button', name='Add to shortlist'); remove = pg.get_by_role('button', name='Remove from shortlist')
    SL = '**/api/v1/shortlist/*'
    pg.route(SL, lambda r: r.abort()); add.click(); pg.wait_for_selector('.sheet p.err:not(:empty)')
    check('offline, Add says why and stays', add.count() == 1 and 'offline' in pg.locator('.sheet p.err').inner_text() and on_list() == 0)
    pg.unroute(SL); add.click(); remove.wait_for()
    check('Add to shortlist is recorded and the button turns to Remove', on_list() == 1 and pg.locator('.sheet p.err').inner_text() == '')
    sheet(pg, 'profile')
    remove.click(); add.wait_for(); check('Remove is recorded too', on_list() == 0)
    pg.get_by_role('link', name='Back to search').click(); wait_rows(20)
    check('going back keeps the search', pg.get_by_label('Career').input_value() == 'data-analyst' and 'skills this career needs' in rows.first.inner_text())
    pg.get_by_label('Career').select_option(''); search(); wait_rows(20)
    for who, want, name in (('Ife Adeyemi', 'Expiring soon', 'profile-expiring'), ('Oluwafunmilayo Chukwuemeka Abdulrahman-Okonkwo', 'HTML and CSS', 'profile-long')):
        pg.goto(BASE + '/hire/people/' + pid(who)); pg.wait_for_selector('.sheet .rows .row')
        check(f'{who.split()[0]}: {want}', want in pg.locator('.sheet').inner_text())
        sheet(pg, name)
    pg.goto(BASE + '/hire/people/' + pid('Private Pat')); pg.wait_for_selector('text=Person not found')
    check('someone who is not findable reads as not found, without their name', 'Private Pat' not in pg.locator('.sheet').inner_text() and pg.get_by_role('link', name='Back to search').count() == 1)
    sheet(pg, 'profile-missing')
    ONE = '**/api/v1/candidates/*'
    pg.route(ONE, lambda r: r.fulfill(status=429, json={'error': {'code': 'view_limit', 'message': 'You have opened as many profiles as one day allows. Try again tomorrow.'}})); pg.reload(); pg.wait_for_selector('.sheet p.err')
    check('the daily view limit is said in the server’s words, with ways out', 'one day allows' in pg.locator('.sheet').inner_text() and pg.get_by_role('link', name='Recruiter workspace').count() == 1)
    sheet(pg, 'profile-limit')
    pg.unroute(ONE); pg.route(ONE, lambda r: r.abort()); pg.reload(); pg.wait_for_selector('text=You are offline')
    check('offline, a profile does not claim to be kept', 'will be kept' not in pg.locator('.sheet').inner_text() and 'not kept on this phone' in pg.locator('.sheet').inner_text())
    pg.unroute(ONE)
    # a withdrawn badge reads once, in the server's word
    db('UPDATE badges SET revoked_at = ?, revoke_reason = ? WHERE user_id = ?', int(time.time() * 1000), 'test', SEED['people']['Dayo Ali'])
    pg.goto(BASE + '/hire/people/' + pid('Dayo Ali')); pg.wait_for_selector('.sheet .rows .row, .sheet h1')
    pg.wait_for_timeout(500); t = pg.locator('.sheet').inner_text()
    check('a revoked badge is named once, in the app’s word', t.count('Revoked') == 1, t)
    pg.goto(BASE + '/hire/people'); wait_rows(20)
    # ---- The shortlist (T10)
    pg.locator('#tabbar a', has_text='Shortlist').click(); pg.wait_for_selector('text=Nobody is on your shortlist yet')
    check('an empty shortlist points to Find people, and its tab is lit', pg.locator('.sheet a', has_text='Find people').get_attribute('href') == '/hire/people' and pg.locator('#tabbar a[aria-current=page]').inner_text().strip() == 'Shortlist')
    sheet(pg, 'shortlist-none')
    emp = db("SELECT id FROM employers WHERE name = 'Find Co'")[0][0]; ids = SEED['people']
    for i, n in enumerate(['Chi Nwosu', 'Ife Adeyemi', 'Oluwafunmilayo Chukwuemeka Abdulrahman-Okonkwo', 'Bola Eze', 'Private Pat']):
        db('INSERT INTO shortlist_entries (employer_id, candidate_id, added_at) VALUES (?, ?, ?)', emp, ids[n], int(time.time() * 1000) - i * 1000)
    db('UPDATE badges SET revoked_at = ?, revoke_reason = ? WHERE user_id = ?', int(time.time() * 1000), 'test', ids['Bola Eze'])
    pg.reload(); people = pg.locator('.sheet .link-row'); wait_people = lambda n: pg.wait_for_function('(n) => document.querySelectorAll(".sheet .link-row").length === n', arg=n, timeout=8000)
    wait_people(4)
    check('the shortlist is newest first and leaves out someone who is not findable', people.first.inner_text().startswith('Chi Nwosu') and 'Private Pat' not in pg.locator('.sheet').inner_text())
    check('each name opens that profile', re.fullmatch(r'/hire/people/sk-[a-z2-9]{8}', people.first.locator('b a').get_attribute('href') or '') is not None)
    check('an ending badge is not called invalid', 'Expiring soon' in people.nth(1).inner_text() and 'not valid any more' not in people.nth(1).inner_text(), people.nth(1).inner_text())
    check('a revoked badge is warned about, in the app’s word', 'Revoked' in people.nth(3).inner_text() and 'not valid any more' in people.nth(3).inner_text(), people.nth(3).inner_text())
    sheet(pg, 'shortlist')
    DEL = '**/api/v1/shortlist/*'
    pg.route(DEL, lambda r: r.abort()); people.first.get_by_role('button', name='Remove').click(); people.first.locator('.err:not(:empty)').wait_for()
    check('offline, Remove keeps the row and says why', people.count() == 4 and 'offline' in people.first.locator('.err').inner_text())
    pg.unroute(DEL); people.first.get_by_role('button', name='Remove').click(); wait_people(3)
    check('Remove takes the person off, on screen and on record', db('SELECT COUNT(*) FROM shortlist_entries WHERE candidate_id = ?', ids['Chi Nwosu'])[0][0] == 0)
    check('the keyboard moves to the next person', pg.evaluate('() => document.activeElement?.textContent') == 'Ife Adeyemi')
    for n in (2, 1): people.first.get_by_role('button', name='Remove').click(); wait_people(n)
    people.first.get_by_role('button', name='Remove').click(); pg.wait_for_selector('text=Nobody is on your shortlist yet')
    pg.route('**/api/v1/shortlist', lambda r: r.abort()); pg.reload(); pg.wait_for_selector('text=You are offline')
    check('offline, the shortlist does not claim to be kept on the phone', 'not kept on this phone' in pg.locator('.sheet').inner_text() and 'will be kept' not in pg.locator('.sheet').inner_text())
    sheet(pg, 'shortlist-offline'); pg.unroute('**/api/v1/shortlist')
    set_state(REC, 'suspended', 'Test'); pg.reload(); pg.wait_for_selector('.sheet p.err')
    check('a suspended employer’s shortlist says so, with the way back', pg.locator('.sheet a', has_text='See where your approval stands').count() == 1)
    set_state(REC, 'approved'); pg.goto(BASE + '/hire/people'); wait_rows(20)
    set_state(REC, 'suspended', 'Test'); search(); pg.wait_for_selector('.sheet > p.err a', timeout=8000)
    check('a suspended employer is told, with the way back', pg.locator('.sheet > p.err a').get_attribute('href') == '/hire' and rows.count() == 0, alert.inner_text())
    sheet(pg, 'people-not-approved')
    open_home(pg, 'This account is suspended'); pg.wait_for_function('() => document.querySelectorAll("#tabbar a").length === 3', timeout=6000)
    check('the extra tabs go when approval does', tabs() == ['Home', 'Check', 'Account'], tabs())
    c.close(); b.close()
server.kill()
print('\nFAILURES: ' + (', '.join(failures) if failures else 'none'))
sys.exit(1 if failures else 0)
