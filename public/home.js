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
  $(id).replaceChildren(...(text ? [icon(ic), id === 'headline' || id === 'say' ? el('span', text) : text] : []));
  if (id === 'say') $(id).classList.toggle('has', Boolean(text));
}
function renderHero({ current: c, hourly, message }) {
  const stale = !c || Date.now() - Date.parse(c.measuredAt) > STALE_MS;
  $('alert').hidden = !stale;
  $('alertText').textContent = c ? `אין כרגע עדכון מהתחנה. מוצגת המדידה האחרונה, מ-${stamp(c.measuredAt)}.` : 'עדיין לא התקבלו נתונים מהתחנה.';
  const day = hourly[0] ? Boolean(hourly[0].isDay) : true;
  const raining = c?.rainRateMmH > 0, wind = c?.windKmh ?? 0;
  let sky = skyOf(hourly[0]?.code);
  // The station knows whether it rains here; the forecast only fills in the clouds.
  if (raining) sky = 'rain';
  else if (['rain', 'storm', 'snow'].includes(sky)) sky = 'cloud';
  $('sky').dataset.sky = !day ? 'night' : ['sun', 'part'].includes(sky) ? 'clear' : 'grey';
  $('sky').dataset.clouds = { sun: 0, part: 1 }[sky] ?? 2;
  $('drops').hidden = !raining || stale;
  if (c) {
    const feels = feelsLike(c);
    $('temp').textContent = c.temperatureC === null ? '–' : `${num(c.temperatureC)}°`;
    // The dial runs from -5° on the left to 45° on the right.
    const t = c.temperatureC;
    $('needle').style.display = t === null ? 'none' : '';
    if (t !== null) $('needle').style.transform = `rotate(${(Math.max(-5, Math.min(45, t)) - 20) * 3.6}deg)`;
    $('dial').setAttribute('aria-label', t === null ? 'אין מדידת טמפרטורה' : `${num(t)} מעלות`);
    $('meta').textContent = `${feels === null ? '' : `מרגיש כמו ${deg(feels)}, `}נמדד ב-${stamp(c.measuredAt)}`;
  }
  else $('meta').textContent = 'עוד אין מדידה מהתחנה';
  const now = !day && ['sun', 'part'].includes(sky) ? 'moon' : sky;
  if (message) {
    fill('headline', now, message.title);
    fill('say', 'chat', message.text);
    fill('by', 'clock', ago(message.at));
  } else {
    const breeze = wind >= 50 ? ', רוח חזקה' : wind >= 25 ? ', רוח ערה' : '';
    fill('headline', now, c || hourly.length ? (raining && c.rainRateMmH >= 4 ? 'גשם חזק' : sky === 'sun' && !day ? 'שמיים בהירים' : SKIES[sky]) + breeze : 'אין נתונים כרגע');
    fill('say', 'umbrella', rainOutlook(raining, hourly));
    fill('by', 'user', '');
  }
  const stats = [
    ['drop', 'גשם היום', c?.rainTodayMm, (v) => `${num(v)} מ"מ`],
    ['breeze', c?.windDirDeg == null ? 'רוח' : `רוח ${dirName(c.windDirDeg)}`, c?.windKmh, (v) => `${num(v, 0)} קמ"ש`],
    ['gust', 'משבי רוח', c?.windGustKmh, (v) => `${num(v, 0)} קמ"ש`],
    ['humid', 'לחות', c?.humidityPct, (v) => `${num(v, 0)}%`],
    ['gauge', 'לחץ אוויר', c?.pressureHpa, (v) => num(v)],
  ];
  $('stats').replaceChildren(...stats.map(([ic, name, v, show]) => el('div', null, {}, icon(ic), el('span', name), el('b', v == null ? '–' : show(v)))));
}

// One row per day: date, sky, words, then the day and night temperatures.
function dayRow({ day, sky, max, min, main, small, cls, wet }) {
  const temp = (ic, label, v) => el('span', null, { class: 'deg' }, icon(ic, label), el('strong', deg(v)));
  return el('li', null, { class: cls }, el('div', null, { class: 'date' }, el('b', cls === 'today' ? 'היום' : weekday(day)), el('small', shortDate(noon(day)))), icon(sky, SKIES[sky]),
    el('div', null, { class: 'what' }, el('b', main), ...(small ? [wet ? withIcon('small', 'drop', small) : el('small', small)] : [])),
    temp('sun', 'ביום', max), temp('moon', 'בלילה', min));
}
function renderDays({ past, measuredToday, ahead, today }) {
  $('past').replaceChildren(...past.toReversed().map((d) => dayRow({ day: d.day, sky: d.rainMm >= 0.5 ? 'rain' : 'part', max: d.maxC, min: d.minC,
    main: d.rainMm >= 0.2 ? `ירדו ${num(d.rainMm)} מ"מ` : 'יבש', small: d.n < 48 ? 'נמדד חלק מהיום' : 'נמדד בתחנה', cls: 'past' })));
  $('days').replaceChildren(...ahead.map((d) => {
    const isToday = d.day === today;
    const rain = isToday && measuredToday?.rainMm >= 0.2 ? `${num(measuredToday.rainMm)} מ"מ עד עכשיו` : d.rainMm >= 0.5 ? `${num(d.rainMm, 0)} מ"מ` : '';
    const small = rain || (d.rainChance >= 10 ? `סיכוי לגשם ${d.rainChance}%` : '');
    return dayRow({ day: d.day, sky: d.icon, max: d.maxC, min: d.minC, main: d.text, small, wet: Boolean(small), cls: isToday ? 'today' : 'next' });
  }));
  $('pastBox').hidden = !past.length;
  $('daysSection').hidden = !past.length && !ahead.length;
}

function renderHourly(hourly) {
  const rows = hourly.slice(0, 24);
  $('hourlySection').hidden = !rows.length;
  $('hourly').replaceChildren(...rows.map((h, i) => {
    const sky = skyOf(h.code), night = !h.isDay && ['sun', 'part'].includes(sky);
    return el('li', null, isWet(h) ? { class: 'wet' } : {}, el('small', i ? time(h.t) : 'עכשיו'), icon(night ? 'moon' : sky, SKIES[sky]), el('b', deg(h.temperatureC)), withIcon('small', 'drop', `${h.rainChance ?? 0}%`));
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
  plot.append(svg('path', { d: path, fill: 'none', stroke: 'var(--series)', 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), hair, dot);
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
// On a phone the side menu is closed, so every page is also a large button here.
$('stationLink').href = STATION_URL;
$('options').append(...MENU.flatMap(([, links]) => links).filter(([href]) => !href.includes('#')).map(([href, name, ic]) => withIcon('a', ic, name, { href })));
load();
setInterval(load, 2 * 60_000);
