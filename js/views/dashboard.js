import { getAll } from '../db.js';
import { prepare, filterMatches, overview, serveReceive, unforcedByShot, zoneLosses, byLength, clutch, shotMix } from '../stats.js';
import { loadFilter, resolve, mountFilters } from '../filters.js';
import { tiles, serveReceiveCard, unforcedCard, heatmapCard, lengthCard, clutchCard, shotMixCard } from '../widgets.js';
import { $, emptyState } from '../ui.js';

export async function render(root) {
  const { matches, rallies } = await getAll();
  root.innerHTML = `<h1>Stats</h1><div id="flt"></div><div id="dash"></div>`;
  const f = loadFilter('dashboard');

  const draw = () => {
    const rf = resolve(f);
    const rs = prepare(matches, rallies, rf);
    const ms = filterMatches(matches, rf);
    const out = $('#dash', root);
    if (!rs.length) {
      out.innerHTML = rallies.length
        ? emptyState('No rallies in this range', 'Try a wider date range or a different mode.')
        : emptyState('No data yet', 'Log a match and your stats appear here.', { href: '#/new', label: 'New match' });
      return;
    }
    out.innerHTML = [
      tiles(overview(rs, ms)),
      serveReceiveCard(serveReceive(rs)),
      unforcedCard(unforcedByShot(rs)),
      heatmapCard(zoneLosses(rs)),
      lengthCard(byLength(rs)),
      clutchCard(clutch(rs)),
      shotMixCard(shotMix(rs)),
    ].join('');
  };
  mountFilters($('#flt', root), 'dashboard', f, draw);
  draw();
}
