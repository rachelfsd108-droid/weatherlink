// The live home page.
const STALE_MS = 45 * 60_000;
const WET_CHANCE = 40;
const isWet = (h) => h.rainChance >= WET_CHANCE && h.rainMm >= 0.1;
const DIRS = ['צפונית', 'צפון-מזרחית', 'מזרחית', 'דרום-מזרחית', 'דרומית', 'דרום-מערבית', 'מערבית', 'צפון-מערבית'];
const dirName = (d) => DIRS[Math.round(d / 45) % 8];
let hours = 24;

function when(t) {
  const names = { [dayKey(Date.now())]: 'היום', [dayKey(Date.now() + 24 * HOUR)]: 'מחר' };
  return `${names[dayKey(t)] ?? longWeekday(t)} ב-${time(t)}`;
}
// First run of at least `length` consecutive hours that satisfy `test`, within one day.
function findWindow(rows, length, test) {
  let run = [];
  for (const row of rows) {
    if (test(row) && (!run.length || dayKey(run[0].t) === dayKey(row.t))) run.push(row);
    else if (run.length >= length) break;
    else run = test(row) ? [row] : [];
  }
  return run.length >= length ? `${when(run[0].t)} עד ${time(run.at(-1).t + HOUR)}` : null;
}
function rainOutlook(raining, hourly) {
  const next = hourly.slice(0, 24);
  if (!next.length) return '';
  if (raining) {
    const dry = next.find((h, i) => i > 0 && !isWet(h) && !(next[i + 1] && isWet(next[i + 1])));
    return dry ? `הפוגה בגשם צפויה ${when(dry.t)}` : 'הגשם ימשיך גם ביממה הקרובה';
  }
  const wet = next.find(isWet);
  if (wet && wet === next[0]) return `ייתכן גשם כבר בשעה הקרובה (${wet.rainChance}%)`;
  return wet ? `גשם צפוי ${when(wet.t)} (${wet.rainChance}%)` : 'לא צפוי גשם ביממה הקרובה';
}

// Puts an icon and text into an element, or empties it.
function fill(id, ic, text) {
  $(id).replaceChildren(...(text ? [icon(ic), text] : []));
}
let hero = null, picked = null;
const nightly = (sky, isDay) => (isDay ? sky : { sun: 'moon', part: 'npart' }[sky] ?? sky);
const HERO_HOURS = 25;

