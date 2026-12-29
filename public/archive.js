const monthName = fmt({ month: 'long', year: 'numeric' });
let month = dayKey(Date.now()).slice(0, 7), data = null;
const shift = (m, n) => { const d = new Date(`${m}-15T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

async function load() {
  const asked = month;
  $('month').textContent = monthName(noon(`${month}-15`));
  try { data = await api(`/api/archive?month=${month}`); } catch (err) { $('status').textContent = err.message; return; }
  if (asked !== month) return;
  const { days, today, first } = data;
  $('next').disabled = month >= today.slice(0, 7);
  $('prev').disabled = !first || month <= first.slice(0, 7);
  $('status').replaceChildren(withIcon('span', days.length ? 'info' : 'calendar', days.length ? 'כוכבית מסמנת יום שנמדד רק בחלקו.' : 'אין מדידות בחודש הזה.', { class: 'empty' }));
  const vals = (k) => days.map((d) => d[k]).filter((v) => v !== null);
  $('summary').replaceChildren(...(days.length ? [
    ['uv', 'הכי חם', deg(Math.max(...vals('maxC')))], ['frost', 'הכי קר', deg(Math.min(...vals('minC')))],
    ['drop', 'סך הגשם', `${num(vals('rainMm').reduce((a, b) => a + b, 0))} מ"מ`], ['gust', 'המשב החזק', `${num(Math.max(...vals('gustKmh')), 0)} קמ"ש`],
  ] : []).map(([ic, k, v]) => el('div', null, {}, icon(ic), el('span', k), el('b', v))));
  const head = el('tr', null, {}, ...[['calendar', 'יום'], ['temp', 'נמדד: יום / לילה'], ['drop', 'גשם'], ['gust', 'משב חזק']].map(([ic, h]) => withIcon('th', ic, h, { scope: 'col' })));
  $('table').replaceChildren(...(days.length ? [head] : []), ...days.map((d) => el('tr', null, {},
    el('th', `${weekday(d.day)} ${shortDate(noon(d.day))}${d.n < 48 ? ' *' : ''}`, { scope: 'row' }, el('small', hebrewDate(noon(d.day)))),
    withIcon('td', 'temp', range(d.maxC, d.minC)), withIcon('td', d.rainMm > 0 ? 'rain' : 'sun', d.rainMm === null ? '–' : `${num(d.rainMm)} מ"מ`), withIcon('td', 'wind', d.gustKmh === null ? '–' : `${num(d.gustKmh, 0)} קמ"ש`))));
}
$('prev').addEventListener('click', () => { month = shift(month, -1); load(); });
$('next').addEventListener('click', () => { month = shift(month, 1); load(); });
load();
