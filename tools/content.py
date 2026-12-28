"""Reviewer screens in a real Chromium: the 3-click bar, the 100-row import with row errors, and the four checks
(no sideways scroll, nothing clipped, text contrast 4.5 to 1, no motion) at the eight widths, with one contact sheet
per screen in /tmp/content. Usage: python3 tools/content.py   Exits 1 if any check fails."""
import json, os, re, shutil, subprocess, sys, time, urllib.request
import a11y, appserver
from playwright.sync_api import sync_playwright
from PIL import Image

PORT = 18124; BASE = f'http://127.0.0.1:{PORT}'; OUT = '/tmp/content'; DATA = '/tmp/content-data'
WIDTHS = (320, 390, 768, 1024, 1280, 1440, 1920, 2560)
shutil.rmtree(DATA, ignore_errors=True); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
env = {**os.environ, 'DATA_DIR': DATA, 'PORT': str(PORT), 'NODE_ENV': 'development', 'MAIL_DRIVER': 'memory', 'DEV_INBOX': '1'}
server = appserver.start(env, BASE)
failures = []
def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))
    if not ok: failures.append(name)
    if not ok and os.environ.get('GITHUB_ACTIONS'): print(('::error title=content.py check failed::' + name + (f' [{str(detail)[:300]}]' if detail else '')).replace('\n', ' ')[:900])
def last_code(email):
    with urllib.request.urlopen(BASE + '/api/dev/inbox') as r: emails = json.load(r)['emails']
    return re.search(r'\d{6}', [m for m in emails if m['to'] == email][-1]['subject']).group(0)
def staff(email, role):
    out = subprocess.run(['node', 'scripts/make-staff.js', email, role], env=env, capture_output=True, text=True).stdout
    return re.search(r'^Password: (\S+)$', out, re.M).group(1)

CONTRAST = """() => {
  const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const parse = (s) => { const m = s.match(/[\\d.]+/g).map(Number); return { c: m.slice(0, 3), a: m.length > 3 ? m[3] : 1 }; };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const p = parse(getComputedStyle(e).backgroundColor); if (p.a > 0.9) return p.c; } return [246, 241, 228]; };
  const bad = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!el.checkVisibility || !el.checkVisibility()) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (el.closest('[disabled]') || el.closest('.toasts')) continue;
    const fg = parse(getComputedStyle(el).color).c, bg = bgOf(el);
    const a = lum(fg), b = lum(bg), r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (r < 4.5) bad.push(el.tagName + '.' + el.className + ' ' + r.toFixed(2) + ' ' + el.textContent.trim().slice(0, 30));
  }
  return bad;
}"""
CLIP = """() => { const w = window.innerWidth, bad = [];
  for (const el of document.querySelectorAll('.sheet, .qcard, .btn, h1, .staff-nav a, .field, textarea, .opt-row, .table-wrap')) {
    const r = el.getBoundingClientRect(); if (r.width && (r.left < -1 || r.right > w + 1)) bad.push(el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '..' + Math.round(r.right)); }
  return bad; }"""