// What comes soon, in two short lines, and the picture of the day when there is one.
function renderNext({ current: c, hourly, ahead, photoOfDay: p, today }) {
  const rain = rainOutlook(c?.rainRateMmH > 0, hourly), day = ahead?.find((d) => d.day > today);
  $('soon').replaceChildren(...[rain && withIcon('li', 'umbrella', rain), day && withIcon('li', day.icon, `מחר ${day.text}, ${deg(day.minC)}\u00a0עד\u00a0${deg(day.maxC)}`)].filter(Boolean));
  $('shot').hidden = !p;
  if (p && $('shot').dataset.id !== String(p.id)) {
    $('shot').dataset.id = p.id;
    $('shot').replaceChildren(el('img', null, { src: `/photo/${p.id}`, alt: p.caption }), withIcon('span', 'camera', p.day === today ? 'תמונת היום' : 'התמונה הנבחרת'));
  }
  $('next').hidden = !p && !$('soon').children.length;
}
function renderHero(data) {
  hero = data;
  const { current: c, hourly, message } = data;
  const stale = !c || Date.now() - Date.parse(c.measuredAt) > STALE_MS;
  $('alert').hidden = !stale;
  $('alertText').textContent = c ? `אין כרגע עדכון מהתחנה. מוצגת המדידה האחרונה, מ-${stamp(c.measuredAt)}.` : 'עדיין לא התקבלו נתונים מהתחנה.';
  if (message) {
    fill('headline', 'chat', message.title);
    $('say').textContent = message.text;
    fill('by', 'clock', ago(message.at));
  } else {
    const [day] = data.ahead ?? [];
    fill('headline', day ? day.icon : 'umbrella', day ? `היום ${day.text}` : c || hourly.length ? 'מזג האוויר בביתר עילית' : 'אין נתונים כרגע');
    $('say').textContent = '';
    fill('by', 'clock', '');
  }
  renderNext(data);
  const next = hourly.slice(0, HERO_HOURS);
  $('ribbon').hidden = next.length < 3;
  $('hourPick').max = next.length - 1;
  if (picked >= next.length) picked = null;
  showMoment();
}
const fact = (ic, name, value, unit, digits = 0) => (value === null || value === undefined ? null : el('div', null, {}, icon(ic), el('p', null, {}, el('b', typeof value === 'string' ? value : `${num(value, digits)}${unit}`), el('span', name))));
// A rainbow needs rain that has just stopped, and the sun.
let rainAt = 0;
// Shows the present, as measured, or the hour that the visitor picked on the line.
function showMoment() {
  const { current: c, hourly, sun } = hero, h = hourly[picked ?? 0], ahead = picked > 0;
  const isDay = h ? Boolean(h.isDay) : true;
  let sky = skyOf(h?.code), stats;
  if (ahead) {
    $('when').textContent = `תחזית ל${when(h.t)}`;
    $('temp').textContent = deg(h.temperatureC);
    $('meta').replaceChildren(...(h.feelsC == null ? [] : [withIcon('span', 'temp', `מרגיש כמו ${deg(h.feelsC)}`)]));
    stats = [fact('umbrella', 'סיכוי לגשם', h.rainChance, '%'), fact('drop', 'כמות גשם', h.rainMm, ' מ"מ', 1), fact('breeze', 'רוח', h.windKmh, ' קמ"ש'), fact('gust', 'משבי רוח', h.gustKmh, ' קמ"ש'), fact('humid', 'לחות', h.humidityPct, '%')];
  } else {
    const raining = c?.rainRateMmH > 0, wind = c?.windKmh ?? 0, feels = c && feelsLike(c);
    // The station knows whether it rains here; the forecast only fills in the clouds.
    if (raining) sky = 'rain';
    else if (['rain', 'storm', 'snow'].includes(sky)) sky = 'cloud';
    $('when').textContent = 'עכשיו בביתר עילית';
    $('temp').textContent = c?.temperatureC == null ? '–' : `${num(c.temperatureC)}°`;
    $('meta').replaceChildren(...(c ? [...(feels === null ? [] : [withIcon('span', 'temp', `מרגיש כמו ${deg(feels)}`)]), withIcon('span', 'clock', `נמדד ב-${stamp(c.measuredAt)}`)] : [withIcon('span', 'info', 'עוד אין מדידה מהתחנה')]));
    $('skyWords').textContent = (raining && c.rainRateMmH >= 4 ? 'גשם חזק' : SKIES[sky]) + (wind >= 50 ? ', רוח חזקה' : wind >= 25 ? ', רוח ערה' : '');
    stats = [fact('drop', 'גשם היום', c?.rainTodayMm, ' מ"מ', 1), fact('breeze', c?.windDirDeg == null ? 'רוח' : `רוח ${dirName(c.windDirDeg)}`, c?.windKmh, ' קמ"ש'), fact('gust', 'משבי רוח', c?.windGustKmh, ' קמ"ש'), fact('humid', 'לחות', c?.humidityPct, '%'), fact('gauge', 'לחץ אוויר', c?.pressureHpa, ' hPa'),
      fact('sunrise', 'זריחה ושקיעה', sun && `${time(sun.sunrise)}–${time(sun.sunset)}`)];
  }
  if (ahead) $('skyWords').textContent = SKIES[sky];
  $('skyIcon').replaceChildren(icon(nightly(sky, isDay)));
  const wet = ahead ? isWet(h) : c?.rainRateMmH > 0, before = ahead && isWet(hourly[picked - 1]);
  if (!ahead && wet) rainAt = Date.now();
  scene.show({ t: ahead ? h.t : Date.now(), sky: (ahead ? h.gustKmh : c?.windGustKmh) >= 60 && ['sun', 'part'].includes(sky) ? 'wind' : sky, sun, rainMm: ahead ? h.rainMm : c?.rainRateMmH, windKmh: ahead ? h.windKmh : c?.windKmh,
    rainbow: !wet && ['sun', 'part'].includes(sky) && (before || (!ahead && Date.now() - rainAt < 40 * 60_000)) });
  $('stats').replaceChildren(...stats.filter(Boolean));
  $('backNow').hidden = !ahead;
  $('hourPick').value = picked ?? 0;
  $('hourPick').setAttribute('aria-valuetext', ahead ? `${when(h.t)}, ${deg(h.temperatureC)}, ${SKIES[sky]}` : 'עכשיו');
  drawCurve();
}
// The next hours as one line, from now on the right.
let spots = [];
function drawCurve() {
  const rows = hero.hourly.slice(0, HERO_HOURS), W = $('curve').clientWidth, H = 148, P = W < 520 ? 20 : 30;
  if (rows.length < 3 || !W) return;
  const temps = rows.map((h) => h.temperatureC), lo = Math.min(...temps), hi = Math.max(...temps);
  const y = (v) => 34 + (1 - (v - lo) / Math.max(hi - lo, 1)) * 34;
  const ltr = document.dir === 'ltr';
  spots = rows.map((h, i) => { const x = P + (i * (W - 2 * P)) / (rows.length - 1); return ltr ? x : W - x; });
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' });
  const line = rows.map((h, i) => {
    if (!i) return `M${spots[0]} ${y(temps[0])}`;
    // Each bend looks at its neighbours, so the line flows without steps.
    const bend = (k) => (y(temps[Math.min(k + 1, temps.length - 1)]) - y(temps[Math.max(k - 1, 0)])) / 6, third = (spots[i] - spots[i - 1]) / 3;
    return `C${spots[i - 1] + third} ${y(temps[i - 1]) + bend(i - 1)} ${spots[i] - third} ${y(temps[i]) - bend(i)} ${spots[i]} ${y(temps[i])}`;
  }).join('');
  const every = W < 520 ? 4 : W < 900 ? 3 : 2, at = picked ?? 0;
  root.append(svg('path', { class: 'line', d: line }), svg('path', { class: 'hair', d: `M${spots[at]} ${y(temps[at])}V80` }));
  rows.forEach((h, i) => {
    if (i % every) return;
    const x = spots[i];
    if (Math.abs(i - at) >= every || i === at) root.append(svg('text', { class: 'peak', x, y: y(temps[i]) - 11 }, deg(temps[i])));
    root.append(svg('use', { href: `#i-${nightly(skyOf(h.code), h.isDay)}`, x: x - 13, y: 80, width: 26, height: 26 }), svg('text', { x, y: 122 }, i ? time(h.t) : 'עכשיו'));
    if (h.rainChance >= 20) root.append(svg('text', { class: 'chance', x, y: 139 }, `${h.rainChance}%`));
  });
  if (at % every) root.append(svg('text', { class: 'peak', x: spots[at], y: y(temps[at]) - 11 }, deg(temps[at])));
  root.append(svg('circle', { class: 'dot', cx: spots[at], cy: y(temps[at]), r: 6 }));
  $('curve').replaceChildren(root);
}
function pick(i) { if (i === (picked ?? 0)) return; picked = i || null; showMoment(); }
$('hourPick').addEventListener('input', () => pick(Number($('hourPick').value)));
$('hourPick').addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || !spots.length) return;
  const x = e.clientX - $('curve').getBoundingClientRect().left;
  pick(spots.reduce((best, at, i) => (Math.abs(at - x) < Math.abs(spots[best] - x) ? i : best), 0));
});
$('hourPick').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') pick(0); });
$('backNow').addEventListener('click', () => pick(0));
// Also when the side menu opens or folds.
new ResizeObserver(() => { if (hero) drawCurve(); }).observe($('curve'));

