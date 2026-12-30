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
    return dry ? `לפי התחזית, הפוגה בגשם סביב ${when(dry.t)}.` : 'לפי התחזית, הגשם ימשיך גם ביממה הקרובה.';
  }
  const wet = next.find(isWet);
  if (wet && wet === next[0]) return `ייתכן גשם כבר בשעה הקרובה, בסיכוי של ${wet.rainChance}%.`;
  return wet ? `גשם צפוי סביב ${when(wet.t)}, בסיכוי של ${wet.rainChance}%.` : 'לא צפוי גשם ביממה הקרובה.';
}

// Puts an icon and text into an element, or empties it.
function fill(id, ic, text) {
  $(id).replaceChildren(...(text ? [icon(ic), text] : []));
}
// The sky's two colors at a moment: night, sunrise and sunset, clear day or grey day.
function skyColors(t, sky, isDay, sun) {
  const off = (at) => { const d = ((t - at) % (24 * HOUR) + 36 * HOUR) % (24 * HOUR) - 12 * HOUR; return Math.abs(d); };
  const clear = ['sun', 'part', 'wind'].includes(sky);
  if (clear && sun && (off(sun.sunrise) < 0.8 * HOUR || off(sun.sunset) < 0.8 * HOUR)) return ['#1f3f7d', '#a85f4d'];
  if (!isDay) return clear ? ['#091634', '#1a4079'] : ['#111d33', '#34496a'];
  return clear ? ['#0b4f9e', '#2a7dc4'] : ['#3a516e', '#5d7a97'];
}
let hero = null, picked = null;
const HERO_HOURS = 25;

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
    fill('headline', 'umbrella', c || hourly.length ? 'מה צפוי בהמשך' : 'אין נתונים כרגע');
    $('say').textContent = rainOutlook(c?.rainRateMmH > 0, hourly);
    fill('by', 'clock', '');
  }
  const next = hourly.slice(0, HERO_HOURS);
  $('ribbon').hidden = next.length < 3;
  $('hourPick').max = next.length - 1;
  if (picked >= next.length) picked = null;
  showMoment();
}
// Shows the present, as measured, or the hour that the visitor picked on the line.
// ---------- Round instruments ----------

const face = (...parts) => { const root = svg('svg', { class: 'face', viewBox: '0 0 100 100', 'aria-hidden': 'true' }); root.append(...parts); return root; };
const inside = (ic, value, unit) => el('div', null, { class: 'in' }, icon(ic), el('b', value), ...(unit ? [el('small', unit)] : []));
// A ring that fills up to `value` out of `most`. Without a measurement there is no instrument.
function dial(ic, name, value, unit, most, digits = 0, least = 0) {
  if (value === null || value === undefined) return null;
  const part = Math.min(Math.max((value - least) / (most - least), 0), 1) * 75;
  const ring = (cls, length) => svg('circle', { class: cls, cx: 50, cy: 50, r: 45, pathLength: 100, 'stroke-dasharray': `${length} 100`, transform: 'rotate(135 50 50)' });
  return el('div', null, { class: `dial ${ic}` }, face(ring('track', 75), ...(part > 0.5 ? [ring('level', part)] : [])), inside(ic, num(value, digits), unit), el('span', name));
}
// The arrow stands where the wind comes from and points the way it blows.
function compass(from, speed) {
  const ticks = Array.from({ length: 24 }, (_, i) => svg('path', { class: i % 6 ? 'tick' : 'tick main', d: i % 6 ? 'M50 3v5' : 'M50 3v9', transform: `rotate(${i * 15} 50 50)` }));
  return el('div', null, { class: 'dial wind' }, face(...ticks, svg('path', { class: 'arrow', d: 'M50 19L41 1h18z', transform: `rotate(${from} 50 50)` })), inside('breeze', num(speed, 0), 'קמ"ש'), el('span', `רוח ${dirName(from)}`));
}
// The sun's way over the day, from sunrise on the right to sunset on the left.
function sunPath({ sunrise, sunset }) {
  const part = (Date.now() - sunrise) / (sunset - sunrise), up = part >= 0 && part <= 1, turn = Math.min(Math.max(part, 0), 1) * Math.PI;
  const root = svg('svg', { class: 'arc', viewBox: '0 0 200 92', 'aria-hidden': 'true' }), way = 'M185 84A85 76 0 0 0 15 84';
  root.append(svg('path', { class: 'track', d: way }), ...(up ? [svg('path', { class: 'level', d: way, pathLength: 100, 'stroke-dasharray': `${part * 100} 100` })] : []), svg('path', { class: 'ground', d: 'M2 84h196' }),
    svg('circle', { class: up ? 'orb' : 'orb down', cx: 100 + 85 * Math.cos(turn), cy: 84 - 76 * Math.sin(turn), r: up ? 9 : 5 }));
  const side = (ic, name, t) => el('span', null, {}, icon(ic), el('span', name), el('b', time(t)));
  return el('div', null, { class: 'sunpath' }, root, el('div', null, { class: 'ends' }, side('sunrise', 'זריחה', sunrise), side('sunset', 'שקיעה', sunset)));
}

