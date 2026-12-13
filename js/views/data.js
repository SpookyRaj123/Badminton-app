import { getAll, bulkPut, clearAll, deleteMatch, getPref, setPref } from '../db.js';
import { toJSON, toCSV, parseBackup, download } from '../io.js';
import { generateDemo } from '../demo.js';
import { $, toast, todayISO } from '../ui.js';

export async function render(root) {
  const { matches, rallies } = await getAll();
  const demoCount = matches.filter((m) => m.demo).length;
  const theme = getPref('theme', 'dark');

  root.innerHTML = `
    <h1>Data</h1>
    <section class="card stack">
      <h3>Backup</h3>
      <p class="muted small">${matches.length} matches · ${rallies.length} rallies, stored only on this device. Export a backup now and then. (3D replays aren't included: download them from the replay page.)</p>
      <button class="btn block" id="exp-json">Export all data (JSON)</button>
      <button class="btn block" id="exp-csv">Export rallies (CSV)</button>
    </section>
    <section class="card stack">
      <h3>Import</h3>
      <p class="muted small">Load a Shuttle Stats JSON backup. Merge keeps your current data and adds or updates matches from the file.</p>
      <div class="seg" role="radiogroup" aria-label="Import mode">
        <label><input type="radio" name="imode" value="merge" checked><span>Merge</span></label>
        <label><input type="radio" name="imode" value="replace"><span>Replace all</span></label>
      </div>
      <label class="btn block" style="position:relative">Choose backup file…
        <input type="file" id="imp" accept="application/json,.json" style="position:absolute;inset:0;opacity:0;cursor:pointer">
      </label>
    </section>
    <section class="card stack">
      <h3>3D replay from a video <span class="chip">beta</span></h3>
      <p class="muted small">Turn a singles video into a 3D replay of both players, with movement heatmaps and distance covered. For a logged match, open it from the match's page so the result is saved with it.</p>
      <a class="btn block" href="lab/replay.html">Open 3D replay</a>
    </section>
    <section class="card stack">
      <h3>Appearance</h3>
      <div class="seg" role="group" aria-label="Theme">
        <button type="button" data-theme-btn="dark" aria-pressed="${theme === 'dark'}">Dark</button>
        <button type="button" data-theme-btn="light" aria-pressed="${theme === 'light'}">Light</button>
      </div>
    </section>
    <section class="card stack">
      <h3>Demo data</h3>
      <p class="muted small">Try the stats pages with 24 generated matches over 10 weeks. Demo matches are tagged and can be removed without touching your own.</p>
      <button class="btn block" id="demo-add">Add demo data</button>
      ${demoCount ? `<button class="btn block" id="demo-del">Remove ${demoCount} demo matches</button>` : ''}
    </section>
    <section class="card stack">
      <h3>Danger zone</h3>
      <button class="btn danger block" id="wipe">Delete all data</button>
    </section>
    <p class="muted small" style="text-align:center">Shuttle Stats · works offline · no account, no server</p>`;

  $('#exp-json', root).addEventListener('click', async () => {
    download(`shuttle-stats-backup-${todayISO()}.json`, toJSON(await getAll()), 'application/json');
  });
  $('#exp-csv', root).addEventListener('click', async () => {
    download(`shuttle-stats-rallies-${todayISO()}.csv`, toCSV(await getAll()), 'text/csv');
  });
  $('#imp', root).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = parseBackup(await file.text());
      const replace = root.querySelector('input[name=imode]:checked').value === 'replace';
      if (replace && !confirm(`Replace ALL current data with ${data.matches.length} matches from the file?`)) return;
      if (replace) await clearAll();
      await bulkPut(data);
      toast(`Imported ${data.matches.length} matches, ${data.rallies.length} rallies${data.skipped ? ` (${data.skipped} invalid rows skipped)` : ''}`);
      render(root);
    } catch (err) {
      toast(err.message);
    } finally {
      e.target.value = '';
    }
  });
  root.querySelectorAll('[data-theme-btn]').forEach((b) =>
    b.addEventListener('click', () => {
      const t = b.dataset.themeBtn;
      setPref('theme', t);
      document.documentElement.dataset.theme = t;
      document.querySelector('meta[name=theme-color]').content = t === 'light' ? '#f4f4f2' : '#0b0b0b';
      root.querySelectorAll('[data-theme-btn]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    })
  );
  $('#demo-add', root).addEventListener('click', async () => {
    await bulkPut(generateDemo({ seed: Date.now() % 100000 }));
    toast('Demo data added');
    render(root);
  });
  $('#demo-del', root)?.addEventListener('click', async () => {
    for (const m of matches.filter((x) => x.demo)) await deleteMatch(m.id);
    toast('Demo data removed');
    render(root);
  });
  $('#wipe', root).addEventListener('click', async () => {
    if (!confirm('Delete every match and rally on this device? Export a backup first if unsure.')) return;
    await clearAll();
    toast('All data deleted');
    render(root);
  });
}
