// Home page sections beyond the basics: what matters now, good times, day details, votes, the month and the season.
const CLOTHES = [[8, 'coat', 'קור של מעיל חם'], [14, 'jacket', 'קריר, כדאי מעיל'], [19, 'sweater', 'סוודר יספיק'], [24, 'longsleeve', 'שרוול ארוך דק'], [99, 'tshirt', 'חם, שרוול קצר']];
const wear = (feels) => CLOTHES.find(([below]) => feels < below);
const wearIcon = (feels) => (feels == null ? null : icon(wear(feels)[1], wear(feels)[2]));
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage is off */ } } };

function voteButtons(kind, k, votes, label) {
  const box = el('div', null, { class: 'votes', role: 'group', 'aria-label': label });
  const key = `vote:${kind}:${k}`;
  const draw = ({ up, down }) => {
    const mine = Number(store.get(key));
    box.replaceChildren(...[[1, 'up', 'אהבתי', up], [-1, 'down', 'לא אהבתי', down]].map(([v, ic, name, n]) => {
      const b = el('button', null, { type: 'button', 'aria-pressed': mine === v, 'aria-label': `${name}, ${n}` }, icon(ic), el('span', n || ''));
      b.addEventListener('click', async () => {
        b.disabled = true;
        try { const now = await api('/api/vote', { kind, k, v }); store.set(key, v); draw(now); } catch { b.disabled = false; }
      });
      return b;
    }));
  };
  draw(votes);
  return box;
}

function renderWear(c, votes, today, stale) {
  const feels = c && !stale ? feelsLike(c) : null;
  $('wear').hidden = feels === null;
  if (feels === null) return;
  const [, , words] = wear(feels);
  $('wear').replaceChildren(wearIcon(feels), el('b', words + (c.rainRateMmH > 0 ? ', ומטרייה' : '')), voteButtons('wear', today, votes, 'ההמלצה מתאימה?'));
}

function renderMatters(c, month, today) {
  const lines = [];
  if (c) {
    const s = month.season, rain = [];
    if (c.rainRateMmH > 0) rain.push(`יורד גשם, ${num(c.rainRateMmH)} מ"מ לשעה`);
    if (c.rainTodayMm >= 0.2) rain.push(`${num(c.rainTodayMm)} מ"מ מחצות`);
    if (s.first && s.first <= s.start) { if (s.rainMm >= 1) rain.push(`${num(s.rainMm, 0)} מ"מ מתחילת העונה`); }
    else if (c.rainMonthMm >= 1) rain.push(`${num(c.rainMonthMm, 0)} מ"מ מתחילת החודש`);
    if (rain.length) lines.push(['drop', rain.join(', '), '/rain']);
    const feels = feelsLike(c), gap = feels === null ? 0 : feels - c.temperatureC;
    const air = [];
    if (c.humidityPct != null) air.push(c.humidityPct >= 80 ? 'לחות גבוהה' : c.humidityPct <= 30 ? 'אוויר יבש' : 'לחות נוחה');
    if (gap <= -1) air.push('הרוח מוסיפה לקור');
    else if (gap >= 1) air.push('הלחות מוסיפה לחום');
    if (air.length) lines.push(['breeze', air.join(', '), '/climate']);
  }
  const m = month.measured;
  if (m?.n >= 5) {
    const diff = (m.maxC + m.minC - month.normal.maxC - month.normal.minC) / 2;
    lines.push(['temp', Math.abs(diff) < 0.5 ? 'החודש קרוב לממוצע של העונה' : `החודש ${diff > 0 ? 'חם' : 'קר'} מהממוצע בירושלים ב-${num(Math.abs(diff))}°`, '/climate']);
  }
  $('mattersSection').hidden = !lines.length;
  $('matters').replaceChildren(...lines.map(([ic, words, href]) => el('li', null, {}, icon(ic), el('a', words, { href }))));
}

