// The whole site logic. It runs unchanged on Cloudflare (worker.mjs, D1) and on a computer (server.mjs, SQLite).
import { Buffer } from 'node:buffer';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { fetchForecast } from './forecast.mjs';
import { DEFAULTS, channelsReady, compose, dueNow, send } from './notify.mjs';
import { createClient, toMetric } from './weatherlink.mjs';

const HOUR = 3_600_000;
const FORECAST_EVERY = 0.5 * HOUR;
const FORECAST_MAX_AGE = 6 * HOUR;
const SESSION_MS = 30 * 24 * HOUR;
const COOKIE = 'admin';
export const MIN_PASSWORD = 12;
export const MAX_PHOTO_BYTES = 700_000;
const MAX_BODY = 1_000_000;
export const ICONS = new Set(['sun', 'part', 'cloud', 'rain', 'storm', 'snow', 'fog', 'wind', 'dust']);
// Hours shown in a chart, and whether to keep only one point an hour.
const RANGES = { 24: false, 168: false, 720: true };

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS readings (t INTEGER PRIMARY KEY, day TEXT NOT NULL, data TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS readings_day ON readings (day)',
  'CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, minC REAL, maxC REAL, gustKmh REAL, rainMm REAL, first INTEGER, n INTEGER)',
  'CREATE TABLE IF NOT EXISTS forecasts (day TEXT PRIMARY KEY, minC REAL, maxC REAL, icon TEXT NOT NULL, text TEXT NOT NULL, t INTEGER NOT NULL)',
  // Single values that the forecaster changed: k is day:YYYY-MM-DD or hour:<ms>, data holds only the changed fields.
  'CREATE TABLE IF NOT EXISTS edits (k TEXT PRIMARY KEY, data TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS pages (id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, data TEXT, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS news (id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, pop INTEGER NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS photos (id INTEGER PRIMARY KEY, caption TEXT NOT NULL, data TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY, parent INTEGER, name TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, ok INTEGER NOT NULL, who TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS posts_list ON posts (ok, parent, t)',
  'CREATE INDEX IF NOT EXISTS posts_who ON posts (who, t)',
  'CREATE TABLE IF NOT EXISTS attempts (who TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS attempts_who ON attempts (who, t)',
];
const ready = new WeakMap();
export function ensureSchema(db) {
  if (!ready.has(db)) {
    const work = db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    ready.set(db, work);
    work.catch(() => ready.delete(db));
  }
  return ready.get(db);
}

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayOf = (t) => dayFormat.format(new Date(t));
const addDays = (day, n) => new Date(Date.parse(day) + n * 24 * HOUR).toISOString().slice(0, 10);

const putKv = (db, k, v, now) => db.prepare('INSERT OR REPLACE INTO kv (k, v, t) VALUES (?, ?, ?)').bind(k, JSON.stringify(v), now).run();
async function getKv(db, ...keys) {
  const { results } = await db.prepare(`SELECT k, v, t FROM kv WHERE k IN (${keys.map(() => '?').join(',')})`).bind(...keys).all();
  return Object.fromEntries(results.map((r) => [r.k, { value: JSON.parse(r.v), t: r.t }]));
}

// ---------- Collecting ----------

const j = (name) => `json_extract(data, '$.${name}')`;
const POINT = `json_object('measuredAt', ${j('measuredAt')}, ${['temperatureC', 'humidityPct', 'windKmh', 'windGustKmh', 'pressureHpa', 'rainTodayMm']
  .map((f) => `'${f}', ${j(f)}`).join(', ')})`;

export async function saveReading(db, reading) {
  const t = Date.parse(reading.measuredAt);
  const day = dayOf(t);
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO readings (t, day, data) VALUES (?, ?, ?)').bind(t, day, JSON.stringify(reading)),
    // Rain is the day's last total, not its maximum: just after midnight a station can still report yesterday's.
    db.prepare(`INSERT OR REPLACE INTO days (day, minC, maxC, gustKmh, rainMm, first, n)
      SELECT day, MIN(${j('temperatureC')}), MAX(${j('temperatureC')}), MAX(${j('windGustKmh')}),
        (SELECT ${j('rainTodayMm')} FROM readings WHERE day = ?1 ORDER BY t DESC LIMIT 1), MIN(t), COUNT(*)
      FROM readings WHERE day = ?1 GROUP BY day`).bind(day),
  ]);
}

