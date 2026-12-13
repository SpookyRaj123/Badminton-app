// Hash router + app bootstrap.
import * as home from './views/home.js';
import * as newMatch from './views/newMatch.js';
import * as logger from './views/logger.js';
import * as summary from './views/summary.js';
import * as dashboard from './views/dashboard.js';
import * as work from './views/work.js';
import * as progress from './views/progress.js';
import * as data from './views/data.js';
import { initTooltips } from './charts.js';
import { toast } from './ui.js';

const routes = [
  { re: /^\/?$/, view: home, tab: 'home' },
  { re: /^\/new$/, view: newMatch, tab: 'home' },
  { re: /^\/log\/([^/]+)$/, view: logger, tab: null, noNav: true },
  { re: /^\/match\/([^/]+)$/, view: summary, tab: 'home' },
  { re: /^\/dashboard$/, view: dashboard, tab: 'dashboard' },
  { re: /^\/work$/, view: work, tab: 'work' },
  { re: /^\/progress$/, view: progress, tab: 'progress' },
  { re: /^\/data$/, view: data, tab: 'data' },
];

const root = document.getElementById('view');
let cleanup = null;
let renderToken = 0;

async function route() {
  const path = (location.hash || '#/').slice(1).split('?')[0] || '/';
  const match = routes.find((r) => r.re.test(path)) || routes[0];
  const params = path.match(match.re)?.slice(1) || [];
  document.body.classList.toggle('no-nav', !!match.noNav);
  document.querySelectorAll('#tabbar a').forEach((a) => {
    if (a.dataset.tab === match.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  const token = ++renderToken;
  try {
    const out = await match.view.render(root, ...params);
    if (token !== renderToken) {
      if (typeof out === 'function') out();
      return;
    }
    cleanup = out;
  } catch (err) {
    console.error(err);
    root.innerHTML = `<div class="card"><h3>Something went wrong</h3><p class="muted">${String(err.message || err)}</p><a class="btn" href="#/">Home</a></div>`;
  }
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
initTooltips();
route();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // When a new version has been installed and takes over, switch to it straight away instead of on
  // the next visit. Not mid-logging, though: there, offer a button.
  const hadController = !!navigator.serviceWorker.controller;
  let switched = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || switched) return;
    switched = true;
    if ((location.hash || '').startsWith('#/log/')) toast('Shuttle Stats has been updated', { label: 'Reload', onClick: () => location.reload() });
    else location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => reg.update())
      .catch((e) => console.warn('SW registration failed', e));
  });
}
