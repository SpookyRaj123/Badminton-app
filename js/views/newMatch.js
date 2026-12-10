import { getMatches, putMatch, uid, getPref, setPref } from '../db.js';
import { $, $$, esc, todayISO, backHome } from '../ui.js';

export async function render(root) {
  const matches = await getMatches();
  const names = [...new Set(matches.flatMap((m) => [...(m.opponents || []), m.partner]).filter(Boolean))].sort();
  let mode = getPref('lastMode', 'singles');

  root.innerHTML = `
    ${backHome()}
    <h1>New match</h1>
    <form id="nm" class="card" autocomplete="off">
      <div class="field"><span>Mode</span>
        <div class="seg" role="radiogroup" aria-label="Mode">
          <label><input type="radio" name="mode" value="singles"><span>Singles</span></label>
          <label><input type="radio" name="mode" value="doubles"><span>Doubles</span></label>
        </div>
      </div>
      <div class="field"><span>Logging</span>
        <div class="seg" role="radiogroup" aria-label="Logging source">
          <label><input type="radio" name="source" value="live" checked><span>Live, courtside</span></label>
          <label><input type="radio" name="source" value="video"><span>From a video</span></label>
        </div>
      </div>
      <label class="field"><span>Date</span><input type="date" name="date" value="${todayISO()}" required></label>
      <label class="field"><span id="opp1-label">Opponent</span><input type="text" name="opp1" list="names" placeholder="Name" maxlength="60"></label>
      <div class="doubles-only">
        <label class="field"><span>Opponent 2</span><input type="text" name="opp2" list="names" placeholder="Name" maxlength="60"></label>
        <label class="field"><span>Partner</span><input type="text" name="partner" list="names" placeholder="Name" maxlength="60"></label>
      </div>
      <div class="field"><span>Who serves first?</span>
        <div class="seg" role="radiogroup" aria-label="First server">
          <label><input type="radio" name="firstServer" value="me" checked><span>Me / my side</span></label>
          <label><input type="radio" name="firstServer" value="opponent"><span>Opponent</span></label>
        </div>
      </div>
      <label class="field"><span>Notes (optional)</span><textarea name="notes" maxlength="2000" placeholder="Venue, conditions, game plan…"></textarea></label>
      <button class="btn primary big block" type="submit">Start logging</button>
    </form>
    <datalist id="names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`;

  const form = $('#nm', root);
  const sync = () => {
    $$('.doubles-only', root).forEach((el) => (el.hidden = mode !== 'doubles'));
    $('#opp1-label', root).textContent = mode === 'doubles' ? 'Opponent 1' : 'Opponent';
  };
  form.mode.value = mode;
  sync();
  $$('input[name=mode]', form).forEach((r) =>
    r.addEventListener('change', () => {
      mode = form.mode.value;
      sync();
    })
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const clean = (k) => String(f.get(k) || '').trim();
    const opponents = mode === 'doubles' ? [clean('opp1'), clean('opp2')].filter(Boolean) : [clean('opp1')].filter(Boolean);
    const now = new Date().toISOString();
    const match = {
      id: uid(),
      date: clean('date') || todayISO(),
      mode,
      opponents,
      partner: mode === 'doubles' ? clean('partner') : '',
      firstServer: f.get('firstServer') === 'opponent' ? 'opponent' : 'me',
      source: f.get('source') === 'video' ? 'video' : 'live',
      games: [],
      notes: clean('notes'),
      status: 'in-progress',
      winner: null,
      createdAt: now,
      updatedAt: now,
    };
    await putMatch(match);
    setPref('lastMode', mode);
    location.hash = `#/log/${match.id}`;
  });
}
