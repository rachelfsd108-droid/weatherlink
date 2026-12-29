const mm = (v) => (v == null ? '–' : `${num(v, v < 10 ? 1 : 0)} מ"מ`);
const row = (...cells) => el('tr', null, {}, ...cells.map((c) => (Array.isArray(c) ? el('td', null, {}, withIcon('span', ...c)) : el('td', c))));
const monthName = (m) => fmt({ month: 'long', year: 'numeric' })(noon(`${m}-15`));
const seasonName = (start) => `${start.slice(0, 4)}/${String(Number(start.slice(2, 4)) + 1).padStart(2, '0')}`;
Promise.all([api('/api/climate'), api('/api/home')]).then(([c, { current: now, month }]) => {
  const s = month.season, whole = s.first && s.first <= s.start;
  const tiles = [['rain', 'עכשיו', now?.rainRateMmH == null ? '–' : now.rainRateMmH > 0 ? `${num(now.rainRateMmH)} מ"מ לשעה` : 'לא יורד'], ['clock', 'היום', mm(now?.rainTodayMm)], ['calendar', 'החודש', mm(now?.rainMonthMm)], ['chart', whole ? 'העונה' : 'השנה, במונה התחנה', mm(whole ? s.rainMm : now?.rainYearMm)]];
  $('stats').replaceChildren(...tiles.map(([ic, name, v]) => el('div', null, {}, icon(ic), el('span', name), el('b', v))));
  $('note').textContent = whole ? 'הממוצע הוא של תחנת ירושלים מרכז בשנים 1991 עד 2020.' : `האתר שומר מדידות ${s.first ? `מ-${shortDate(noon(s.first))}` : 'מעכשיו'}, אחרי תחילת העונה. לכן בטבלה מוצג סכום המונה של התחנה, וימי הגשם נספרים רק מאז.`;
  $('compare').replaceChildren(row(['station', whole ? 'נמדד עד עכשיו' : 'מונה השנה בתחנה'], mm(whole ? s.rainMm : now?.rainYearMm), s.rainDays ?? '–'), row(['chart', 'ממוצע מספטמבר עד היום'], mm(c.soFar.rainMm), c.soFar.rainDays),
    ...(whole && c.soFar.rainMm ? [row(['trend', 'יחס לממוצע'], `${Math.round((s.rainMm / c.soFar.rainMm) * 100)}%`, '')] : []),
    row(['calendar', 'ממוצע לעונה שלמה'], mm(c.normals.reduce((a, n) => a + n.rainMm, 0)), Math.round(c.normals.reduce((a, n) => a + n.rainDays, 0))));
  $('months').replaceChildren(...c.months.slice(0, 24).map((m) => row(['calendar', monthName(m.month)], mm(m.rainMm), m.rainDays ?? 0, mm(c.normals[Number(m.month.slice(5)) - 1].rainMm))));
  $('seasons').replaceChildren(...c.seasons.map((x) => row(['rain', seasonName(x.start)], mm(x.rainMm), x.rainDays)));
}).catch((err) => { $('status').textContent = err.message; });
