const row = (...cells) => el('tr', null, {}, ...cells.map((c) => el('td', c)));
const cell = (v, unit) => (v == null ? '–' : `${num(v)}${unit}`);
api('/api/climate').then(({ normals, months, records, first }) => {
  const date = (day) => `${shortDate(noon(day))}.${day.slice(0, 4)}`;
  $('since').textContent = first ? `מאז ${date(first)}, היום שבו האתר התחיל לשמור מדידות.` : 'עוד אין מדידות.';
  const best = [['sun', 'הכי חם', records.hot, '°'], ['frost', 'הכי קר', records.cold, '°'], ['drop', 'היום הכי גשום', records.wet?.v > 0 ? records.wet : null, ' מ"מ'], ['gust', 'הרוח הכי חזקה', records.gust, ' קמ"ש']].filter(([, , r]) => r);
  $('records').replaceChildren(...best.map(([ic, name, r, unit]) => el('div', null, {}, withIcon('dt', ic, name), el('dd', `${num(r.v)}${unit}`), el('small', date(r.day)))));
  const month = fmt({ month: 'long' }), full = fmt({ month: 'long', year: 'numeric' });
  $('normals').replaceChildren(...normals.map((n, i) => row(month(Date.UTC(2026, i, 15)), cell(n.maxC, '°'), cell(n.minC, '°'), cell(n.rainMm, ' מ"מ'), num(n.rainDays, 0))));
  $('months').replaceChildren(...months.map((m) => row(full(noon(`${m.month}-15`)), cell(m.maxC, '°'), cell(m.minC, '°'), cell(m.rainMm, ' מ"מ'), m.days)));
}).catch((err) => { $('status').textContent = err.message; });
