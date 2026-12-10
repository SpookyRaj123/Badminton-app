// Filter row (mode + date range) shared by dashboard, work-on and progress pages.
import { getPref, setPref } from './db.js';
import { $, esc, todayISO } from './ui.js';

const PRESETS = [
  { key: 'all', label: 'All time' },
  { key: '7', label: 'Last 7 days' },
  { key: '30', label: 'Last 30 days' },
  { key: '90', label: 'Last 90 days' },
  { key: 'custom', label: 'Custom range' },
];

export function loadFilter(name, defaults = {}) {
  return { mode: 'all', range: 'all', from: '', to: '', ...defaults, ...getPref('filter:' + name, {}) };
}

/** Resolve the stored filter into concrete {mode, from, to} dates. */
export function resolve(f) {
  if (f.range === 'custom') return { mode: f.mode, from: f.from || undefined, to: f.to || undefined };
  if (f.range === 'all') return { mode: f.mode };
  const d = new Date();
  d.setDate(d.getDate() - Number(f.range) + 1);
  const from = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return { mode: f.mode, from, to: todayISO() };
}

/**
 * Render the filter row into `el`; calls onChange(filter) whenever it changes.
 * opts.modes: which mode buttons to show (default all/singles/doubles).
 */
export function mountFilters(el, name, f, onChange, opts = {}) {
  const modes = opts.modes || [
    ['all', 'All'],
    ['singles', 'Singles'],
    ['doubles', 'Doubles'],
  ];
  el.innerHTML = `<div class="filters">
    <div class="seg" role="group" aria-label="Mode">${modes
      .map(([k, l]) => `<button type="button" data-mode="${k}" aria-pressed="${f.mode === k}">${esc(l)}</button>`)
      .join('')}</div>
    <select aria-label="Date range" data-range>${PRESETS.map((p) => `<option value="${p.key}" ${f.range === p.key ? 'selected' : ''}>${p.label}</option>`).join('')}</select>
    <div class="custom ${f.range === 'custom' ? 'show' : ''}">
      <input type="date" aria-label="From" data-from value="${esc(f.from)}">
      <input type="date" aria-label="To" data-to value="${esc(f.to)}">
    </div>
  </div>`;
  const fire = () => {
    setPref('filter:' + name, f);
    onChange(f);
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    f.mode = b.dataset.mode;
    el.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    fire();
  });
  $('[data-range]', el).addEventListener('change', (e) => {
    f.range = e.target.value;
    $('.custom', el).classList.toggle('show', f.range === 'custom');
    fire();
  });
  $('[data-from]', el).addEventListener('change', (e) => ((f.from = e.target.value), fire()));
  $('[data-to]', el).addEventListener('change', (e) => ((f.to = e.target.value), fire()));
}
