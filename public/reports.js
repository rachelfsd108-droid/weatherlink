const monthName = (m) => fmt({ month: 'long', year: 'numeric' })(noon(`${m}-15`));
const shift = (m, n) => { const d = new Date(`${m}-15T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
let month = dayKey(Date.now()).slice(0, 7);
const tile = (ic, name, value, small) => el('div', null, {}, withIcon('dt', ic, name), el('dd', value, {}, ...(small ? [el('small', small)] : [])));
const best = (days, key, sign) => days.filter((d) => d[key] !== null).reduce((a, b) => (!a || (b[key] - a[key]) * sign > 0 ? b : a), null);
const dated = (d) => `${weekday(d.day)}, ${shortDate(noon(d.day))}`;

async function load() {
  const asked = month, r = await api(`/api/report?month=${month}`);
  if (asked !== month) return;
  $('month').textContent = monthName(month);
  $('next').disabled = month >= r.today.slice(0, 7);
  $('prev').disabled = !r.first || month <= r.first.slice(0, 7);
  $('report').hidden = !r.days.length;
  $('status').textContent = r.days.length ? '' : 'אין מדידות בחודש הזה.';
  if (!r.days.length) return;
  // A day with less than half of its measurements would pull the averages the wrong way.
  const full = r.days.filter((d) => d.n >= 48), mean = (k) => full.reduce((a, d) => a + d[k], 0) / full.length;
  const hot = best(r.days, 'maxC', 1), cold = best(r.days, 'minC', -1), wet = best(r.days, 'rainMm', 1), gust = best(r.days, 'gustKmh', 1);
  const enough = full.length >= 5, rainDays = r.days.filter((d) => d.rainMm >= 1).length;
  $('tiles').replaceChildren(
    ...(enough ? [tile('sun', 'ממוצע ביום', `${num(mean('maxC'))}°`, `ממוצע רב־שנתי: ${num(r.normal.maxC)}°`), tile('moon', 'ממוצע בלילה', `${num(mean('minC'))}°`, `ממוצע רב־שנתי: ${num(r.normal.minC)}°`)] : []),
    tile('drop', 'סך הגשם', `${num(r.rainMm, 0)} מ"מ`, `ממוצע רב־שנתי: ${num(r.normal.rainMm, 0)} מ"מ`),
    ...(hot ? [tile('warm', 'היום הכי חם', `${num(hot.maxC)}°`, dated(hot))] : []), ...(cold ? [tile('frost', 'הלילה הכי קר', `${num(cold.minC)}°`, dated(cold))] : []),
    ...(wet?.rainMm > 0 ? [tile('rain', 'היום הכי גשום', `${num(wet.rainMm)} מ"מ`, dated(wet))] : []), ...(gust ? [tile('gust', 'המשב החזק', `${num(gust.gustKmh, 0)} קמ"ש`, dated(gust))] : []));
  const lines = [], share = Math.round((r.rainMm / r.normal.rainMm) * 100), over = month < r.today.slice(0, 7);
  if (enough) {
    const diff = (mean('maxC') + mean('minC') - r.normal.maxC - r.normal.minC) / 2;
    lines.push(['temp', Math.abs(diff) < 0.5 ? 'הטמפרטורה הייתה קרובה לממוצע.' : `החודש היה ${diff > 0 ? 'חם' : 'קר'} מהממוצע ב-${num(Math.abs(diff))}°.`]);
  }
  if (r.normal.rainMm >= 5) lines.push(['drop', `${over ? 'ירדו' : 'עד עכשיו ירדו'} ${share}% מהגשם של חודש ממוצע.`]);
  lines.push(['rain', rainDays === 1 ? 'נרשם יום גשם אחד.' : `נרשמו ${rainDays} ימי גשם.`]);
  lines.push(['station', `נמדדו ${r.days.length} ימים${enough ? '' : '. ממוצעים יופיעו אחרי חמישה ימים מלאים'}.`]);
  $('words').replaceChildren(...lines.map(([ic, words]) => el('li', null, {}, icon(ic), el('b', words))));
}
const go = () => load().catch((err) => { $('status').textContent = err.message; });
$('prev').addEventListener('click', () => { month = shift(month, -1); go(); });
$('next').addEventListener('click', () => { month = shift(month, 1); go(); });
go();
api('/api/climate').then(({ months }) => {
  // Months that ended and were measured almost to the full.
  const done = months.filter((m) => m.days >= 25 && m.maxC !== null && m.month < dayKey(Date.now()).slice(0, 7)).map((m) => ({ ...m, mean: (m.maxC + m.minC) / 2 }));
  if (done.length < 2) return;
  const pick = (key, sign) => done.reduce((a, b) => ((b[key] - a[key]) * sign > 0 ? b : a));
  const hot = pick('mean', 1), cold = pick('mean', -1), wet = pick('rainMm', 1);
  $('topSection').hidden = false;
  $('top').replaceChildren(tile('warm', 'החודש הכי חם', monthName(hot.month), `${num(hot.mean)}°`), tile('frost', 'החודש הכי קר', monthName(cold.month), `${num(cold.mean)}°`), tile('rain', 'החודש הכי גשום', monthName(wet.month), `${num(wet.rainMm, 0)} מ"מ`));
}).catch(() => { /* the report above shows its own error */ });