// One row per day: date, sky, words, then the day and night temperatures.
function dayRow({ day, sky, max, min, main, small, cls, wet }, lo, hi) {
  const at = (v) => `${(((v - lo) / Math.max(hi - lo, 1)) * 100).toFixed(1)}%`;
  const bar = el('span', null, { class: 'bar', 'aria-hidden': 'true' }, ...(max == null || min == null ? [] : [el('i', null, { style: `inset-inline-start:${at(min)};inset-inline-end:calc(100% - ${at(max)})` })]));
  return el('li', null, { class: cls }, el('div', null, { class: 'date' }, el('b', cls === 'today' ? 'היום' : weekday(day)), el('small', shortDate(noon(day)))), icon(sky, SKIES[sky]),
    el('div', null, { class: 'what' }, el('b', main), ...(small ? [wet ? withIcon('small', 'drop', small) : el('small', small)] : [])),
    el('div', null, { class: 'span' }, el('span', null, { class: 'deg' }, icon('moon', 'בלילה'), deg(min)), bar, el('strong', null, { class: 'deg' }, icon('sun', 'ביום'), deg(max))));
}
function renderDays({ past, measuredToday, ahead, today }) {
  const all = [...past, ...ahead].flatMap((d) => [d.minC, d.maxC]).filter((v) => v !== null), lo = Math.min(...all), hi = Math.max(...all);
  $('past').replaceChildren(...past.toReversed().map((d) => dayRow({ day: d.day, sky: d.rainMm >= 0.5 ? 'rain' : 'part', max: d.maxC, min: d.minC,
    main: d.rainMm >= 0.2 ? `ירדו ${num(d.rainMm)} מ"מ` : 'יבש', small: d.n < 48 ? 'נמדד חלק מהיום' : 'נמדד בתחנה', cls: 'past' }, lo, hi)));
  $('days').replaceChildren(...ahead.map((d) => {
    const isToday = d.day === today;
    const rain = isToday && measuredToday?.rainMm >= 0.2 ? `${num(measuredToday.rainMm)} מ"מ עד עכשיו` : d.rainMm >= 0.5 ? `${num(d.rainMm, 0)} מ"מ` : '';
    const small = rain || (d.rainChance >= 10 ? `סיכוי לגשם ${d.rainChance}%` : '');
    return dayRow({ day: d.day, sky: d.icon, max: d.maxC, min: d.minC, main: d.text, small, wet: Boolean(small), cls: isToday ? 'today' : 'next' }, lo, hi);
  }));
  $('pastBox').hidden = !past.length;
  $('daysSection').hidden = !past.length && !ahead.length;
}