// The database builds the chart data once per new reading, so page views stay cheap.
async function buildCharts(db, now) {
  await db.batch(Object.entries(RANGES).map(([hours, hourly]) => db.prepare(
    `INSERT OR REPLACE INTO kv (k, v, t) SELECT 'history:${hours}', json_group_array(json(p)), ?1 FROM (
      SELECT ${POINT} AS p FROM readings WHERE t >= ?2 ${hourly ? `AND t IN (SELECT MAX(t) FROM readings WHERE t >= ?2 GROUP BY t / ${HOUR})` : ''} ORDER BY t)`,
  ).bind(now, now - hours * HOUR)));
}

export async function collect(env, now = Date.now()) {
  const { db } = env;
  await ensureSchema(db);
  const kv = await getKv(db, 'station', 'forecastTried');
  try {
    const client = createClient({ apiKey: env.WEATHERLINK_API_KEY, apiSecret: env.WEATHERLINK_API_SECRET, fetchImpl: env.fetchImpl });
    let station = kv.station?.value;
    const wanted = env.WEATHERLINK_STATION_ID;
    if (!station || (wanted && String(station.id) !== String(wanted))) {
      const all = await client.stations();
      const found = wanted ? all.find((s) => String(s.station_id) === String(wanted)) : all[0];
      if (!found) throw new Error('Station not found in this account');
      station = { id: found.station_id };
      await putKv(db, 'station', station, now);
    }
    const reading = toMetric(await client.current(station.id));
    if (!reading.measuredAt) throw new Error('Station returned no readings');
    const last = await db.prepare('SELECT MAX(t) AS t FROM readings').first();
    // The station updates about every 15 minutes, so most polls repeat a known reading.
    if (Date.parse(reading.measuredAt) > (last?.t ?? 0)) {
      await saveReading(db, reading);
      await buildCharts(db, now);
    }
    await putKv(db, 'status', { ok: true }, now);
  } catch (err) {
    console.error(`Station: ${err.message}`);
    await putKv(db, 'status', { ok: false }, now);
  }
  if (now - (kv.forecastTried?.t ?? 0) >= FORECAST_EVERY - 60_000) {
    try {
      const forecast = await fetchForecast({ latitude: env.FORECAST_LAT || '31.70', longitude: env.FORECAST_LON || '35.12', fetchImpl: env.fetchImpl });
      await putKv(db, 'forecast', forecast, now);
      await putKv(db, 'forecastTried', 1, now);
    } catch (err) {
      console.error(`Forecast: ${err.message}`);
    }
  }
}

// Runs with every collection. Each reminder goes out once per channel; a failed one is retried while its time lasts.
export async function remind(env, now = Date.now()) {
  const { db } = env;
  await ensureSchema(db);
  const kv = await getKv(db, 'reminders', 'reminded');
  const settings = { ...DEFAULTS, ...kv.reminders?.value };
  const today = dayOf(now);
  const due = dueNow(now, today, settings);
  if (!due) return;
  const key = `${today}|${due.stage}`;
  const done = kv.reminded?.value.key === key ? kv.reminded.value.done : [];
  const filled = new Set((await db.prepare('SELECT day FROM forecasts WHERE day > ?').bind(today).all()).results.map((f) => f.day));
  const missing = due.days.filter((d) => !filled.has(d));
  if (!missing.length) return;
  const sent = await send(env, compose(due, missing, settings.link), done);
  const ok = Object.keys(sent).filter((n) => sent[n]);
  for (const n of Object.keys(sent)) if (!sent[n]) console.error(`Reminder failed: ${n}`);
  if (ok.length) await putKv(db, 'reminded', { key, done: [...done, ...ok] }, now);
}
export { buildCharts };

// ---------- Login ----------

const passwordOf = (env) => (typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.length >= MIN_PASSWORD ? env.ADMIN_PASSWORD : null);
const hash = (text) => createHash('sha256').update(text).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));
const sign = (password, until) => createHmac('sha256', hash(`session:${password}`)).update(String(until)).digest('hex');

export function isAdmin(request, env, ctx) {
  if (ctx.localAdmin) return true;
  const password = passwordOf(env);
  const value = request.headers.get('cookie')?.match(/(?:^|;\s*)admin=(\d+)\.([0-9a-f]{64})(?:;|$)/);
  if (!password || !value || Number(value[1]) < ctx.now) return false;
  return same(value[2], sign(password, value[1]));
}

// ---------- Input checks ----------

