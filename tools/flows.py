"""Browser flows for the two doors, run with a real Chromium against a local server.
Usage: python3 tools/flows.py   (needs: pip install playwright; playwright install chromium)
Screenshots go to /tmp/flows. Exits 1 if any flow fails."""
import json, os, re, shutil, subprocess, sys, time, urllib.request
import appserver
from playwright.sync_api import sync_playwright

PORT = 18123
BASE = f'http://127.0.0.1:{PORT}'
OUT = '/tmp/flows'
os.makedirs(OUT, exist_ok=True)
DATA = '/tmp/flows-data'
shutil.rmtree(DATA, ignore_errors=True)
env = {**os.environ, 'DATA_DIR': DATA, 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory', 'DEV_INBOX': '1'}
server = appserver.start(env, BASE)
failures = []

def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))
    if not ok: failures.append(name)
    if not ok and os.environ.get('GITHUB_ACTIONS'): print(('::error title=' + __file__.split('/')[-1] + ' check failed::' + name + ((' [' + str(detail)[:300] + ']') if detail else '')).replace('\n', ' ')[:900])

def last_code(email):
    with urllib.request.urlopen(BASE + '/api/dev/inbox') as r:
        emails = json.load(r)['emails']
    mine = [m for m in emails if m['to'] == email]
    return re.search(r'\d{6}', mine[-1]['subject']).group(0)

def sign_in(page, path, email):
    page.goto(BASE + path)
    page.get_by_role('button', name='Create an account').click()
    page.get_by_label('Email').fill(email)
    page.get_by_role('button', name='Send code').click()
    page.locator('input[autocomplete="one-time-code"]').wait_for()
    page.locator('input[autocomplete="one-time-code"]').fill(last_code(email))
    page.get_by_role('button', name='Skip for now').click(timeout=8000)
    page.wait_for_function('() => !location.pathname.startsWith("/signin") && !location.pathname.endsWith("/signin")', timeout=8000)
    page.wait_for_timeout(300)

def tabs(page):
    return page.locator('#tabbar a').all_inner_texts()

