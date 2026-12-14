import { h } from './dom.js';

// History-API router. A route's loader returns a module whose default export builds the view:
//   async ({ params, query, navigate }) => ({ el, title, paper?: 'cream'|'white', chrome?: boolean, destroy? })
const table = [];
const listeners = new Set();
let outlet = null;
let token = 0;
let cleanup = null;
let guard = null;

// The guard gets the URL and the roles a route allows, and returns a path to send the person to, or null to let them in.
export function setGuard(fn) {
  guard = fn;
}

export function compile(pattern) {
  if (pattern === '*') return { re: /^.*$/, keys: [] };
  const keys = [];
  const src = pattern.replace(/\/:([A-Za-z_][A-Za-z0-9_]*)/g, (_, k) => {
    keys.push(k);
    return '/([^/]+)';
  });
  return { re: new RegExp('^' + src + '/?$'), keys };
}

export function matchRoute(routes, path) {
  for (const r of routes) {
    const m = r.re.exec(path);
    if (!m) continue;
    const params = {};
    r.keys.forEach((k, i) => {
      params[k] = decodeURIComponent(m[i + 1]);
    });
    return { route: r, params };
  }
  return null;
}

export function route(pattern, load, roles = null) {
  table.push({ pattern, load, roles, ...compile(pattern) });
}

export function onNavigate(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function navigate(to, { replace = false } = {}) {
  const url = new URL(to, location.href);
  if (url.origin !== location.origin) {
    location.assign(url.href);
    return Promise.resolve();
  }
  const same = url.pathname + url.search === location.pathname + location.search;
  const target = url.pathname + url.search + url.hash;
  if (replace || same) history.replaceState(null, '', target);
  else history.pushState(null, '', target);
  return render(url, !same);
}

export function start(el) {
  outlet = el;
  window.addEventListener('popstate', () => render(new URL(location.href), false));
  document.addEventListener('click', onClick);
  return render(new URL(location.href), false);
}

// Pages the server writes itself (the public pages, privacy and terms): a link to one is an ordinary page load.
const SERVER_PAGE = /^\/(p|b|verify|privacy|terms)(\/|$)/;

function onClick(e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin || SERVER_PAGE.test(a.pathname)) return;
  e.preventDefault();
  navigate(a.pathname + a.search + a.hash);
}

async function render(url, scrollTop) {
  const mine = ++token;
  if (cleanup) {
    try {
      cleanup();
    } catch {
      /* a failing cleanup must not block navigation */
    }
    cleanup = null;
  }
  let view;
  try {
    const hit = matchRoute(table, url.pathname);
    if (!hit) throw new Error('No route for ' + url.pathname);
    if (hit.route.roles && guard) {
      const to = await guard(url, hit.route.roles);
      if (to) {
        if (mine !== token) return;
        history.replaceState(null, '', to);
        return render(new URL(to, location.href), false);
      }
    }
    const mod = await hit.route.load();
    view = await mod.default({ params: hit.params, query: url.searchParams, navigate });
  } catch (err) {
    console.error(err);
    view = {
      el: h('section', { class: 'sheet' },
        h('h1', null, 'Something went wrong'),
        h('p', { class: 'muted' }, 'Try again, or go back to the home screen.'),
        h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/' }, 'Home'))),
      title: 'Error',
    };
  }
  if (mine !== token) {
    if (view.destroy) view.destroy();
    return;
  }
  cleanup = view.destroy || null;
  mount(view, url, scrollTop);
}

function mount(view, url, scrollTop) {
  outlet.replaceChildren(view.el);
  document.title = view.title ? view.title + ' · Skillink' : 'Skillink';
  document.body.dataset.paper = view.paper || 'cream';
  document.body.dataset.chrome = view.chrome === false ? 'none' : 'full';
  if (scrollTop) window.scrollTo(0, 0);
  // A view can name the element that should take focus (for example the email field); otherwise the heading does.
  const wanted = typeof view.focus === 'function' ? view.focus() : null;
  const heading = outlet.querySelector('h1');
  if (wanted) {
    wanted.focus({ preventScroll: true });
  } else if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  } else {
    outlet.focus({ preventScroll: true });
  }
  const live = document.getElementById('announce');
  if (live) live.textContent = view.title || '';
  for (const fn of listeners) fn(url.pathname);
}