class Refused extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function text(value, max, name, required = true) {
  const clean = typeof value === 'string' ? value.replace(/\r\n/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim() : '';
  if (required && !clean) throw new Refused(`חסר: ${name}.`);
  if (clean.length > max) throw new Refused(`${name}: אפשר עד ${max} תווים.`);
  return clean;
}
function degrees(value, name) {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -20 || value > 55) throw new Refused(`${name}: צריך מספר בין 20- ל-55.`);
  return Math.round(value);
}
function amount(value, max, name) {
  if (value == null) return null;
  if (typeof value !== 'number' || !(value >= 0 && value <= max)) throw new Refused(`${name}: צריך מספר בין 0 ל-${max}.`);
  return Math.round(value * 10) / 10;
}
const percent = (value) => { const v = amount(value, 100, 'סיכוי לגשם'); return v === null ? null : Math.round(v); };
const given = (values) => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null));
const idOf = (value) => {
  if (!Number.isSafeInteger(value) || value < 1) throw new Refused('הפריט לא נמצא.', 404);
  return value;
};

async function readJson(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Refused('הבקשה לא תקינה.');
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new Refused('הקובץ גדול מדי.', 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY) throw new Refused('הקובץ גדול מדי.', 413);
  let body = null;
  try { body = JSON.parse(raw); } catch { /* refused below */ }
  if (!body || typeof body !== 'object') throw new Refused('הבקשה לא תקינה.');
  return body;
}

// ---------- Reading ----------

const NEWS = 'SELECT id, title, body, pop, t FROM news ORDER BY t DESC LIMIT 30';
const PHOTOS = 'SELECT id, caption, t FROM photos ORDER BY t DESC LIMIT ?';
const THREADS = `SELECT id, name, title, t, (SELECT COUNT(*) FROM posts r WHERE r.ok = 1 AND r.parent = p.id) AS replies
  FROM posts p WHERE ok = 1 AND parent IS NULL ORDER BY t DESC LIMIT ?`;
const rows = async (statement) => (await statement.all()).results;
async function changed(statement) {
  const row = await statement.first();
  if (!row) throw new Refused('הפריט לא נמצא.', 404);
  return row;
}

function modelDays(forecast) {
  return Object.fromEntries((forecast?.daily ?? []).map((d) => [dayOf(d.t), d]));
}

const SKY_NAMES = { sun: 'בהיר', part: 'מעונן חלקית', cloud: 'מעונן', rain: 'גשם', storm: 'סופת רעמים', snow: 'שלג', fog: 'ערפל', wind: 'רוחות חזקות', dust: 'אובך' };
// The same WMO table as skyOf in public/base.js.
const skyOf = (code) => (code == null ? 'part' : code === 0 ? 'sun' : code <= 2 ? 'part' : code === 3 ? 'cloud' : code <= 48 ? 'fog' : code <= 67 ? 'rain' : code <= 77 ? 'snow' : code <= 82 ? 'rain' : code <= 86 ? 'snow' : 'storm');
// The WMO code for each sky that an hour can have. Wind and dust have none.
const CODES = { sun: 0, part: 2, cloud: 3, fog: 45, rain: 61, snow: 73, storm: 95 };
// One shape for every day. The forecaster may write a whole day or single values; the rest stays computed.
// Visitors never see which is which; only the admin page tells.
function publicDay(day, own, model) {
  const icon = own?.icon || skyOf(model?.code), wet = ['rain', 'storm', 'snow'].includes(icon);
  let minC = own?.minC ?? model?.minC, maxC = own?.maxC ?? model?.maxC;
  if (minC == null || maxC == null) return null;
  // A computed value that later moves past a written one gives way to it.
  if (minC > maxC) { if (own?.minC != null) maxC = minC; else minC = maxC; }
  // A computed chance of rain would contradict a dry sky that was written by hand.
  const agrees = model && (!own?.icon || wet || model.rainChance < 30);
  return { day, minC: Math.round(minC), maxC: Math.round(maxC), icon, text: own?.text || SKY_NAMES[icon], rainMm: own?.rainMm ?? (agrees ? model.rainMm : null), rainChance: own?.rainChance ?? (agrees ? model.rainChance : null) };
}