function renderHourly(hourly) {
  const rows = hourly.slice(0, 24);
  $('hourlySection').hidden = !rows.length;
  $('hourly').replaceChildren(...rows.map((h, i) => {
    const sky = skyOf(h.code);
    return el('li', null, isWet(h) ? { class: 'wet' } : {}, el('small', i ? time(h.t) : 'עכשיו'), icon(nightly(sky, h.isDay), SKIES[sky]), el('b', deg(h.temperatureC)), el('small', null, {}, icon('umbrella', 'סיכוי לגשם'), `${h.rainChance ?? 0}%`), ...(h.windKmh == null ? [] : [el('small', null, {}, icon('breeze', 'רוח'), num(h.windKmh, 0))]));
  }));
}

function renderAdvice(c, hourly) {
  const feels = c && Date.now() - Date.parse(c.measuredAt) <= STALE_MS ? feelsLike(c) : null;
  $('adviceSection').hidden = feels === null;
  if (feels === null) return;
  const raining = c.rainRateMmH > 0, rows = hourly.slice(raining ? 1 : 0, 48);
  const dry = (h) => h.isDay && h.rainChance < 30 && h.rainMm < 0.1;
  const items = [['shirt', 'מה ללבוש', clothing(feels) + (raining ? ', ומטרייה' : '')]];
  if (rows.length) {
    items.push(['laundry', 'כביסה בחוץ', findWindow(rows, 4, dry) ?? 'לא ביומיים הקרובים.']);
    items.push(['hike', 'טיול', findWindow(rows, 2, (h) => dry(h) && h.feelsC >= 5 && h.feelsC <= 30 && h.gustKmh < 50) ?? 'עדיף להישאר בבית.']);
    const gust = Math.max(...rows.slice(0, 24).map((h) => h.gustKmh ?? 0));
    if (gust >= 60) items.push(['plant', 'מרפסת', `צפויים משבים עד ${Math.round(gust)} קמ"ש. כדאי להכניס עציצים.`]);
    const coldest = Math.min(...rows.slice(0, 24).map((h) => h.temperatureC));
    if (coldest <= 2) items.push(['frost', 'קרה', `צפויה ירידה עד ${deg(coldest)}. ייתכן קרח בכבישים.`]);
  }
  $('advice').replaceChildren(...items.map(([ic, name, value]) => el('div', null, {}, withIcon('dt', ic, name), el('dd', value))));
}

function renderMeasured(c, sun) {
  const mm = (v) => (v == null ? null : `${num(v)} מ"מ`);
  const trend = c?.pressureTrendHpa;
  const rows = [
    ['drop', 'קצב הגשם', c?.rainRateMmH == null ? null : c.rainRateMmH > 0 ? `${num(c.rainRateMmH)} מ"מ לשעה` : 'לא יורד'],
    ['clock', 'גשם ב-24 שעות', mm(c?.rain24hMm)], ['calendar', 'גשם החודש', mm(c?.rainMonthMm)], ['chart', 'גשם השנה', mm(c?.rainYearMm)],
    ['humid', 'נקודת טל', c?.dewPointC == null ? null : `${num(c.dewPointC)}°`],
    ['trend', 'מגמת לחץ', trend == null ? null : trend >= 0.7 ? 'עולה' : trend <= -0.7 ? 'יורד' : 'יציב'],
    ['uv', 'מדד UV', c?.uvIndex == null ? null : num(c.uvIndex)],
    ['sunrise', 'זריחה', sun && time(sun.sunrise)], ['sunset', 'שקיעה', sun && time(sun.sunset)],
  ].filter(([, , v]) => v);
  $('measuredSection').hidden = !rows.length;
  $('measured').replaceChildren(...rows.map(([ic, name, v]) => el('div', null, {}, withIcon('dt', ic, name), el('dd', v))));
}