function showMoment() {
  const { current: c, hourly, sun } = hero, h = hourly[picked ?? 0], ahead = picked > 0;
  const isDay = h ? Boolean(h.isDay) : true;
  let sky = skyOf(h?.code), stats;
  if (ahead) {
    $('when').textContent = `תחזית ל${when(h.t)}`;
    $('temp').textContent = deg(h.temperatureC);
    $('meta').replaceChildren(...(h.feelsC == null ? [] : [withIcon('span', 'temp', `מרגיש כמו ${deg(h.feelsC)}`)]));
    stats = [dial('umbrella', 'סיכוי לגשם', h.rainChance, '%', 100), dial('drop', 'כמות גשם', h.rainMm, 'מ"מ', 10, 1), dial('breeze', 'רוח', h.windKmh, 'קמ"ש', 80), dial('gust', 'משבי רוח', h.gustKmh, 'קמ"ש', 100), dial('humid', 'לחות', h.humidityPct, '%', 100)];
  } else {
    const raining = c?.rainRateMmH > 0, wind = c?.windKmh ?? 0, feels = c && feelsLike(c);
    // The station knows whether it rains here; the forecast only fills in the clouds.
    if (raining) sky = 'rain';
    else if (['rain', 'storm', 'snow'].includes(sky)) sky = 'cloud';
    $('when').textContent = 'עכשיו בביתר עילית';
    $('temp').textContent = c?.temperatureC == null ? '–' : `${num(c.temperatureC)}°`;
    $('meta').replaceChildren(...(c ? [...(feels === null ? [] : [withIcon('span', 'temp', `מרגיש כמו ${deg(feels)}`)]), withIcon('span', 'clock', `נמדד ב-${stamp(c.measuredAt)}`)] : [withIcon('span', 'info', 'עוד אין מדידה מהתחנה')]));
    $('skyWords').textContent = (raining && c.rainRateMmH >= 4 ? 'גשם חזק' : SKIES[sky]) + (wind >= 50 ? ', רוח חזקה' : wind >= 25 ? ', רוח ערה' : '');
    stats = [dial('drop', 'גשם היום', c?.rainTodayMm, 'מ"מ', 40, 1), c?.windDirDeg == null ? dial('breeze', 'רוח', c?.windKmh, 'קמ"ש', 80) : compass(c.windDirDeg, c.windKmh), dial('gust', 'משבי רוח', c?.windGustKmh, 'קמ"ש', 100), dial('humid', 'לחות', c?.humidityPct, '%', 100),
      dial('gauge', 'לחץ אוויר', c?.pressureHpa, 'hPa', 1050, 0, 980), dial('uv', 'קרינה', c?.uvIndex, '', 11, 1), sun && sunPath(sun)];
  }
  if (ahead) $('skyWords').textContent = SKIES[sky];
  $('skyIcon').replaceChildren(icon(!isDay && ['sun', 'part'].includes(sky) ? 'moon' : sky));
  $('drops').hidden = ahead ? !isWet(h) : !(c?.rainRateMmH > 0);
  const [top, bottom] = skyColors(h?.t ?? Date.now(), sky, isDay, sun);
  $('sky').style.setProperty('--sky1', top);
  $('sky').style.setProperty('--sky2', bottom);
  $('stats').replaceChildren(...stats.filter(Boolean));
  $('backNow').hidden = !ahead;
  $('hourPick').value = picked ?? 0;
  $('hourPick').setAttribute('aria-valuetext', ahead ? `${when(h.t)}, ${deg(h.temperatureC)}, ${SKIES[sky]}` : 'עכשיו');
  drawCurve();
}
// The next hours as one line, from now on the right. Bars below it are the chance of rain.
let spots = [];
function drawCurve() {
  const rows = hero.hourly.slice(0, HERO_HOURS), W = $('curve').clientWidth, H = 142, P = 22;
  if (rows.length < 3 || !W) return;
  const temps = rows.map((h) => h.temperatureC), lo = Math.min(...temps), hi = Math.max(...temps);
  const y = (v) => 40 + (1 - (v - lo) / Math.max(hi - lo, 1)) * 46;
  const ltr = document.dir === 'ltr';
  spots = rows.map((h, i) => { const x = P + (i * (W - 2 * P)) / (rows.length - 1); return ltr ? x : W - x; });
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' });
  const line = rows.map((h, i) => {
    if (!i) return `M${spots[0]} ${y(temps[0])}`;
    // Each bend looks at its neighbours, so the line flows without steps.
    const bend = (k) => (y(temps[Math.min(k + 1, temps.length - 1)]) - y(temps[Math.max(k - 1, 0)])) / 6, third = (spots[i] - spots[i - 1]) / 3;
    return `C${spots[i - 1] + third} ${y(temps[i - 1]) + bend(i - 1)} ${spots[i] - third} ${y(temps[i]) - bend(i)} ${spots[i]} ${y(temps[i])}`;
  }).join('');
  const step = (W - 2 * P) / (rows.length - 1), every = W < 520 ? 4 : 2;
  rows.forEach((h, i) => { if (h.rainChance >= 10) root.append(svg('rect', { class: 'chance', x: spots[i] - step * 0.32, width: step * 0.64, y: 120 - h.rainChance * 0.3, height: h.rainChance * 0.3, rx: 2 })); });
  root.append(svg('path', { class: 'under', d: `${line}L${spots.at(-1)} 120L${spots[0]} 120z` }), svg('path', { class: 'line', d: line }));
  rows.forEach((h, i) => { if (i % every === 0) root.append(svg('text', { x: spots[i], y: 138 }, i ? time(h.t) : 'עכשיו')); });
  const at = picked ?? 0;
  for (const i of new Set([temps.indexOf(hi), temps.indexOf(lo)])) if (Math.abs(i - at) > 1) root.append(svg('text', { class: 'peak', x: spots[i], y: y(temps[i]) - 10 }, deg(temps[i])));
  root.append(svg('path', { class: 'hair', d: `M${spots[at]} 26V120` }), svg('circle', { class: 'dot', cx: spots[at], cy: y(temps[at]), r: 7 }), svg('text', { class: 'peak', x: spots[at], y: 22 }, deg(temps[at])));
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
addEventListener('resize', () => { if (hero) drawCurve(); });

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
    const sky = skyOf(h.code), night = !h.isDay && ['sun', 'part'].includes(sky);
    return el('li', null, isWet(h) ? { class: 'wet' } : {}, el('small', i ? time(h.t) : 'עכשיו'), icon(night ? 'moon' : sky, SKIES[sky]), el('b', deg(h.temperatureC)), withIcon('small', 'umbrella', `${h.rainChance ?? 0}%`), ...(h.windKmh == null ? [] : [withIcon('small', 'breeze', num(h.windKmh, 0))]));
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

let ticker = 0;
function renderNews(news) {
  $('newsSection').hidden = !news.length;
  $('ticker').hidden = !news.length;
  $('news').replaceChildren(...news.slice(0, 5).map((n) => {
    const li = el('li', null, {}, icon('news'));
    if (n.body) li.append(el('details', null, {}, el('summary', n.title), el('p', n.body)));
    else li.append(el('b', n.title));
    li.append(withIcon('small', 'clock', ago(n.t)));
    return li;
  }));
  clearInterval(ticker);
  if (!news.length) return;
  let i = 0;
  const turn = () => { $('tick').textContent = news[i++ % Math.min(news.length, 5)].title; };
  turn();
  ticker = setInterval(turn, 6_000);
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
  const figure = el('figure'), caption = el('figcaption', null, {}, withIcon('b', def.icon, def.title)), readout = el('span');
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
  if (!arrived && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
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
$('options').append(...MENU.flatMap(([, links]) => links).filter(([href]) => !href.includes('#')).map(([href, name, ic]) => withIcon('a', ic, name, { href })));
load();
setInterval(load, 2 * 60_000);