const editsOf = async (db, kind, from) => Object.fromEntries((await rows(db.prepare('SELECT k, data FROM edits WHERE k >= ? AND k < ?').bind(`${kind}:${from}`, `${kind};`))).map((e) => [e.k.slice(kind.length + 1), JSON.parse(e.data)]));
// What the forecaster wrote for each day from `today` on.
async function ownDays(db, today) {
  const [written, extra] = await Promise.all([rows(db.prepare('SELECT * FROM forecasts WHERE day >= ? ORDER BY day LIMIT 7').bind(today)), editsOf(db, 'day', today)]);
  return Object.fromEntries(written.map(({ day, minC, maxC, icon, text: words }) => [day, { minC, maxC, icon, text: words, ...extra[day] }]));
}
// The computed forecast with the forecaster's hours in it. Everything public reads hours from here.
async function withEdits(db, forecast, now) {
  if (!forecast) return null;
  const edits = await editsOf(db, 'hour', now - 24 * HOUR);
  return { ...forecast, hourly: forecast.hourly.map((h) => {
    const own = edits[h.t];
    if (!own) return h;
    const { icon, ...values } = own;
    const shift = own.temperatureC == null || h.temperatureC == null ? 0 : own.temperatureC - h.temperatureC;
    return { ...h, ...values, feelsC: h.feelsC == null ? null : h.feelsC + shift, ...(icon ? { code: CODES[icon] } : {}) };
  }) };
}

async function home(env, now) {
  const { db } = env;
  const today = dayOf(now);
  const [kv, last, past, mine, news, photos, threads] = await Promise.all([
    getKv(db, 'status', 'forecast', 'message'),
    db.prepare('SELECT data FROM readings ORDER BY t DESC LIMIT 1').first(),
    rows(db.prepare('SELECT * FROM days WHERE day >= ? AND day <= ? ORDER BY day').bind(addDays(today, -3), today)),
    ownDays(db, today),
    rows(db.prepare(NEWS)),
    rows(db.prepare(PHOTOS).bind(3)),
    rows(db.prepare(THREADS).bind(4)),
  ]);
  // An old forecast misleads more than a missing one.
  const forecast = await withEdits(db, kv.forecast && now - kv.forecast.t < FORECAST_MAX_AGE ? kv.forecast.value : null, now);
  const model = modelDays(forecast);
  const ahead = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(today, i);
    const shown = publicDay(day, mine[day], model[day]);
    if (shown) ahead.push(shown);
  }
  const message = kv.message?.value;
  return {
    now, today,
    current: last ? JSON.parse(last.data) : null,
    connected: kv.status?.value.ok ?? false,
    past: past.filter((d) => d.day < today),
    measuredToday: past.find((d) => d.day === today) ?? null,
    ahead,
    hourly: forecast?.hourly.filter((h) => h.t + HOUR > now).slice(0, 48) ?? [],
    sun: model[today] ? { sunrise: model[today].sunrise, sunset: model[today].sunset } : null,
    message: message && message.until > now ? message : null,
    news, photos, threads,
  };
}

const json = (data, status = 200, headers = {}) =>
  new Response(typeof data === 'string' ? data : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });

