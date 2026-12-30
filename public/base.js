// Shared by every page: helpers, header, footer and the news pop-up.
const SITE = { name: 'ביתר WEATHER', slogan: 'לא צריך לנחש מה קורה בחוץ', about: 'ביתר WEATHER מביאה את השמיים אליכם, עם נתוני אמת מכל רגע ומכל שינוי במזג האוויר' };
// The public page of the station that measures the current weather.
const STATION_URL = 'https://www.weatherlink.com/';
// The menu: a few topics, each with an icon and its pages. The first page opens the topic, and the others are tabs at the top of the page.
const MENU = [
  ['עכשיו', 'now', [['/', 'עכשיו']]],
  ['מכ"ם וגשם', 'radar', [['/radar', 'מכ"ם ולוויין'], ['/rain', 'גשם'], ['/snow', 'שלג']]],
  ['ארכיון ושיאים', 'calendar', [['/archive', 'ארכיון'], ['/climate', 'ממוצעים ושיאים'], ['/reports', 'דוחות חודשיים'], ['/warming', 'התחממות']]],
  ['הארץ והעולם', 'globe', [['/cities', 'הארץ והעולם']]],
  ['חדשות', 'news', [['/news', 'חדשות']]],
  ['תמונות', 'camera', [['/photos', 'תמונות']]],
  ['פורום', 'chat', [['/forum', 'פורום'], ['/votes', 'תחזיות אהובות'], ['/join', 'הרשמה וכניסה']]],
  ['מידע ועזרה', 'info', [['/tips', 'טיפים ומיתוסים'], ['/blessings', 'ברכות ותפילות'], ['/alerts', 'התראות לטלפון'], ['/contact', 'צרו קשר'], ['/about', 'אודות'], ['/accessibility', 'הצהרת נגישות']]],
];
// What the manager can add: name and icon of each kind.
const ITEM_KINDS = { live: ['שידור חי', 'camera'], video: ['סרטונים', 'eye'], route: ['מסלולי ריצה', 'run'], faq: ['שאלות ותשובות', 'question'], social: ['רשתות חברתיות', 'globe'] };
const HOUR = 3_600_000;
const TZ = 'Asia/Jerusalem';
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage is off */ } } };
const $ = (id) => document.getElementById(id);
// The site is written in Hebrew. Visitors who chose English get en.js, which translates every page as it is built. The manager's area is always Hebrew.
const wantedLang = new URLSearchParams(location.search).get('lang');
if (wantedLang === 'en' || wantedLang === 'he') store.set('lang', wantedLang);
const ENGLISH = store.get('lang') === 'en' && !location.pathname.startsWith('/admin');
if (ENGLISH) {
  const root = document.documentElement, show = () => { root.style.visibility = ''; };
  root.lang = 'en';
  root.dir = 'ltr';
  // Nothing shows until the words are ready, so the page does not flicker from Hebrew to English.
  root.style.visibility = 'hidden';
  const script = document.createElement('script');
  script.src = '/en.js';
  script.addEventListener('load', show);
  script.addEventListener('error', show);
  document.head.append(script);
}
const fmt = (options) => { const f = new Intl.DateTimeFormat(ENGLISH ? 'en-GB' : 'he-IL', { timeZone: TZ, ...options }); return (t) => f.format(new Date(t)); };
const time = fmt({ hour: '2-digit', minute: '2-digit' });
const shortDate = fmt({ day: 'numeric', month: 'numeric' });
const longWeekday = fmt({ weekday: 'long' });
const hebrewDate = fmt({ calendar: 'hebrew', day: 'numeric', month: 'long' });
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKey = (t) => dayFmt.format(new Date(t));
const noon = (day) => Date.parse(`${day}T10:00:00Z`);
const weekday = (day) => longWeekday(noon(day)).replace('יום ', '');
const stamp = (t) => `${shortDate(t)} ${time(t)}`;
const num = (v, digits = 1) => (v === null || v === undefined ? '–' : v.toFixed(digits));
const deg = (v) => (v === null || v === undefined ? '–' : `${Math.round(v)}°`);
// Keeps Latin units such as °C in order inside right-to-left text.
const isolate = (s) => (/[א-ת]/.test(s) ? s : `\u2066${s}\u2069`);
const range = (max, min) => `\u2066${deg(max)} / ${deg(min)}\u2069`;
function ago(t) {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 2) return 'עכשיו';
  if (m < 60) return `לפני ${m} דקות`;
  if (dayKey(t) === dayKey(Date.now())) return `היום, ${time(t)}`;
  return stamp(t);
}