try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        def ctx(): return b.new_context(viewport={'width': 390, 'height': 800})

        # 1. a student signs in at the student door
        c = ctx(); pg = c.new_page()
        pg.goto(BASE + '/signin'); pg.wait_for_selector('h1'); pg.wait_for_timeout(300)
        stray = re.findall(r'\b(?:null|undefined|NaN)\b', pg.locator('body').inner_text()); check('the student sign-in screen shows no stray null, undefined or NaN', not stray, str(stray))
        sign_in(pg, '/signin', 'student@example.com')
        check('student lands on Home', pg.url == BASE + '/', pg.url)
        check('student has the study tabs', tabs(pg) == ['Home', 'Exams', 'Passport'], str(tabs(pg)))
        pg.screenshot(path=f'{OUT}/student-home.png')
        # a candidate visiting the recruiter workspace is sent home
        pg.goto(BASE + '/hire'); pg.wait_for_timeout(500)
        check('candidate cannot open /hire', pg.url == BASE + '/', pg.url)
        c.close()

        # 1b. the student verifies a school address on the account screen (E140)
        c = ctx(); pg = c.new_page()
        sign_in(pg, '/signin', 'pupil@example.com')
        pg.goto(BASE + '/settings'); pg.get_by_label('School email').fill('pupil@gmail.com'); pg.get_by_role('button', name='Send code').click()
        pg.wait_for_function("() => [...document.querySelectorAll('.err')].some((e) => e.textContent.includes('.edu.ng'))")
        check('a personal address is refused with a reason', True)
        pg.get_by_label('School email').fill('pupil@futa.edu.ng'); pg.get_by_role('button', name='Send code').click()
        pg.locator('#school-code').wait_for(); pg.locator('#school-code').fill(last_code('pupil@futa.edu.ng')); pg.get_by_role('button', name='Confirm').click()
        pg.get_by_role('button', name='Remove school address').wait_for()
        check('the verified address and what it gives are shown', 'pupil@futa.edu.ng' in pg.locator('.account').inner_text() and 'School email verified' in pg.locator('.account').inner_text())
        pg.screenshot(path=f'{OUT}/school-email.png', full_page=True)
        pg.get_by_role('button', name='Remove school address').click(); pg.get_by_label('School email').wait_for()
        check('removing it brings the form back', 'pupil@futa.edu.ng' not in pg.locator('.account').inner_text())
        c.close()

        # 2. a recruiter signs in at the recruiter door
        c = ctx(); pg = c.new_page()
        pg.goto(BASE + '/hire/signin'); pg.wait_for_selector('h1')
        check('recruiter door says so', pg.locator('h1').inner_text() == 'Recruiter sign in', pg.locator('h1').inner_text())
        pg.screenshot(path=f'{OUT}/hire-signin.png')
        sign_in(pg, '/hire/signin', 'recruiter@example.com')
        check('recruiter lands in /hire', pg.url == BASE + '/hire', pg.url)
        check('recruiter has two tabs', tabs(pg) == ['Home', 'Check', 'Account'], str(tabs(pg)))
        pg.wait_for_selector('.sheet h1'); check('a new recruiter is asked who they hire for', pg.locator('.sheet h1').inner_text() == 'Tell us who you hire for', pg.locator('.sheet h1').inner_text())
        pg.screenshot(path=f'{OUT}/hire-home.png')
        pg.goto(BASE + '/careers'); pg.wait_for_timeout(500)
        check('recruiter is sent back to /hire from a study screen', pg.url == BASE + '/hire', pg.url)
        # 3. signing out on the recruiter side, even offline, makes the device forget the account
        pg.goto(BASE + '/settings'); pg.wait_for_selector('h1')
        c.set_offline(True)
        pg.get_by_role('button', name='Sign out').first.click(); pg.wait_for_timeout(600)
        c.set_offline(False)
        stored = pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('skillink'); r.onerror = () => res('nodb');
          r.onsuccess = () => { const db = r.result; const names = [...db.objectStoreNames]; if (!names.includes('kv')) return res('nostore');
            const g = db.transaction('kv').objectStore('kv').get('user'); g.onsuccess = () => res(g.result === undefined ? 'forgotten' : 'still there'); g.onerror = () => res('error'); }; })""")
        check('offline sign-out clears the remembered account', stored == 'forgotten', stored)
        # The session itself ends as soon as the server can be reached: the next person is never signed in as the last.
        pg.goto(BASE + '/'); pg.wait_for_selector('h1'); pg.wait_for_timeout(800)
        who = pg.evaluate("() => fetch('/api/v1/me').then((r) => r.json())")
        check('an offline sign-out is finished online: no session is left', who.get('user') is None, str(who)[:120])
        c.close()

        # A recruiter whose device remembers nothing (storage cleared) but still has the cookie is not turned away.
        c = ctx(); pg = c.new_page(); sign_in(pg, '/hire/signin', 'kept@example.com')
        cookies = c.cookies(); c.close()
        c = ctx(); c.add_cookies(cookies); pg = c.new_page()
        pg.goto(BASE + '/hire/check'); pg.wait_for_selector('h1'); pg.wait_for_timeout(800)
        check('a cookie without remembered storage still opens the recruiter screen', pg.url == BASE + '/hire/check', pg.url)
        c.close()

        # A guest at the exam gate is asked to sign in, and comes back to the same exam.
        c = ctx(); pg = c.new_page()
        pg.goto(BASE + '/exam/python-basics'); pg.wait_for_selector('.sheet h2, .sheet p'); pg.wait_for_timeout(800)
        link = pg.get_by_role('link', name='Sign in').last
        check('a guest at the exam gate is asked to sign in', 'Sign in to take this exam' in pg.inner_text('.sheet') and link.get_attribute('href') == '/signin?next=/exam/python-basics', pg.inner_text('.sheet')[:160])
        c.close()

        # A "next" address from a link never leaves this site, however it is spelled.
        for n, spelled in enumerate(('/%5Cevil.example', '/%09/evil.example', '/.//evil.example')):
            c = ctx(); pg = c.new_page()
            c.route('**/evil.example/**', lambda route: route.abort())
            sign_in(pg, f'/signin?next={spelled}', f'next{n}@example.com')
            check(f'next={spelled} stays on this site', pg.url.startswith(BASE + '/') and 'evil' not in pg.url, pg.url)
            c.close()

        # 4. the wrong door still works, and the role decides where you land
        c = ctx(); pg = c.new_page()
        sign_in(pg, '/hire/signin', 'student@example.com')
        check('a candidate at the recruiter door lands on Home', pg.url == BASE + '/', pg.url)
        c.close()
        c = ctx(); pg = c.new_page()
        sign_in(pg, '/signin', 'recruiter@example.com')
        check('a recruiter at the student door lands in /hire', pg.url == BASE + '/hire', pg.url)
        c.close()

        # 5. a guest is sent to the right sign-in, with a way back
        c = ctx(); pg = c.new_page()
        pg.goto(BASE + '/hire'); pg.wait_for_selector('h1')
        check('guest at /hire goes to the recruiter sign-in', pg.url == BASE + '/hire/signin?next=%2Fhire', pg.url)
        c.close()

        # 6. JavaScript off shows a plain notice, and the empty tab bar stays hidden
        c = b.new_context(viewport={'width': 390, 'height': 800}, java_script_enabled=False); pg = c.new_page()
        pg.goto(BASE + '/')
        check('JavaScript off shows the notice', 'needs JavaScript' in pg.locator('h1').inner_text())
        check('and no empty tab bar', not pg.locator('#tabbar').is_visible())
        pg.screenshot(path=f'{OUT}/no-js.png')
        c.close()

        # Help gives a way to reach a person
        c = ctx(); pg = c.new_page(); pg.goto(BASE + '/help'); pg.wait_for_selector('h1')
        check('Help shows the support email', pg.locator('a[href="mailto:skillink01@gmail.com"]').count() == 1)
        pg.screenshot(path=f'{OUT}/help.png'); c.close()

        # 7. no sideways scroll on the new screens at two widths
        for w in (360, 1280):
            c = b.new_context(viewport={'width': w, 'height': 800}); pg = c.new_page()
            for path in ('/hire/signin', '/help'):
                pg.goto(BASE + path); pg.wait_for_selector('h1')
                check(f'{path} fits at {w}px', pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
            c.close()

        # 8. the hidden staff door
        made = subprocess.run(['node', 'scripts/make-staff.js', 'desk@example.com', 'admin'], env=env, capture_output=True, text=True)
        staff_pw = re.search(r'^Password: (\S+)$', made.stdout, re.M).group(1)
        def idb_user(pg):
            return pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('skillink'); r.onerror = () => res('nodb');
              r.onsuccess = () => { const db = r.result; if (![...db.objectStoreNames].includes('kv')) return res('nostore');
                const g = db.transaction('kv').objectStore('kv').get('user'); g.onsuccess = () => res(g.result === undefined ? 'none' : 'stored'); }; })""")
        c = ctx(); pg = c.new_page()
        pg.goto(BASE + '/staff/home'); pg.wait_for_selector('h1')
        check('guest at a staff screen goes to the staff door, with a way back', pg.url == BASE + '/staff?next=%2Fstaff%2Fhome', pg.url)
        check('the staff door has no tab bar', not pg.locator('#tabbar').is_visible())
        check('the staff door asks not to be indexed', pg.locator('meta[name=robots]').get_attribute('content').startswith('noindex'))
        pg.screenshot(path=f'{OUT}/staff-door.png')
        # a staff password at a public door is just a wrong password
        pg.goto(BASE + '/signin'); pg.wait_for_selector('h1')
        pg.get_by_label('Email').fill('desk@example.com'); pg.locator('#password').fill(staff_pw)
        pg.get_by_role('button', name='Sign in').click(); pg.wait_for_timeout(800)
        check('a staff password at the public door is refused like any wrong one', 'Email or password is not right' in pg.locator('.err').inner_text())
        # wrong password at the staff door
        pg.goto(BASE + '/staff'); pg.wait_for_selector('h1')
        pg.get_by_label('Email').fill('desk@example.com'); pg.locator('#password').fill('not the right one at all')
        pg.get_by_role('button', name='Continue').click(); pg.wait_for_timeout(800)
        check('wrong staff password says so and stays on the door', 'Email or password is not right' in pg.locator('.err').inner_text() and pg.url.endswith('/staff'))
        # the real thing: password, then code
        pg.locator('#password').fill(staff_pw)
        pg.get_by_role('button', name='Continue').click()
        pg.locator('input[autocomplete="one-time-code"]').wait_for()
        pg.screenshot(path=f'{OUT}/staff-code.png')
        pg.locator('input[autocomplete="one-time-code"]').fill('000000'); pg.wait_for_timeout(800)
        check('a wrong staff code is refused', 'not right' in pg.locator('.err').inner_text())
        pg.locator('input[autocomplete="one-time-code"]').fill(last_code('desk@example.com'))
        pg.wait_for_function('() => location.pathname === "/staff/home"', timeout=8000)
        pg.wait_for_selector('h1')
        pg.wait_for_function('() => document.querySelector("h1") && document.querySelector("h1").textContent === "Staff desk"', timeout=8000)  # the door's own heading is still on screen for a moment after the address changes
        check('staff land on the staff desk', pg.locator('h1').inner_text() == 'Staff desk', pg.locator('h1').inner_text())
        check('the staff desk has no tab bar', not pg.locator('#tabbar').is_visible())
        check('staff identity is not written to the device', idb_user(pg) in ('none', 'nostore', 'nodb'), idb_user(pg))
        pg.screenshot(path=f'{OUT}/staff-home.png')
        # a reload keeps the session, and student screens send staff back to their desk instead of looping
        pg.reload(); pg.wait_for_selector('h1')
        check('a reload stays signed in at the staff desk', pg.url == BASE + '/staff/home' and pg.locator('h1').inner_text() == 'Staff desk', pg.url)
        for path in ('/', '/careers', '/hire', '/passport'):
            pg.goto(BASE + path); pg.wait_for_selector('h1'); pg.wait_for_timeout(300)
            check(f'staff at {path} are sent to the staff desk', pg.url == BASE + '/staff/home', pg.url)
        pg.goto(BASE + '/staff'); pg.wait_for_selector('h1'); pg.wait_for_timeout(300)
        check('staff at the door are taken to the desk', pg.url == BASE + '/staff/home', pg.url)
        pg.get_by_role('button', name='Sign out').click(); pg.wait_for_function('() => location.pathname === "/staff"', timeout=8000)
        pg.goto(BASE + '/staff/home'); pg.wait_for_selector('h1'); pg.wait_for_timeout(300)
        check('after sign-out the staff desk is closed again', pg.url.startswith(BASE + '/staff?next='), pg.url)
        c.close()
        # a candidate cannot open the staff desk
        c = ctx(); pg = c.new_page()
        sign_in(pg, '/signin', 'student2@example.com')
        pg.goto(BASE + '/staff/home'); pg.wait_for_selector('h1'); pg.wait_for_timeout(300)
        check('a candidate at the staff desk is sent home', pg.url == BASE + '/', pg.url)
        c.close()
        # eight widths, no sideways scroll, for the three staff screens (signed out, code step, desk)
        for w in (320, 390, 768, 1024, 1280, 1440, 1920, 2560):
            c = b.new_context(viewport={'width': w, 'height': 900}); pg = c.new_page()
            pg.goto(BASE + '/staff'); pg.wait_for_selector('h1')
            check(f'/staff fits at {w}px', pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
            pg.screenshot(path=f'{OUT}/w{w}-door.png')
            pg.get_by_label('Email').fill('desk@example.com'); pg.locator('#password').fill(staff_pw)
            pg.get_by_role('button', name='Continue').click(); pg.locator('input[autocomplete="one-time-code"]').wait_for()
            check(f'staff code step fits at {w}px', pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
            pg.screenshot(path=f'{OUT}/w{w}-code.png')
            pg.locator('input[autocomplete="one-time-code"]').fill(last_code('desk@example.com'))
            pg.wait_for_function('() => location.pathname === "/staff/home"', timeout=8000); pg.wait_for_selector('h1')
            check(f'staff desk fits at {w}px', pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
            pg.screenshot(path=f'{OUT}/w{w}-desk.png')
            c.close()
        b.close()
except Exception as _e:
    if os.environ.get('GITHUB_ACTIONS'): print('::error title=' + __file__.split('/')[-1] + ' stopped::' + repr(_e).replace('\n', ' ')[:800])
    raise
finally:
    server.terminate()
sys.exit(1 if failures else 0)