// Each activity: icon, name, and whether the coming hours suit it.
const ACTIVITIES = [
  ['laundry', 'כביסה בחוץ', (n) => n.day && n.dry(4) && n.humid < 85],
  ['car', 'שטיפת רכב', (n) => n.dry(24)],
  ['hike', 'טיול', (n) => n.day && n.dry(2) && n.feels >= 7 && n.feels <= 29 && n.gust < 50],
  ['run', 'ריצה', (n) => n.dry(1) && n.feels >= 4 && n.feels <= 24 && n.gust < 50],
  ['bike', 'אופניים', (n) => n.day && n.dry(2) && n.feels >= 9 && n.feels <= 28 && n.gust < 35],
  ['swing', 'גן משחקים', (n) => n.day && n.dry(1) && n.feels >= 11 && n.feels <= 30],
  ['picnic', 'פיקניק', (n) => n.day && n.dry(3) && n.feels >= 16 && n.feels <= 29 && n.gust < 30],
  ['fire', 'מנגל', (n) => n.dry(2) && n.feels >= 13 && n.gust < 25],
  ['window', 'חלון פתוח', (n) => n.dry(1) && n.feels >= 17 && n.feels <= 26 && n.gust < 40],
  ['heater', 'חימום', (n) => n.feels < 14],
  ['cool', 'מזגן', (n) => n.feels >= 28],
  ['stars', 'צפייה בכוכבים', (n) => !n.day && n.clear && n.dry(1)],
];
function renderTimes(c, hourly, stale) {
  const h = hourly[0];
  $('timesSection').hidden = !h;
  if (!h) return;
  const feels = c && !stale ? feelsLike(c) : h.feelsC, raining = !stale && c?.rainRateMmH > 0;
  const now = { feels, day: Boolean(h.isDay), clear: ['sun', 'part'].includes(skyOf(h.code)), gust: Math.max(h.gustKmh ?? 0, stale ? 0 : c?.windGustKmh ?? 0), humid: (stale ? null : c?.humidityPct) ?? h.humidityPct ?? 50,
    dry: (n) => !raining && hourly.slice(0, n).every((x) => (x.rainChance ?? 0) < 35 && (x.rainMm ?? 0) < 0.1) };
  const good = ACTIVITIES.filter(([, , fits]) => fits(now)), bad = ACTIVITIES.filter((a) => !good.includes(a));
  for (const [id, list] of [['good', good], ['bad', bad]]) $(id).replaceChildren(...(list.length ? list : [['close', 'כרגע אין']]).map(([ic, name]) => withIcon('li', ic, name)));
}

const TABS = {
  temp: ['temp', 'טמפרטורה', (h) => el('b', deg(h.temperatureC))],
  humid: ['humid', 'לחות', (h) => el('b', h.humidityPct == null ? '–' : `${Math.round(h.humidityPct)}%`)],
  wear: ['coat', 'לבוש', (h) => wearIcon(h.feelsC) ?? el('b', '–')],
  rain: ['drop', 'סיכוי לגשם', (h) => el('b', `${h.rainChance ?? 0}%`)],
  wind: ['breeze', 'רוח', (h) => el('b', num(h.windKmh, 0))],
};
let tab = 'temp', hourRows = [];
function drawTab() {
  [...$('hourly').children].forEach((li, i) => {
    if (!hourRows[i]) return;
    const old = li.querySelector('.val') ?? li.querySelector('b');
    const node = TABS[tab][2](hourRows[i]);
    node.classList.add('val');
    old?.replaceWith(node);
  });
}
function renderTabs(hourly) {
  hourRows = hourly;
  if (!$('tabs').children.length) $('tabs').append(...Object.entries(TABS).map(([k, [ic, name]]) => {
    const b = withIcon('button', ic, name, { type: 'button', 'aria-pressed': k === tab });
    b.addEventListener('click', () => {
      tab = k;
      [...$('tabs').children].forEach((x) => x.setAttribute('aria-pressed', x === b));
      drawTab();
    });
    return b;
  }));
  drawTab();
}