const SKIES = { sun: 'בהיר', part: 'מעונן חלקית', cloud: 'מעונן', rain: 'גשם', storm: 'סופת רעמים', snow: 'שלג', fog: 'ערפל', wind: 'רוחות חזקות', dust: 'אובך' };
// WMO weather codes, as Open-Meteo reports them.
function skyOf(code) {
  if (code === null || code === undefined) return 'part';
  if (code === 0) return 'sun';
  if (code <= 2) return 'part';
  if (code === 3) return 'cloud';
  if (code <= 48) return 'fog';
  if (code <= 67) return 'rain';
  if (code <= 77) return 'snow';
  if (code <= 82) return 'rain';
  if (code <= 86) return 'snow';
  return 'storm';
}

function el(tag, text, attrs = {}, ...children) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}
function svg(tag, attrs, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}
// Every icon has the color of its subject: water is blue, wind is teal, the sun is amber. The shades are in style.css.
const HUE = Object.fromEntries(Object.entries({
  water: 'drop humid umbrella radar snowman frost globe', wind: 'breeze gust plant window cool satellite', sunny: 'bulb now sunrise sunset uv stars trophy camera picnic lock',
  heat: 'temp heater fire warm heart bell coat jacket news', leaf: 'ok up hike run bike swing calendar book', plum: 'chat clock gauge trend chart user page question laundry car info',
}).flatMap(([hue, names]) => names.split(' ').map((name) => [name, hue])));
function icon(name, label) {
  const root = svg('svg', label ? { class: 'ic', role: 'img', 'aria-label': label } : { class: 'ic', 'aria-hidden': 'true' });
  root.append(svg('use', { href: `#i-${name}` }));
  if (HUE[name]) root.style.color = `var(--${HUE[name]})`;
  return root;
}

// Icon first, then the text. In HTML the same is written as data-ic="name".
const withIcon = (tag, name, text, attrs = {}) => el(tag, null, attrs, icon(name), text);
addEventListener('DOMContentLoaded', () => document.querySelectorAll('[data-ic]').forEach((node) => node.prepend(icon(node.dataset.ic))));

async function api(path, body) {
  let res, data;
  try {
    res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    data = await res.json();
  } catch {
    throw new Error('אין חיבור לשרת. כדאי לנסות שוב בעוד רגע.');
  }
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'משהו השתבש.'), { status: res.status });
  return data;
}

// Standard formulas: wind chill (Environment Canada) up to 10°C, heat index (NWS) from 27°C.
function feelsLike({ temperatureC: t, humidityPct: h, windKmh: w }) {
  if (t === null) return null;
  if (t <= 10 && w > 4.8) return 13.12 + 0.6215 * t + (0.3965 * t - 11.37) * w ** 0.16;
  if (t >= 27 && h >= 40) {
    const f = t * 1.8 + 32;
    const hi = -42.379 + 2.04901523 * f + 10.14333127 * h - 0.22475541 * f * h - 0.00683783 * f * f
      - 0.05481717 * h * h + 0.00122874 * f * f * h + 0.00085282 * f * h * h - 0.00000199 * f * f * h * h;
    return (hi - 32) / 1.8;
  }
  return t;
}
function clothing(f) {
  if (f < 8) return 'מעיל חם, צעיף וכובע';
  if (f < 14) return 'מעיל';
  if (f < 19) return 'סוודר או ז׳קט קל';
  if (f < 24) return 'שרוול ארוך דק';
  return 'שרוול קצר';
}

// ---------- Header, footer, pop-up ----------

