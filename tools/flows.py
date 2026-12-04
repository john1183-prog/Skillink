"""Browser flows for the two doors, run with a real Chromium against a local server.
Usage: python3 tools/flows.py   (needs: pip install playwright; playwright install chromium)
Screenshots go to /tmp/flows. Exits 1 if any flow fails."""
import json, os, re, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

PORT = 18123
BASE = f'http://127.0.0.1:{PORT}'
OUT = '/tmp/flows'
os.makedirs(OUT, exist_ok=True)
env = {**os.environ, 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory', 'DEV_INBOX': '1'}
server = subprocess.Popen(['node', 'server/main.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.5)
failures = []

def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))
    if not ok: failures.append(name)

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
        sign_in(pg, '/signin', 'student@example.com')
        check('student lands on Home', pg.url == BASE + '/', pg.url)
        check('student has the four study tabs', tabs(pg) == ['Home', 'Learn', 'Exams', 'Passport'], str(tabs(pg)))
        pg.screenshot(path=f'{OUT}/student-home.png')
        # a candidate visiting the recruiter workspace is sent home
        pg.goto(BASE + '/hire'); pg.wait_for_timeout(500)
        check('candidate cannot open /hire', pg.url == BASE + '/', pg.url)
        c.close()

        # 2. a recruiter signs in at the recruiter door
        c = ctx(); pg = c.new_page()
        pg.goto(BASE + '/hire/signin'); pg.wait_for_selector('h1')
        check('recruiter door says so', pg.locator('h1').inner_text() == 'Recruiter sign in', pg.locator('h1').inner_text())
        pg.screenshot(path=f'{OUT}/hire-signin.png')
        sign_in(pg, '/hire/signin', 'recruiter@example.com')
        check('recruiter lands in /hire', pg.url == BASE + '/hire', pg.url)
        check('recruiter has two tabs', tabs(pg) == ['Check', 'Account'], str(tabs(pg)))
        pg.screenshot(path=f'{OUT}/hire-home.png')
        pg.goto(BASE + '/learn'); pg.wait_for_timeout(500)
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
        b.close()
finally:
    server.terminate()
sys.exit(1 if failures else 0)