const GET = {
  '/api/home': async (env, url, ctx) => json(await home(env, ctx.now)),
  '/api/history': async ({ db }, url) => {
    const hours = Object.hasOwn(RANGES, url.searchParams.get('hours')) ? url.searchParams.get('hours') : '24';
    const row = await db.prepare('SELECT v FROM kv WHERE k = ?').bind(`history:${hours}`).first();
    return json(row?.v ?? '[]');
  },
  '/api/archive': async ({ db }, url, ctx) => {
    const today = dayOf(ctx.now);
    const month = url.searchParams.get('month') ?? today.slice(0, 7);
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new Refused('חודש לא תקין.');
    const [days, first] = await Promise.all([
      rows(db.prepare('SELECT * FROM days WHERE day >= ? AND day <= ? ORDER BY day DESC').bind(`${month}-01`, `${month}-31`)),
      db.prepare('SELECT MIN(day) AS day FROM days').first(),
    ]);
    return json({ month, today, first: first?.day ?? null, days });
  },
  '/api/photos': async ({ db }) => json(await rows(db.prepare(PHOTOS).bind(60))),
  '/api/pages': async ({ db }) => json(await rows(db.prepare('SELECT id, title FROM pages ORDER BY id LIMIT 50'))),
  '/api/page': async ({ db }, url) => {
    const page = await db.prepare('SELECT id, title, body, t, data IS NOT NULL AS picture FROM pages WHERE id = ?').bind(idOf(Number(url.searchParams.get('id')))).first();
    if (!page) throw new Refused('הדף לא נמצא.', 404);
    return json(page);
  },
  '/api/page-photo': async ({ db }, url) => {
    const page = await db.prepare('SELECT data FROM pages WHERE id = ?').bind(idOf(Number(url.searchParams.get('id')))).first();
    if (!page?.data) throw new Refused('התמונה לא נמצאה.', 404);
    return new Response(Buffer.from(page.data, 'base64'), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
  },
  '/api/forum': async ({ db }) => json(await rows(db.prepare(THREADS).bind(100))),
  '/api/thread': async ({ db }, url) => {
    const id = idOf(Number(url.searchParams.get('id')));
    const posts = await rows(db.prepare('SELECT id, name, title, body, t FROM posts WHERE ok = 1 AND (id = ?1 AND parent IS NULL OR parent = ?1) ORDER BY t LIMIT 500').bind(id));
    if (posts[0]?.id !== id) throw new Refused('הדיון לא נמצא.', 404);
    return json({ thread: posts[0], replies: posts.slice(1) });
  },
  '/api/me': async (env, url, ctx, request) => json({ admin: isAdmin(request, env, ctx), local: Boolean(ctx.localAdmin), configured: Boolean(passwordOf(env)) }),
};

const ADMIN_GET = {
  '/api/admin/state': async (env, url, ctx) => {
    const { db } = env;
    const today = dayOf(ctx.now);
    const [kv, own, pending, approved, news, photos, compare, hourEdits, pages] = await Promise.all([
      getKv(db, 'forecast', 'message', 'status', 'reminders'),
      ownDays(db, today),
      rows(db.prepare('SELECT p.id, p.parent, p.name, p.title, p.body, p.t, q.title AS thread FROM posts p LEFT JOIN posts q ON q.id = p.parent WHERE p.ok = 0 ORDER BY p.t LIMIT 100')),
      rows(db.prepare('SELECT p.id, p.parent, p.name, p.title, p.body, p.t, q.title AS thread FROM posts p LEFT JOIN posts q ON q.id = p.parent WHERE p.ok = 1 ORDER BY p.t DESC LIMIT 50')),
      rows(db.prepare(NEWS)),
      rows(db.prepare(PHOTOS).bind(60)),
      rows(db.prepare('SELECT d.*, f.maxC AS saidMax, f.minC AS saidMin, f.icon AS saidIcon, f.text AS saidText FROM days d LEFT JOIN forecasts f ON f.day = d.day WHERE d.day >= ? AND d.day <= ? ORDER BY d.day DESC').bind(addDays(today, -30), addDays(today, -1))),
      editsOf(db, 'hour', ctx.now - HOUR),
      rows(db.prepare('SELECT id, title, body, t, data IS NOT NULL AS picture FROM pages ORDER BY id LIMIT 50')),
    ]);
    const model = modelDays(kv.forecast?.value);
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(today, i);
      const m = model[day];
      return { day, own: own[day] ?? null, model: m ? { minC: Math.round(m.minC), maxC: Math.round(m.maxC), icon: skyOf(m.code), rainMm: m.rainMm, rainChance: m.rainChance, text: '' } : null };
    });
    const hours = (kv.forecast?.value.hourly ?? []).filter((h) => h.t + HOUR > ctx.now).map(({ t, temperatureC, code, rainChance, rainMm, windKmh, gustKmh }) =>
      ({ t, day: dayOf(t), own: hourEdits[t] ?? null, model: { temperatureC, icon: skyOf(code), rainChance, rainMm, windKmh, gustKmh } }));
    const message = kv.message?.value;
    const { on, deadline, hoursBefore } = { ...DEFAULTS, ...kv.reminders?.value };
    return json({ reminders: { on, deadline, hoursBefore, channels: channelsReady(env) }, days, hours, pages, compare, pending, approved, news, photos, message: message?.until > ctx.now ? message : null, connected: kv.status?.value.ok ?? false });
  },
};

// ---------- Writing ----------

