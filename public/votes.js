const SEASON_NAMES = [['winter', 'חורף', 'rain'], ['spring', 'אביב', 'plant'], ['summer', 'קיץ', 'sun'], ['autumn', 'סתיו', 'wind']];
let days = [], sort = 'up';
const order = { up: (a, b) => b.up - a.up, down: (a, b) => b.down - a.down, day: (a, b) => b.day.localeCompare(a.day) };
function draw() {
  const list = days.filter((d) => sort === 'day' || d[sort] > 0).toSorted(order[sort]).slice(0, 30);
  $('list').replaceChildren(...(list.length ? list.map((d) => el('li', null, {}, icon(d.icon, SKIES[d.icon]), el('b', d.text || SKIES[d.icon]),
    el('small', `${weekday(d.day)} ${shortDate(noon(d.day))}, ${range(d.maxC, d.minC)}, ${d.up} אהבו, ${d.down} לא`))) : [el('li', 'עוד אין כאן הצבעות.')]));
}
function poll(season) {
  const total = Object.values(season).reduce((a, n) => a + n, 0);
  let mine = null;
  try { mine = localStorage.getItem('season'); } catch { /* storage is off */ }
  $('poll').replaceChildren(...SEASON_NAMES.map(([k, name, ic]) => {
    const b = withIcon('button', ic, name, { type: 'button', 'aria-pressed': mine === k });
    if (total) b.append(el('span', `${Math.round(((season[k] ?? 0) / total) * 100)}%`));
    b.addEventListener('click', async () => {
      try {
        await api('/api/vote', { kind: 'season', k, v: 1 });
        try { localStorage.setItem('season', k); } catch { /* storage is off */ }
        await load();
        $('status').textContent = 'תודה, ההצבעה נקלטה.';
      } catch (err) { $('status').textContent = err.message; }
    });
    return b;
  }));
}
async function load() {
  const data = await api('/api/votes');
  days = data.days;
  draw();
  poll(data.season);
}
const sorts = document.querySelectorAll('[data-sort]');
sorts.forEach((b) => b.addEventListener('click', () => {
  sort = b.dataset.sort;
  sorts.forEach((x) => x.setAttribute('aria-pressed', x === b));
  draw();
}));
load().catch((err) => { $('status').textContent = err.message; });
