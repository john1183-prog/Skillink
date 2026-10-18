// Tiny DOM helpers. Dynamic text always goes through text nodes, never innerHTML.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  add(el, kids);
  return el;
}

function add(el, kid) {
  if (kid == null || kid === false) return;
  if (Array.isArray(kid)) {
    for (const k of kid) add(el, k);
    return;
  }
  el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
}

// Parses a trusted, static markup string (SVG or MathML) into a node. Never pass user content.
export function fromHTML(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild;
}