const POST = {
  '/api/login': async (env, body, ctx, request) => {
    const password = passwordOf(env);
    if (!password) throw new Refused(`הכניסה עוד לא הוגדרה. צריך להגדיר ADMIN_PASSWORD באורך ${MIN_PASSWORD} תווים לפחות.`, 503);
    const { db } = env;
    const recent = await db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE who = ? AND t > ?').bind(ctx.who, ctx.now - HOUR / 4).first();
    if (recent.n >= 8) throw new Refused('יותר מדי ניסיונות. אפשר לנסות שוב בעוד רבע שעה.', 429);
    if (!same(typeof body.password === 'string' ? body.password : '', password)) {
      await db.batch([
        db.prepare('INSERT INTO attempts (who, t) VALUES (?, ?)').bind(ctx.who, ctx.now),
        db.prepare('DELETE FROM attempts WHERE t < ?').bind(ctx.now - 24 * HOUR),
      ]);
      throw new Refused('הסיסמה לא נכונה.', 401);
    }
    const until = ctx.now + SESSION_MS;
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
    return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=${until}.${sign(password, until)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}${secure}` });
  },
  '/api/logout': async () => json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` }),
  '/api/post': async ({ db }, body, ctx) => {
    // People never see this field; automatic spam fills it.
    if (body.website) return json({ ok: true });
    const parent = body.parent == null ? null : idOf(body.parent);
    const name = text(body.name, 30, 'שם');
    const title = parent ? '' : text(body.title, 90, 'נושא');
    const message = text(body.body, 2000, 'הודעה');
    if (parent && !(await db.prepare('SELECT id FROM posts WHERE id = ? AND ok = 1 AND parent IS NULL').bind(parent).first())) throw new Refused('הדיון לא נמצא.', 404);
    const [mine, waiting] = await Promise.all([
      db.prepare('SELECT COUNT(*) AS n FROM posts WHERE who = ? AND t > ?').bind(ctx.who, ctx.now - HOUR).first(),
      db.prepare('SELECT COUNT(*) AS n FROM posts WHERE ok = 0').first(),
    ]);
    if (mine.n >= 6) throw new Refused('שלחת כמה הודעות בשעה האחרונה. אפשר להמשיך עוד מעט.', 429);
    if (waiting.n >= 500) throw new Refused('יש הרבה הודעות שמחכות לאישור. כדאי לנסות שוב מאוחר יותר.', 503);
    await db.prepare('INSERT INTO posts (parent, name, title, body, ok, who, t) VALUES (?, ?, ?, ?, 0, ?, ?)').bind(parent, name, title, message, ctx.who, ctx.now).run();
    return json({ ok: true });
  },
};