def four(pg, label):
    check(f'{label}: no sideways scroll', pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    bad = pg.evaluate(CLIP); check(f'{label}: nothing clipped', not bad, str(bad[:3]))
    bad = pg.evaluate(CONTRAST); check(f'{label}: text 4.5 to 1', not bad, str(bad[:3]))
    x = a11y.problems(pg); check(f'{label}: controls named, one main heading', not x, str(x[:4]))
    y = a11y.large_text(pg); check(f'{label}: readable at twice the text size', not y, str(y[:4]))
    # A slow runner may still be finishing an entrance animation: give it two seconds, then nothing may move.
    try: pg.wait_for_function('!document.getAnimations().some((a) => a.playState === "running")', timeout=2000)
    except Exception: pass
    check(f'{label}: no motion', pg.evaluate('document.getAnimations().filter((a) => a.playState === "running").length === 0'))

def row(stem, **o):
    d = dict(skill='sql-basics', kind='mcq', bank='practice', stem=stem, a='one', b='two', c='three', d='four', answer='a', explanation='Because one.', source='Original, test'); d.update(o)
    cols = 'id,skill,kind,bank,difficulty,stem,code,a,b,c,d,e,f,answer,params,formula,wrong,unit,decimals,explanation,source,ai'.split(',')
    return '\t'.join(d.get(c, '') for c in cols)
HEAD = 'id,skill,kind,bank,difficulty,stem,code,a,b,c,d,e,f,answer,params,formula,wrong,unit,decimals,explanation,source,ai'.replace(',', '\t')
def sheet(bad, tag='Imported'):
    rows = [row(f'{tag} question number {i} about tables?', **bad.get(i, {})) for i in range(100)]
    return '\n'.join([HEAD] + rows)

try:
    pw = staff('rev@example.com', 'reviewer')
    subprocess.run(['node', 'scripts/seed-content.js'], env=env, check=True, capture_output=True)
    with sync_playwright() as p:
        b = getattr(p, sys.argv[1] if len(sys.argv) > 1 else 'chromium').launch()  # Chromium in `flows`; the others in CI
        c = b.new_context(viewport={'width': 390, 'height': 900}); pg = c.new_page()
        pg.goto(BASE + '/staff'); pg.wait_for_selector('h1')
        pg.get_by_label('Email').fill('rev@example.com'); pg.locator('#password').fill(pw)
        pg.get_by_role('button', name='Continue').click(); pg.locator('input[autocomplete="one-time-code"]').wait_for()
        pg.locator('input[autocomplete="one-time-code"]').fill(last_code('rev@example.com'))
        pg.wait_for_function('() => location.pathname === "/staff/home"', timeout=8000); pg.wait_for_selector('h1')
        c.storage_state(path=f'{DATA}/state.json')
        api = lambda path: pg.evaluate("(p) => fetch(p).then((r) => r.json())", path)

        # The 3-click bar: desk -> Review -> Approve.
        pg.wait_for_function('() => document.querySelector(".btn.main").textContent.includes("16 waiting")', timeout=5000)
        check('desk button says how many are waiting', True)
        clicks = 0
        pg.locator('.btn.main').click(); clicks += 1
        pg.wait_for_selector('.qcard'); first = pg.locator('.qcard .q').first.inner_text()
        pg.get_by_role('button', name='Approve').click(); clicks += 1
        pg.wait_for_function('(s) => document.querySelector(".qcard .q") && document.querySelector(".qcard .q").textContent !== s', arg=first, timeout=5000)
        live = api('/api/v1/content/practice/python-basics')
        check('one question cleared in 2 clicks and is live', clicks <= 3 and len(live['items']) == 1, f'{clicks} clicks, {len(live["items"])} live')
        check('the next question loads by itself, with 15 waiting', '15 waiting' in pg.locator('.qcard').inner_text())
        pg.get_by_role('button', name='Send back').click()
        check('sending back without a note asks for one', 'what needs to change' in pg.locator('.err').inner_text())

        # The 100-row import: row errors, nothing saved, fix, check, import.
        pg.goto(BASE + '/staff/import'); pg.wait_for_selector('#sheet')
        bad = {7: dict(skill='nope'), 20: dict(answer='z'), 33: dict(d=''), 50: dict(source=''), 64: dict(kind='calc'), 88: dict(explanation=''), 99: dict(bank='')}
        pg.locator('#sheet').fill(sheet(bad)); pg.get_by_role('button', name='Check').click()
        pg.wait_for_selector('table.grid')
        lines = [int(t) for t in pg.locator('table.grid tbody tr td:first-child').all_inner_texts()]
        check('100 rows: row-level errors name exactly the 7 bad lines', sorted(set(lines)) == sorted(i + 2 for i in bad), str(lines))
        check('errors say nothing was imported', 'Nothing was imported' in pg.locator('.err').first.inner_text())
        check('nothing was saved while rows had errors', api('/api/v1/staff/items?limit=50')['items'].__len__() == 16)
        pg.screenshot(path=f'{OUT}/import-errors-390.png', full_page=True)
        pg.locator('#sheet').fill(sheet({})); pg.get_by_role('button', name='Check').click()
        pg.wait_for_selector('.good-line'); check('fixed sheet: all 100 are good', 'All 100' in pg.locator('.good-line').inner_text())
        pg.locator('#sheet').fill(sheet({}) + '\n'); check('editing the sheet after a check withdraws the Import button', pg.get_by_role('button', name='Import 100 questions').count() == 0)
        pg.get_by_role('button', name='Check').click(); pg.wait_for_selector('.good-line')
        pg.get_by_role('button', name='Import 100 questions').click()
        pg.wait_for_function('() => document.body.textContent.includes("Imported 100")', timeout=8000)
        total = 0; cur = None
        while True:
            r = api('/api/v1/staff/items?limit=50' + (f'&cursor={cur}' if cur else '')); total += len(r['items']); cur = r['next']
            if not cur: break
        check('100 questions imported in 3 clicks (Check, Import) and 116 are in the bank', total == 116, str(total))
        check('an author never sees their own: 15 waiting, not 115', api('/api/v1/staff/review/next')['remaining'] == 15)
        c.close()

        # Eight widths, four checks, one contact sheet per screen.
        shots = {k: [] for k in ('desk', 'review', 'import', 'report')}
        for w in WIDTHS:
            c = b.new_context(viewport={'width': w, 'height': 900}, storage_state=f'{DATA}/state.json'); pg = c.new_page()
            pg.goto(BASE + '/staff/home'); pg.wait_for_selector('.btn.main'); pg.wait_for_timeout(500)
            four(pg, f'desk {w}px'); f = f'{OUT}/desk-{w}.png'; pg.screenshot(path=f); shots['desk'].append(f)
            for name, path, wait in (('review', '/staff/review', '.qcard'), ('report', '/staff/report', 'table.grid')):
                pg.goto(BASE + path); pg.wait_for_selector(wait); pg.wait_for_timeout(300)
                four(pg, f'{name} {w}px'); f = f'{OUT}/{name}-{w}.png'; pg.screenshot(path=f); shots[name].append(f)
            pg.goto(BASE + '/staff/import'); pg.wait_for_selector('#sheet')
            pg.locator('#sheet').fill(sheet({3: dict(skill='nope'), 9: dict(answer='z'), 12: dict(source='')}, f'Width {w}')); pg.get_by_role('button', name='Check').click(); pg.wait_for_selector('table.grid')
            four(pg, f'import {w}px'); f = f'{OUT}/import-{w}.png'; pg.screenshot(path=f); shots['import'].append(f)
            c.close()
        b.close()
    for name, files in shots.items():
        ims = [Image.open(f) for f in files]; tw = 480
        th = [int(i.height * tw / i.width) for i in ims]
        sheet_img = Image.new('RGB', (tw * 4 + 50, (max(th) + 10) * 2 + 10), (200, 200, 200))
        for n, (i, h) in enumerate(zip(ims, th)):
            sheet_img.paste(i.resize((tw, h)), (10 + (n % 4) * (tw + 10), 10 + (n // 4) * (max(th) + 10)))
        sheet_img.save(f'{OUT}/sheet-{name}.png')
except Exception as err:
    # Named in the run's annotations, so a failure can be read without downloading the log.
    if os.environ.get('GITHUB_ACTIONS'): print(('::error title=content.py stopped::' + str(err)[:700]).replace('\n', ' '))
    raise
finally:
    server.terminate()
sys.exit(1 if failures else 0)