const PART_NAMES = [['morning', 'בוקר'], ['noon', 'צהריים'], ['night', 'לילה']];
const openDays = new Set();
function renderDayDetails(ahead) {
  [...$('days').children].forEach((li, i) => {
    const d = ahead[i];
    if (!d) return;
    const facts = [['sunrise', 'זריחה', d.sunrise && time(d.sunrise)], ['sunset', 'שקיעה', d.sunset && time(d.sunset)],
      ['eye', 'ראות', d.visibilityM && `${Math.round(d.visibilityM / 1000)} ק"מ`], ['uv', 'קרינה', d.uvMax != null && num(d.uvMax, 0)]].filter(([, , v]) => v);
    const parts = PART_NAMES.filter(([k]) => d.parts?.[k]).map(([k, name]) => {
      const p = d.parts[k];
      return el('span', null, {}, withIcon('small', { morning: 'sunrise', noon: 'sun', night: 'moon' }[k], name), wearIcon(p.feelsC ?? p.tempC), el('b', deg(p.tempC)));
    });
    const box = el('details', null, openDays.has(d.day) ? { class: 'more', open: '' } : { class: 'more' }, el('summary', 'בוקר, צהריים ולילה'),
      el('div', null, { class: 'parts' }, ...parts), el('div', null, { class: 'dayFacts' }, ...facts.map(([ic, name, v]) => withIcon('span', ic, `${name} ${v}`))), voteButtons('day', d.day, d.votes, 'מה דעתך על התחזית?'));
    box.addEventListener('toggle', () => (box.open ? openDays.add(d.day) : openDays.delete(d.day)));
    // The day at a glance: what to wear, radiation, sunrise and sunset.
    const noon = d.parts?.noon, dress = wearIcon(noon?.feelsC ?? noon?.tempC ?? d.maxC);
    li.querySelector('.what').after(el('div', null, { class: 'mini' }, ...(dress ? [el('span', null, {}, dress)] : []), ...facts.filter(([ic]) => ic !== 'eye').map(([ic, name, v]) => el('span', null, {}, icon(ic, name), v))));
    li.append(box);
  });
}

function renderMonth({ month, normal, measured, high, low }, current) {
  const enough = measured?.n >= 5, rain = current?.rainMonthMm ?? measured?.rainMm;
  const name = fmt({ month: 'long' })(noon(`${month}-15`));
  const card = (ic, title, ...rows) => el('div', null, {}, withIcon('dt', ic, title), ...rows.map((r, i) => withIcon('dd', (ic === 'trophy' ? ['sun', 'frost'] : ['sun', 'moon', 'drop'])[i], r)));
  const dated = (r) => `${num(r.v)}° (${shortDate(noon(r.day))}.${r.day.slice(2, 4)})`;
  $('monthTitle').lastChild.data = `${name} אצלנו`;
  $('month').replaceChildren(
    card('chart', 'ממוצע רב־שנתי, ירושלים', `ביום ${num(normal.maxC)}°`, `בלילה ${num(normal.minC)}°`, `גשם ${num(normal.rainMm, 0)} מ"מ`),
    // The station counts the month's rain by itself; day and night averages and records need some days kept here.
    ...(enough ? [card('station', 'החודש עד עכשיו', `ביום ${num(measured.maxC)}°`, `בלילה ${num(measured.minC)}°`, `גשם ${num(rain, 0)} מ"מ`)]
      : rain != null ? [el('div', null, {}, withIcon('dt', 'station', 'החודש עד עכשיו'), withIcon('dd', 'drop', `גשם ${num(rain, 0)} מ"מ`))] : []),
    ...(enough && high && low ? [card('trophy', 'שיאים בתחנה', `הכי חם ${dated(high)}`, `הכי קר ${dated(low)}`)] : []));
}

const SEASON_WORDS = [['winter', 'חורף', 'גשם על החלון, תה חם ביד, ואחד בבית שכבר שואל אם יירד שלג.'], ['spring', 'אביב', 'הגבעות ירוקות, השמש נעימה, והמעיל עדיין על הקולב, ליתר ביטחון.'],
  ['summer', 'קיץ', 'ימים ארוכים ויבשים. בערב מגיעה הרוח מההרים, וכולם יוצאים למרפסת.'], ['autumn', 'סתיו', 'עננים ראשונים, רוח של ערב, ומחכים ליורה.']];