const ADMIN_POST = {
  // An empty value means: keep the computed one.
  '/api/admin/forecast': async ({ db }, body, ctx) => {
    const today = dayOf(ctx.now);
    const last = addDays(today, 6);
    if (!Array.isArray(body.days) || body.days.length > 7) throw new Refused('הבקשה לא תקינה.');
    const kv = await getKv(db, 'forecast');
    const model = modelDays(kv.forecast?.value);
    const work = body.days.flatMap((d) => {
      // Past days are locked, so the archive shows what was really forecast.
      if (typeof d?.day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(d.day) || d.day < today || d.day > last) throw new Refused('אפשר לעדכן רק את היום ואת ששת הימים הבאים.');
      const minC = degrees(d.minC, 'טמפרטורת לילה'), maxC = degrees(d.maxC, 'טמפרטורת יום');
      const min = minC ?? model[d.day]?.minC, max = maxC ?? model[d.day]?.maxC;
      if (d.icon && !ICONS.has(d.icon)) throw new Refused('צריך לבחור מצב שמיים.');
      const icon = d.icon || '', words = text(d.text, 80, 'תיאור', false);
      const extra = given({ rainMm: amount(d.rainMm, 500, 'כמות הגשם'), rainChance: percent(d.rainChance) });
      const clear = [db.prepare('DELETE FROM forecasts WHERE day = ?').bind(d.day), db.prepare('DELETE FROM edits WHERE k = ?').bind(`day:${d.day}`)];
      if (minC === null && maxC === null && !icon && !words && !Object.keys(extra).length) return clear;
      if (min == null || max == null) throw new Refused('אין כרגע תחזית ממוחשבת ליום הזה, ולכן צריך למלא גם יום וגם לילה.');
      if (min > max) throw new Refused('טמפרטורת הלילה גבוהה מטמפרטורת היום.');
      return [...clear, db.prepare('INSERT INTO forecasts (day, minC, maxC, icon, text, t) VALUES (?, ?, ?, ?, ?, ?)').bind(d.day, minC, maxC, icon, words, ctx.now),
        ...(Object.keys(extra).length ? [db.prepare('INSERT INTO edits (k, data, t) VALUES (?, ?, ?)').bind(`day:${d.day}`, JSON.stringify(extra), ctx.now)] : [])];
    });
    if (work.length) await db.batch(work);
    return json({ ok: true });
  },
  '/api/admin/hours': async ({ db }, body, ctx) => {
    if (!Array.isArray(body.hours) || !body.hours.length || body.hours.length > 168) throw new Refused('הבקשה לא תקינה.');
    const work = [db.prepare("DELETE FROM edits WHERE k >= 'hour:' AND k < ?").bind(`hour:${ctx.now - 48 * HOUR}`)];
    for (const h of body.hours) {
      if (!Number.isSafeInteger(h?.t) || h.t % HOUR || h.t + HOUR <= ctx.now || h.t > ctx.now + 7 * 24 * HOUR) throw new Refused('אפשר לעדכן רק שעות מעכשיו ועד שבוע קדימה.');
      if (h.icon && !Object.hasOwn(CODES, h.icon)) throw new Refused('צריך לבחור מצב שמיים.');
      const data = given({ temperatureC: degrees(h.temperatureC, 'טמפרטורה'), icon: h.icon || null, rainChance: percent(h.rainChance), rainMm: amount(h.rainMm, 200, 'כמות הגשם'),
        windKmh: amount(h.windKmh, 250, 'רוח'), gustKmh: amount(h.gustKmh, 250, 'משבי רוח') });
      work.push(Object.keys(data).length ? db.prepare('INSERT OR REPLACE INTO edits (k, data, t) VALUES (?, ?, ?)').bind(`hour:${h.t}`, JSON.stringify(data), ctx.now)
        : db.prepare('DELETE FROM edits WHERE k = ?').bind(`hour:${h.t}`));
    }
    await db.batch(work);
    return json({ ok: true });
  },
  '/api/admin/message': async ({ db }, body, ctx) => {
    if (body.clear) await db.prepare("DELETE FROM kv WHERE k = 'message'").run();
    else {
      if (![12, 24, 72, 168].includes(body.hours)) throw new Refused('משך הצגה לא תקין.');
      await putKv(db, 'message', { title: text(body.title, 80, 'כותרת'), text: text(body.text, 600, 'טקסט'), at: ctx.now, until: ctx.now + body.hours * HOUR }, ctx.now);
    }
    return json({ ok: true });
  },
  '/api/admin/reminders': async ({ db }, body, ctx, request) => {
    if (typeof body.deadline !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.deadline) || body.deadline < '07:00') throw new Refused('צריך לבחור שעה בין 07:00 ל-23:59.');
    if (![1, 2, 3, 4, 5, 6].includes(body.hoursBefore)) throw new Refused('אפשר לבחור תזכורת בין שעה לשש שעות מראש.');
    await putKv(db, 'reminders', { on: Boolean(body.on), deadline: body.deadline, hoursBefore: body.hoursBefore, link: `${new URL(request.url).origin}/admin` }, ctx.now);
    return json({ ok: true });
  },
  '/api/admin/reminders-test': async (env, body, ctx) => {
    if (!Object.values(channelsReady(env)).some(Boolean)) throw new Refused('עוד לא הוגדרו וואטסאפ או מייל בשרת.');
    // The test uses the same free services, so it is limited too.
    const last = (await getKv(env.db, 'remindersTest')).remindersTest;
    if (last && ctx.now - last.t < 60_000) throw new Refused('אפשר לשלוח ניסיון פעם בדקה.', 429);
    await putKv(env.db, 'remindersTest', 1, ctx.now);
    return json({ sent: await send(env, { subject: 'ניסיון מאתר מזג האוויר', text: 'זו הודעת ניסיון. התזכורות פועלות.' }) });
  },
  '/api/admin/news': async ({ db }, body, ctx) => {
    const values = [text(body.title, 120, 'כותרת'), text(body.body, 3000, 'תוכן', false), body.pop ? 1 : 0];
    if (body.id != null) await changed(db.prepare('UPDATE news SET title = ?, body = ?, pop = ? WHERE id = ? RETURNING id').bind(...values, idOf(body.id)));
    else await db.prepare('INSERT INTO news (title, body, pop, t) VALUES (?, ?, ?, ?)').bind(...values, ctx.now).run();
    return json({ ok: true });
  },
  '/api/admin/news-delete': async ({ db }, body) => {
    await db.prepare('DELETE FROM news WHERE id = ?').bind(idOf(body.id)).run();
    return json({ ok: true });
  },
  '/api/admin/photo': async ({ db }, body, ctx) => {
    const data = typeof body.data === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(body.data) ? body.data : '';
    const bytes = Buffer.from(data, 'base64');
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Refused('אפשר להעלות רק תמונה.');
    if (bytes.length > MAX_PHOTO_BYTES) throw new Refused('התמונה גדולה מדי.', 413);
    await db.prepare('INSERT INTO photos (caption, data, t) VALUES (?, ?, ?)').bind(text(body.caption, 120, 'כיתוב'), data, ctx.now).run();
    return json({ ok: true });
  },
  '/api/admin/photo-caption': async ({ db }, body) => {
    await changed(db.prepare('UPDATE photos SET caption = ? WHERE id = ? RETURNING id').bind(text(body.caption, 120, 'כיתוב'), idOf(body.id)));
    return json({ ok: true });
  },
  // A page keeps its picture unless a new one arrives or removePicture is set.
  '/api/admin/page': async ({ db }, body, ctx) => {
    const title = text(body.title, 60, 'שם הדף'), words = text(body.body, 8000, 'טקסט', false), data = body.data == null ? null : jpeg(body.data);
    if (body.id != null) {
      const page = await changed(db.prepare('UPDATE pages SET title = ?, body = ?, data = CASE WHEN ? THEN NULL ELSE COALESCE(?, data) END, t = ? WHERE id = ? RETURNING id').bind(title, words, body.removePicture && !data ? 1 : 0, data, ctx.now, idOf(body.id)));
      return json({ ok: true, id: page.id });
    }
    if ((await db.prepare('SELECT COUNT(*) AS n FROM pages').first()).n >= 50) throw new Refused('אפשר עד 50 דפים. כדי להוסיף דף צריך למחוק דף ישן.');
    return json({ ok: true, id: (await db.prepare('INSERT INTO pages (title, body, data, t) VALUES (?, ?, ?, ?) RETURNING id').bind(title, words, data, ctx.now).first()).id });
  },
  '/api/admin/page-delete': async ({ db }, body) => {
    await db.prepare('DELETE FROM pages WHERE id = ?').bind(idOf(body.id)).run();
    return json({ ok: true });
  },
  '/api/admin/photo-delete': async ({ db }, body) => {
    await db.prepare('DELETE FROM photos WHERE id = ?').bind(idOf(body.id)).run();
    return json({ ok: true });
  },
  '/api/admin/post-approve': async ({ db }, body) => {
    await db.prepare('UPDATE posts SET ok = 1 WHERE id = ?').bind(idOf(body.id)).run();
    return json({ ok: true });
  },
  '/api/admin/post-delete': async ({ db }, body) => {
    const id = idOf(body.id);
    await db.prepare('DELETE FROM posts WHERE id = ?1 OR parent = ?1').bind(id).run();
    return json({ ok: true });
  },
};