(function shell() {
  const here = location.pathname.replace(/\.html$/, '');
  const link = ([href, name, ic]) => withIcon('a', ic, name, here === href ? { href, 'aria-current': 'page' } : { href });
  // The logo stands by itself at the top of every page. The menu is at the side; a phone has a short bar at the bottom instead.
  const brand = el('a', null, { class: 'brand', href: '/', 'aria-label': `${SITE.name}, דף הבית` }, icon('logo'), el('b', SITE.name));
  // The topics are always at the side on a computer and a tablet, and in a drawer on a phone. The menu folds to icons only.
  const topic = MENU.find(([, , pages]) => pages.some(([href]) => href === here));
  const list = el('nav', null, { 'aria-label': 'תפריט' }, ...MENU.map((t) => withIcon('a', t[1], t[0], { href: t[2][0][0], ...(t === topic && { 'aria-current': here === t[2][0][0] ? 'page' : 'true' }) })));
  const side = el('aside', null, { class: 'sidebar', id: 'sidebar' }, list);
  // The pages of this topic, in one line at the top.
  const page = ([href, name]) => el('a', name, `${here}${location.search}` === href || here === href ? { href, 'aria-current': 'page' } : { href });
  const around = el('nav', null, { class: 'around wrap', 'aria-label': topic?.[0] ?? '' }, ...(topic?.[2].length > 1 ? topic[2].map(page) : []));
  // Pages that the manager wrote join the last topic by themselves.
  if (here === '/page' || topic === MENU.at(-1)) api('/api/pages').then((pages) => around.append(...pages.map(({ id, title }) => page([`/page?id=${id}`, title])))).catch(() => {});
  // The manager's own content gets a place in the menu once there is any, and the social links go to the bottom of the page.
  api('/api/items').then((items) => {
    if (items.some((i) => i.kind !== 'social')) list.lastChild.before(withIcon('a', 'eye', 'לראות ולקרוא', here === '/more' ? { href: '/more', 'aria-current': 'page' } : { href: '/more' }));
    const social = items.filter((i) => i.kind === 'social');
    if (social.length) document.querySelector('footer .wrap')?.append(el('p', null, { class: 'social' }, ...social.map((i) => withIcon('a', 'globe', i.title, { href: i.url, rel: 'noopener' }))));
  }).catch(() => {});
  const toggle = withIcon('button', 'menu', 'תפריט', { type: 'button', 'aria-controls': 'sidebar', 'aria-expanded': 'false' });
  const shade = el('div', null, { class: 'shade' });
  const root = document.documentElement, fold = withIcon('button', 'menu', 'סגירת התפריט', { type: 'button', class: 'fold' });
  const folding = (on) => { root.classList.toggle('folded', on); fold.setAttribute('aria-expanded', !on); fold.setAttribute('aria-label', on ? 'פתיחת התפריט' : 'סגירת התפריט'); fold.title = on ? 'פתיחת התפריט' : ''; };
  let folded = innerWidth < 1100;
  folded = (store.get('folded') ?? (folded ? '1' : '0')) === '1';
  fold.addEventListener('click', () => {
    // It glides only when the visitor opens or folds it, never while the page loads.
    root.classList.add('gliding');
    setTimeout(() => root.classList.remove('gliding'), 400);
    folding(!root.classList.contains('folded'));
    store.set('folded', root.classList.contains('folded') ? '1' : '0');
  });
  side.prepend(fold);
  // Folded, each icon tells its name when the mouse rests on it.
  side.addEventListener('mouseover', (e) => { const a = e.target.closest('a'); if (a) a.title = root.classList.contains('folded') ? a.textContent : ''; });
  const open = (on) => {
    document.body.classList.toggle('menu-open', on);
    toggle.setAttribute('aria-expanded', on);
    // While the drawer covers the page, the keyboard and the screen reader stay in it.
    for (const part of document.querySelectorAll('.head, .sky, main, footer, .around')) part.inert = on;
    if (on) side.querySelector('nav a').focus();
  };
  toggle.addEventListener('click', () => open(!document.body.classList.contains('menu-open')));
  shade.addEventListener('click', () => { open(false); toggle.focus(); });
  side.addEventListener('click', (e) => { if (e.target.closest('a')) open(false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { open(false); toggle.focus(); } });
  const [home, ...tabs] = [['/', 'עכשיו', 'now'], ['/archive', 'ארכיון', 'calendar'], ['/photos', 'תמונות', 'camera'], ['/forum', 'פורום', 'chat']].map(link);
  // The manager's area looks different from the site, and each one has a clear way to the other.
  const managing = here === '/admin';
  document.documentElement.classList.toggle('managing', managing);
  // On the home page the top bar lies on the sky, and becomes solid once the page moves.
  if (here === '/' || here === '/index') {
    document.documentElement.classList.add('home');
    const scrolled = () => document.documentElement.classList.toggle('scrolled', scrollY > 40);
    addEventListener('scroll', scrolled, { passive: true });
    scrolled();
  }
  let manager = false;
  try { manager = localStorage.getItem('manager') === '1'; } catch { /* storage is off */ }
  if (managing) {
    $('header').append(brand, withIcon('strong', 'lock', 'אזור הניהול', { class: 'zone' }), withIcon('a', 'home', 'חזרה לאתר', { class: 'btn cross', href: '/' }));
    document.title = `${document.title} | ${SITE.name}`;
    return;
  }
  const language = withIcon('button', 'globe', ENGLISH ? 'עברית' : 'English', { type: 'button', class: 'language', lang: ENGLISH ? 'he' : 'en' });
  language.addEventListener('click', () => {
    store.set('lang', ENGLISH ? 'he' : 'en');
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    if (url.href === location.href) location.reload(); else location.replace(url);
  });
  $('header').append(brand, el('p', SITE.slogan, { class: 'motto' }), withIcon('p', 'calendar', `${longWeekday(Date.now())}, ${hebrewDate(Date.now())}`, { class: 'date' }), language, el('nav', null, { 'aria-label': 'ראשי' }, toggle, home, ...tabs));
  root.classList.add('sided');
  folding(folded);
  document.body.append(side, shade, ...(here === '/' || here === '/admin' ? [] : [around]));
  document.title = document.title ? `${document.title} | ${SITE.name}` : SITE.name;
  // The way in for the manager is always here, but faint on purpose. The password is the real guard.
  addEventListener('DOMContentLoaded', () => {
    document.body.append(el('footer', null, {}, el('div', null, { class: 'wrap' },
      withIcon('span', 'station', `${SITE.slogan} – ${SITE.about}`), withIcon('a', 'access', 'הצהרת נגישות', { href: '/accessibility', class: 'statement' }), el('a', null, { href: '/admin', class: 'manage', 'aria-label': 'ניהול האתר', title: 'ניהול האתר' }, ...(manager ? ['ניהול'] : []), icon('lock')))));
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();

// News marked "pop" appears by itself: shortly after arriving, then every few minutes. A closed item stays closed.
const popups = (() => {
  // `pop` is 1, or the moment the manager asked to pop the item again. Then it returns also to those who closed it.
  const since = (n) => Math.max(n.t, n.pop), keyOf = (n) => (n.pop > 1 ? `${n.id}:${n.pop}` : n.id);
  let items = [], next = 0, started = false;
  let closed = [];
  try { closed = JSON.parse(localStorage.getItem('closedNews')) ?? []; } catch { /* storage is off */ }
  function show() {
    document.querySelector('.pop')?.remove();
    const open = items.filter((n) => !closed.includes(keyOf(n)));
    if (!open.length) return;
    const item = open[next++ % open.length];
    const close = withIcon('button', 'close', 'סגירה', { type: 'button' });
    const box = el('aside', null, { class: 'pop', role: 'status' }, withIcon('b', 'news', item.title), ...(item.body ? [el('p', item.body)] : []), close);
    close.addEventListener('click', () => {
      closed = [...closed, keyOf(item)].slice(-50);
      try { localStorage.setItem('closedNews', JSON.stringify(closed)); } catch { /* storage is off */ }
      box.remove();
    });
    document.body.append(box);
    // It leaves by itself, but not while someone is reading it, and never when motion is stopped.
    const leave = () => { if (document.documentElement.classList.contains('calm') || box.matches(':hover, :focus-within')) setTimeout(leave, 5_000); else box.remove(); };
    setTimeout(leave, 20_000);
  }
  return (news) => {
    items = news.filter((n) => n.pop && Date.now() - since(n) < 72 * HOUR);
    if (started) return;
    started = true;
    setTimeout(show, 6_000);
    setInterval(show, 4 * 60_000);
  };
})();