function renderNews(news) {
  $('newsSection').hidden = !news.length;
  $('news').replaceChildren(...news.slice(0, 3).map((n) => {
    const li = el('li', null, {}, icon('news'));
    if (n.body) li.append(el('details', null, {}, el('summary', n.title), el('p', n.body)));
    else li.append(el('b', n.title));
    li.append(withIcon('small', 'clock', ago(n.t)));
    return li;
  }));
  popups(news);
}
function renderCommunity({ threads, photos }) {
  $('threads').replaceChildren(...(threads.length ? threads.map((t) => el('li', null, {}, icon('chat'), el('a', t.title, { href: `/forum?id=${t.id}` }), withIcon('small', 'user', `${t.name}, ${t.replies} תגובות, ${ago(t.t)}`))) : [withIcon('li', 'chat', 'עוד אין דיונים. אפשר לפתוח את הראשון.', { class: 'empty' })]));
  $('photosSection').hidden = !photos.length;
  $('photos').replaceChildren(...photos.map((p) => el('figure', null, {}, el('img', null, { src: `/photo/${p.id}`, alt: p.caption, loading: 'lazy' }), withIcon('figcaption', 'camera', p.caption))));
}

// ---------- Charts ----------

const CHARTS = [
  { key: 'temperatureC', icon: 'temp', title: 'טמפרטורה', unit: '°C' },
  { key: 'rainTodayMm', icon: 'drop', title: 'גשם מצטבר ביום', unit: 'מ"מ', zero: true },
  { key: 'windKmh', icon: 'breeze', title: 'מהירות רוח', unit: 'קמ"ש', zero: true },
  { key: 'pressureHpa', icon: 'gauge', title: 'לחץ אוויר', unit: 'hPa' },
];
function chart(def, rows) {
  const points = rows.filter((r) => r[def.key] !== null).map((r) => ({ t: Date.parse(r.measuredAt), v: r[def.key] }));
  if (!points.length) return null;
  const figure = el('figure'), caption = el('figcaption', null, {}, withIcon('b', def.icon, def.title)), readout = el('span', null, { 'aria-live': 'polite' });
  const last = points.at(-1);
  const show = (p) => { readout.textContent = `${num(p.v)} ${isolate(def.unit)} · ${hours > 24 ? stamp(p.t) : time(p.t)}`; };
  show(last);
  caption.append(readout);
  const W = 460, H = 180, L = 44, R = 12, T = 10, B = 26;
  const plot = svg('svg', { class: 'plot', viewBox: `0 0 ${W} ${H}`, tabindex: 0, role: 'img',
    'aria-label': `${def.title}: כעת ${num(last.v)} ${def.unit}. חצים ימינה ושמאלה למעבר בין מדידות` });
  const t1 = Date.now(), t0 = t1 - hours * 3_600_000;
  let lo = Math.min(...points.map((p) => p.v)), hi = Math.max(...points.map((p) => p.v));
  const pad = Math.max((hi - lo) * 0.15, 1);
  lo = def.zero ? 0 : Math.floor(lo - pad);
  hi = Math.ceil(hi + pad);
  const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (v) => H - B - ((v - lo) / (hi - lo)) * (H - T - B);
  for (const v of [lo, (lo + hi) / 2, hi]) {
    plot.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--line)' }),
      svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, Number.isInteger(v) ? v : v.toFixed(1)));
  }
  [0, 0.5, 1].forEach((f, i) => {
    const t = t0 + f * (t1 - t0);
    plot.append(svg('text', { x: x(t), y: H - 6, 'text-anchor': ['start', 'middle', 'end'][i] },
      hours > 24 ? shortDate(t) : time(t)));
  });
  // Break the line across gaps so missing hours never look like measured ones.
  const path = points.map((p, i) =>
    `${i && p.t - points[i - 1].t < 3_600_000 ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  const hair = svg('line', { y1: T, y2: H - B, stroke: 'var(--muted)', visibility: 'hidden' });
  const dot = svg('circle', { r: 4.5, fill: 'var(--series)', stroke: 'var(--surface)', 'stroke-width': 2 });
  const place = (p) => { dot.setAttribute('cx', x(p.t)); dot.setAttribute('cy', y(p.v)); };
  place(last);
  plot.append(svg('path', { d: path, fill: 'none', stroke: 'var(--series)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), hair, dot);
  let index = points.length - 1;
  const select = (i) => {
    index = Math.max(0, Math.min(points.length - 1, i));
    const p = points[index];
    show(p); place(p);
    hair.setAttribute('x1', x(p.t)); hair.setAttribute('x2', x(p.t)); hair.setAttribute('visibility', 'visible');
  };
  const reset = () => { index = points.length - 1; show(last); place(last); hair.setAttribute('visibility', 'hidden'); };
  plot.addEventListener('pointermove', (e) => {
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(plot.getScreenCTM().inverse()).x;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p.t) - at) < Math.abs(x(points[best].t) - at)) best = i; });
    select(best);
  });
  plot.addEventListener('pointerleave', reset);
  plot.addEventListener('blur', reset);
  plot.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); select(index + step); }
  });
  figure.append(caption, plot);
  return figure;
}


let chartKey = '';
async function loadCharts(measuredAt) {
  const asked = hours, key = `${asked}|${measuredAt}`;
  if (key === chartKey) return;
  const history = await api(`/api/history?hours=${asked}`).catch(() => null);
  if (!history || asked !== hours) return;
  chartKey = key;
  $('charts').replaceChildren(...CHARTS.map((d) => chart(d, history)).filter(Boolean));
  const first = history[0] && Date.parse(history[0].measuredAt);
  $('note').hidden = !first || Date.now() - first > asked * HOUR * 0.9;
  if (first) $('note').textContent = `הנתונים כאן מתחילים ב-${stamp(first)}. הגרפים יתמלאו עם הזמן.`;
}

// Below the sky there is one thing at a time. A link to a section opens the view that holds it.
const VIEWS = { days: ['calendar', 'ימים'], hours: ['clock', 'שעות'], today: ['bulb', 'היום בחוץ'], station: ['station', 'מהתחנה'], people: ['chat', 'קהילה'] };
function openView(name) {
  for (const b of $('views').children) {
    const on = b.id === `t-${name}`;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
    $(b.id.replace('t-', 'v-')).hidden = !on;
  }
}
$('views').append(...Object.entries(VIEWS).map(([name, [ic, words]]) => {
  const b = withIcon('button', ic, words, { type: 'button', role: 'tab', id: `t-${name}`, 'aria-controls': `v-${name}` });
  b.addEventListener('click', () => openView(name));
  return b;
}));
$('views').addEventListener('keydown', (e) => {
  const all = [...$('views').children], step = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
  if (!step) return;
  const next = all.at((all.indexOf(e.target) + (document.dir === 'ltr' ? -step : step)) % all.length);
  next.click();
  next.focus();
});
openView('days');
function follow() {
  const at = location.hash && document.getElementById(location.hash.slice(1)), view = at && at.closest('.view');
  if (view) openView(view.id.slice(2));
  if (at) at.scrollIntoView();
}
addEventListener('hashchange', follow);
let arrived = false;
async function load() {
  let data;
  try { data = await api('/api/home'); } catch (err) {
    $('alert').hidden = false;
    $('alertText').textContent = err.message;
    return;
  }
  renderHero(data);
  renderDays(data);
  renderHourly(data.hourly);
  renderAdvice(data.current, data.hourly);
  renderMeasured(data.current, data.sun);
  renderNews(data.news);
  renderCommunity(data);
  extras(data);
  loadCharts(data.current?.measuredAt);
  // Sections appear only now, so a link from another page scrolls here.
  if (!arrived) follow();
  arrived = true;
}
const buttons = document.querySelectorAll('[data-hours]');
buttons.forEach((button) => button.addEventListener('click', () => {
  hours = Number(button.dataset.hours);
  buttons.forEach((b) => b.setAttribute('aria-pressed', b === button));
  loadCharts(chartKey.split('|')[1]);
}));
// Every page is also a button with an icon here, so nothing hides in the menu.
$('stationLink').href = STATION_URL;
load();
setInterval(load, 2 * 60_000);
