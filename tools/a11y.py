"""What a screen reader needs on every screen the browser checks visit (chat 13): each control has a name, and there is one
main heading. Read from Chromium's accessibility tree; the other engines have no such reading and return nothing."""
ROLES = {'button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'switch', 'tab', 'menuitem', 'spinbutton', 'slider',
         'searchbox', 'option', 'DisclosureTriangle'}

def problems(page):
    if page.context.browser.browser_type.name != 'chromium':
        return []
    cdp = page.context.new_cdp_session(page)
    try:
        cdp.send('Accessibility.enable')
        nodes = [n for n in cdp.send('Accessibility.getFullAXTree')['nodes'] if not n.get('ignored')]
    finally:
        cdp.detach()
    role = lambda n: n.get('role', {}).get('value')
    name = lambda n: (n.get('name', {}).get('value') or '').strip()
    bad = [f'{role(n)} with no name' for n in nodes if role(n) in ROLES and not name(n)]
    ones = [name(n) for n in nodes if role(n) == 'heading'
            and any(p['name'] == 'level' and p['value'].get('value') == 1 for p in n.get('properties', []))]
    if len(ones) != 1:
        bad.append(f'{len(ones)} main headings {ones[:3]}')
    return bad

def large_text(page):
    """At twice the text size (a phone's larger-text setting, E77) nothing scrolls sideways and no text is cut off."""
    if (page.viewport_size or {}).get('width', 0) > 390:
        return []
    return page.evaluate("""() => {
      const root = document.documentElement, was = root.style.fontSize;
      root.style.fontSize = '200%';
      const out = [];
      if (root.scrollWidth > innerWidth + 1) {
        // Name the innermost things that stick out, so the fix can be found from the failure.
        const past = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1);
        const inner = past.filter((e) => !past.some((o) => o !== e && e.contains(o))).slice(0, 2)
          .map((e) => `${e.tagName.toLowerCase()}.${e.getAttribute('class') || ''} in .${e.parentElement.getAttribute('class') || ''}`);
        // Text can also spill out of a box that itself fits.
        const spill = inner.length ? [] : [...document.querySelectorAll('body *')].filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1 && !e.closest('.vh, .sr-only'))
          .slice(-3).map((e) => `${e.tagName.toLowerCase()}.${e.getAttribute('class') || ''} spills ${e.scrollWidth - e.clientWidth}px "${e.textContent.trim().slice(0, 25)}"`);
        out.push(`sideways ${root.scrollWidth - innerWidth}px: ${[...inner, ...spill].join(', ')}`);
      }
      for (const e of document.querySelectorAll('button, .btn, .tag, h1, h2, h3, p, label, summary, dt, dd')) {
        if (!e.offsetParent || e.closest('.vh, .sr-only') || !e.clientWidth) continue;
        const cs = getComputedStyle(e);
        const cutY = e.scrollHeight > e.clientHeight + 4 && (cs.overflowY !== 'visible' || e.matches('button, .btn, .tag'));
        const cutX = e.scrollWidth > e.clientWidth + 2 && (cs.overflowX !== 'visible' || e.matches('button, .btn, .tag'));
        if (cutX || cutY) out.push(`${e.tagName.toLowerCase()}.${e.className} "${e.textContent.trim().slice(0, 30)}" ${cutX ? 'too wide' : 'too tall'}`);
      }
      root.style.fontSize = was;
      return out;
    }""")