async function photo(db, path) {
  const row = await db.prepare('SELECT data FROM photos WHERE id = ?').bind(Number(path[1])).first();
  if (!row) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(row.data, 'base64'), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
}

// Returns a Response for /api and /photo paths, and null for anything else.
export async function handle(request, env, { ip = '', localAdmin = false, now = Date.now() } = {}) {
  const url = new URL(request.url);
  const picture = url.pathname.match(/^\/photo\/(\d{1,9})$/);
  if (!picture && !url.pathname.startsWith('/api/')) return null;
  // Addresses are kept only as a daily hash, enough to limit floods.
  const who = hash(`${ip}|${dayOf(now)}|${env.ADMIN_PASSWORD ?? ''}`).toString('hex').slice(0, 24);
  const ctx = { localAdmin, now, who };
  try {
    await ensureSchema(env.db);
    if (picture && request.method === 'GET') return await photo(env.db, picture);
    const admin = url.pathname.startsWith('/api/admin/');
    const get = request.method === 'GET';
    const table = get ? (admin ? ADMIN_GET : GET) : request.method === 'POST' ? (admin ? ADMIN_POST : POST) : {};
    if (!Object.hasOwn(table, url.pathname)) return json({ error: 'לא נמצא.' }, 404);
    if (!get && request.headers.get('origin') !== url.origin) return json({ error: 'הבקשה נחסמה.' }, 403);
    if (admin && !isAdmin(request, env, ctx)) return json({ error: 'צריך להתחבר כמנהל.' }, 401);
    return get ? await table[url.pathname](env, url, ctx, request) : await table[url.pathname](env, await readJson(request), ctx, request);
  } catch (err) {
    if (err instanceof Refused) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: 'משהו השתבש. כדאי לנסות שוב.' }, 500);
  }
}