function renderSeason(today) {
  // The hand points straight up in mid-January and goes once around in a year.
  const angle = ((Date.parse(today) - Date.parse(`${today.slice(0, 4)}-01-15`)) / 86_400_000 / 365.25) * 360;
  const at = Math.floor((((angle + 45) % 360) + 360) % 360 / 90), [, name, words] = SEASON_WORDS[at];
  const point = (deg, r) => { const a = ((deg - 90) * Math.PI) / 180; return `${(100 + r * Math.cos(a)).toFixed(1)} ${(100 + r * Math.sin(a)).toFixed(1)}`; };
  const dial = svg('svg', { viewBox: '0 0 200 200', role: 'img', 'aria-label': `שעון עונות: ${name}` });
  ['#9bd8ff', '#bfe8b0', '#ffe28a', '#f3c39b'].forEach((color, i) => {
    dial.append(svg('path', { d: `M${point(i * 90 - 45, 92)}A92 92 0 0 1 ${point(i * 90 + 45, 92)}L${point(i * 90 + 45, 60)}A60 60 0 0 0 ${point(i * 90 - 45, 60)}z`, fill: color, stroke: '#fff', 'stroke-width': 3 }));
    const [x, y] = point(i * 90, 76).split(' ');
    dial.append(svg('text', { x, y: Number(y) + 5, 'text-anchor': 'middle' }, SEASON_WORDS[i][1]));
  });
  dial.append(svg('path', { d: `M100 100L${point(angle, 54)}`, stroke: 'var(--ink)', 'stroke-width': 6, 'stroke-linecap': 'round' }), svg('circle', { cx: 100, cy: 100, r: 9, fill: 'var(--sun)', stroke: 'var(--ink)', 'stroke-width': 4 }));
  $('season').replaceChildren(dial, el('b', name), el('p', words));
}

// The visitor picks what comes first; the choice stays in this browser.
const FIRST = { now: ['now', 'מה קורה עכשיו', null], hourly: ['clock', 'תחזית שעתית', 'hourlySection'], days: ['calendar', 'תחזית יומית', 'daysSection'] };
function arrange(choice) {
  document.body.dataset.first = choice;
  const id = FIRST[choice][2], main = document.querySelector('main'), slot = $('firstSlot');
  for (const [k, home] of Object.entries(homes)) if ($(k).parentNode === slot) home.after($(k));
  if (id) slot.append($(id));
  slot.hidden = !id;
  main.prepend(slot);
}
const homes = {};
(function layout() {
  for (const id of ['hourlySection', 'daysSection']) { homes[id] = document.createComment(id); $(id).before(homes[id]); }
  let choice = store.get('first');
  if (!Object.hasOwn(FIRST, choice ?? '')) choice = 'now';
  $('arrange').append(...Object.entries(FIRST).map(([k, [ic, name]]) => {
    const b = withIcon('button', ic, name, { type: 'button', 'aria-pressed': k === choice });
    b.addEventListener('click', () => {
      [...$('arrange').children].forEach((x) => x.setAttribute('aria-pressed', x === b));
      store.set('first', k);
      arrange(k);
      scrollTo({ top: 0, behavior: 'smooth' });
    });
    return b;
  }));
  arrange(choice);
})();

// Pictures beside the news, a link to older news, and the picture of the day. Safe to run on every refresh.
function renderPictures({ news, photoOfDay: p, today }) {
  [...$('news').children].forEach((li, i) => {
    if (news[i]?.photo) li.append(el('img', null, { src: `/photo/${news[i].photo}`, alt: '', loading: 'lazy' }));
  });
  if (!$('allNews')) $('newsSection').append(withIcon('a', 'news', 'לכל החדשות', { class: 'btn', id: 'allNews', href: '/news' }));
  $('photoDay')?.remove();
  if (p) $('photosSection').before(el('section', null, { id: 'photoDay' }, withIcon('h2', 'camera', p.day === today ? 'תמונת היום' : 'התמונה הנבחרת'),
    el('div', null, { class: 'photos one' }, el('figure', null, {}, el('a', null, { href: `/photo/${p.id}` }, el('img', null, { src: `/photo/${p.id}`, alt: p.caption, loading: 'lazy' })), withIcon('figcaption', 'camera', p.caption)))));
}

function extras(data) {
  const stale = !data.current || Date.now() - Date.parse(data.current.measuredAt) > 45 * 60_000;
  renderWear(data.current, data.wearVotes, data.today, stale);
  renderMatters(stale ? null : data.current, data.month, data.today);
  renderTimes(data.current, data.hourly, stale);
  renderTabs(data.hourly);
  renderDayDetails(data.ahead);
  renderMonth(data.month, data.current);
  renderSeason(data.today);
  renderPictures(data);
}
