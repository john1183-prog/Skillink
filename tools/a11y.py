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
