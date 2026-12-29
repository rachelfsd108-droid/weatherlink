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
  $('status').textContent = days.length ? 'כוכבית מסמנת יום שנמדד רק בחלקו.' : 'אין מדידות בחודש הזה.';
  const vals = (k) => days.map((d) => d[k]).filter((v) => v !== null);
  // Only full past days are fair to compare with the forecast.
  const judged = days.filter((d) => d.saidMax !== null && d.maxC !== null && d.day < today && d.n >= 48);
  const miss = judged.reduce((s, d) => s + Math.abs(d.saidMax - d.maxC), 0) / judged.length;
  $('summary').replaceChildren(...(days.length ? [
    ['uv', 'הכי חם', deg(Math.max(...vals('maxC')))], ['frost', 'הכי קר', deg(Math.min(...vals('minC')))],
    ['drop', 'סך הגשם', `${num(vals('rainMm').reduce((a, b) => a + b, 0))} מ"מ`], ['gust', 'המשב החזק', `${num(Math.max(...vals('gustKmh')), 0)} קמ"ש`],
    ['trend', 'סטיית החזאי', judged.length ? `${num(miss)}° בממוצע` : 'עוד אין'],
  ] : []).map(([ic, k, v]) => el('div', null, {}, icon(ic), el('span', k), el('b', v))));
  const head = el('tr', null, {}, ...[['calendar', 'יום'], ['temp', 'נמדד: יום / לילה'], ['drop', 'גשם'], ['gust', 'משב חזק'], ['user', 'החזאי אמר'], ['now', 'תיאור']].map(([ic, h]) => withIcon('th', ic, h, { scope: 'col' })));
  $('table').replaceChildren(...(days.length ? [head] : []), ...days.map((d) => el('tr', null, {},
    el('th', `${weekday(d.day)} ${shortDate(noon(d.day))}${d.n < 48 ? ' *' : ''}`, { scope: 'row' }, el('small', hebrewDate(noon(d.day)))),
    el('td', range(d.maxC, d.minC)), el('td', d.rainMm === null ? '–' : `${num(d.rainMm)} מ"מ`), el('td', d.gustKmh === null ? '–' : `${num(d.gustKmh, 0)} קמ"ש`),
    el('td', d.saidMax === null ? '–' : range(d.saidMax, d.saidMin)), d.saidIcon ? withIcon('td', d.saidIcon, d.saidText || SKIES[d.saidIcon]) : el('td'))));
}
$('prev').addEventListener('click', () => { month = shift(month, -1); load(); });
$('next').addEventListener('click', () => { month = shift(month, 1); load(); });
load();
