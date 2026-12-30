// The whole site logic. It runs unchanged on Cloudflare (worker.mjs, D1) and on a computer (server.mjs, SQLite).
import { Buffer } from 'node:buffer';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { NORMALS, YEARLY, normalSoFar, seasonStart } from './climate.mjs';
import { addAlert, deliver, pushAddress, pushKeys, PUSH_SCHEMA, TOPICS } from './push.mjs';
import { fetchCities, fetchDust, fetchForecast } from './forecast.mjs';
import { DEFAULTS, channelsReady, compose, dueNow, send } from './notify.mjs';
import { createClient, toMetric } from './weatherlink.mjs';

const HOUR = 3_600_000;
const FORECAST_EVERY = 0.5 * HOUR;
const CITIES_EVERY = HOUR;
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
  'CREATE TABLE IF NOT EXISTS news_photos (news INTEGER PRIMARY KEY, photo INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS photos (id INTEGER PRIMARY KEY, caption TEXT NOT NULL, data TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY, parent INTEGER, name TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, ok INTEGER NOT NULL, who TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS posts_list ON posts (ok, parent, t)',
  'CREATE INDEX IF NOT EXISTS posts_who ON posts (who, t)',
  // Visitors cannot send photos any more. Those that were already sent still wait here for the manager.
  'CREATE TABLE IF NOT EXISTS guest_photos (id INTEGER PRIMARY KEY, name TEXT NOT NULL, caption TEXT NOT NULL, data TEXT NOT NULL, who TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS contacts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, reply TEXT NOT NULL, body TEXT NOT NULL, who TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS votes (kind TEXT NOT NULL, k TEXT NOT NULL, who TEXT NOT NULL, v INTEGER NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (kind, k, who))',
  // The manager's own content: live broadcast, videos, routes, questions and social links.
  'CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT NOT NULL, t INTEGER NOT NULL)',
  ...PUSH_SCHEMA,
  // Registered visitors: a name and a hash of the personal code. No email or phone number is kept.
  'CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, plain TEXT NOT NULL UNIQUE, code TEXT NOT NULL UNIQUE, seen INTEGER NOT NULL, who TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS post_members (post INTEGER PRIMARY KEY, member INTEGER NOT NULL)',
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
  const kv = await getKv(db, 'station', 'forecastTried', 'citiesTried');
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
      // Rain that starts after three dry hours is worth a notification. The time of the last rain is kept.
      if (reading.rainRateMmH > 0) {
        const { lastRain } = await getKv(db, 'lastRain');
        await putKv(db, 'lastRain', 1, now);
        if (now - (lastRain?.t ?? 0) > 3 * HOUR) await addAlert(db, { topic: 'rain', title: 'התחיל לרדת גשם בביתר עילית', url: '/rain' }, now).run();
      }
      // The station's own count of the month's rain, which also covers days before this site began. The last value of a month stays.
      if (reading.rainMonthMm != null) await putKv(db, `rain:${dayOf(Date.parse(reading.measuredAt)).slice(0, 7)}`, reading.rainMonthMm, now);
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
  if (now - (kv.citiesTried?.t ?? 0) >= CITIES_EVERY - 60_000) {
    // Marked before the request, so a failing service is asked once an hour and not every five minutes.
    await putKv(db, 'citiesTried', 1, now);
    try { await putKv(db, 'dust', await fetchDust({ latitude: env.FORECAST_LAT || '31.70', longitude: env.FORECAST_LON || '35.12', fetchImpl: env.fetchImpl }), now); } catch (err) { console.error(`Dust: ${err.message}`); }
    try { await putKv(db, 'cities', await fetchCities({ fetchImpl: env.fetchImpl }), now); } catch (err) { console.error(`Cities: ${err.message}`); }
  }
}

// Runs after every collection.
export async function notifyPhones(env, now = Date.now()) {
  await ensureSchema(env.db);
  const { forecast } = await getKv(env.db, 'forecast');
  await deliver(env, (forecast?.value.daily ?? []).map((d) => d.sunset), now);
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

// The personal code is long and random, so a plain hash of it is enough. The cookie holds the code, and a new code ends every old login.
const codeHash = (code) => hash(`member:${code}`).toString('hex');
const cleanCode = (value) => (typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9]/g, '') : '');
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() {
  // 31 letters; values that would make some letters more common are skipped.
  let code = '';
  while (code.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < 248 && code.length < 12) code += LETTERS[b % 31];
  return code;
}
const showCode = (code) => code.match(/.{4}/g).join('-');
// The same name with other spaces, marks or letter case is still the same name.
const plainName = (name) => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
async function memberOf(db, request) {
  const code = request.headers.get('cookie')?.match(/(?:^|;\s*)member=([A-Z0-9]{12})(?:;|$)/)?.[1];
  return code ? db.prepare('SELECT id, name, seen FROM members WHERE code = ?').bind(codeHash(code)).first() : null;
}
const memberCookie = (request, code) => ({ 'Set-Cookie': `member=${code}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${code ? 31_536_000 : 0}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}` });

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

const NEWS_FIELDS = 'n.id, n.title, n.body, n.pop, n.t, p.id AS photo FROM news n LEFT JOIN news_photos x ON x.news = n.id LEFT JOIN photos p ON p.id = x.photo';
const NEWS = `SELECT ${NEWS_FIELDS} ORDER BY n.t DESC LIMIT 30`;
// The picture that the manager chose, with the day it was chosen.
async function photoOfDay(db) {
  const { photoOfDay: chosen } = await getKv(db, 'photoOfDay');
  const photo = chosen && await db.prepare('SELECT id, caption, t FROM photos WHERE id = ?').bind(chosen.value).first();
  return photo ? { ...photo, day: dayOf(chosen.t) } : null;
}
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

// Morning, noon and night of a day, from the hourly forecast. Night is the one that follows the day.
const PARTS = { morning: 8, noon: 13, night: 22 };
const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' });
function modelParts(forecast) {
  const out = {};
  for (const h of forecast?.hourly ?? []) {
    const name = Object.keys(PARTS).find((p) => PARTS[p] === Number(hourFormat.format(new Date(h.t))));
    if (name) (out[dayOf(h.t)] ??= {})[name] = { tempC: h.temperatureC, feelsC: h.feelsC, visibilityM: h.visibilityM ?? null };
  }
  return out;
}
const VOTES = 'SELECT k, SUM(v = 1) AS up, SUM(v = -1) AS down FROM votes WHERE kind = ? AND k >= ? GROUP BY k';
const tally = (list) => Object.fromEntries(list.map((v) => [v.k, { up: v.up, down: v.down }]));

async function monthSoFar(db, today) {
  const month = today.slice(0, 7);
  const [sum, high, low, season] = await Promise.all([
    db.prepare('SELECT AVG(maxC) AS maxC, AVG(minC) AS minC, SUM(rainMm) AS rainMm, COUNT(*) AS n FROM days WHERE day >= ? AND day < ? AND n >= 48').bind(`${month}-01`, today).first(),
    db.prepare("SELECT day, maxC AS v FROM days WHERE substr(day, 6, 2) = ? AND maxC IS NOT NULL ORDER BY maxC DESC LIMIT 1").bind(month.slice(5)).first(),
    db.prepare("SELECT day, minC AS v FROM days WHERE substr(day, 6, 2) = ? AND minC IS NOT NULL ORDER BY minC LIMIT 1").bind(month.slice(5)).first(),
    db.prepare('SELECT SUM(rainMm) AS rainMm, SUM(rainMm >= 1) AS rainDays, MIN(day) AS first FROM days WHERE day >= ?').bind(seasonStart(today)).first(),
  ]);
  return { month, normal: NORMALS[Number(month.slice(5)) - 1], measured: sum.n ? sum : null, high, low, season: { ...season, start: seasonStart(today), normal: normalSoFar(today) } };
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

// Dust now, and the dustiest hour of the coming day.
function dustNow(kept, now) {
  if (!kept || now - kept.t > FORECAST_MAX_AGE) return null;
  const next = kept.value.filter((h) => h.pm10 !== null && h.t + HOUR > now && h.t < now + 24 * HOUR);
  if (!next.length) return null;
  return { ...next[0], peak: next.reduce((a, b) => (b.pm10 > a.pm10 ? b : a)) };
}
// How visitors say it feels outside, over the last three hours: { level: votes }.
const FEEL_MS = 3 * HOUR;
const feelNow = async (db, now) => Object.fromEntries((await rows(db.prepare("SELECT v, COUNT(*) AS n FROM votes WHERE kind = 'feel' AND t > ? GROUP BY v").bind(now - FEEL_MS))).map((r) => [r.v, r.n]));
// Rain by month as the station counts it: { 'YYYY-MM': mm }.
const countedRain = async (db) => Object.fromEntries((await rows(db.prepare("SELECT k, v FROM kv WHERE k >= 'rain:' AND k < 'rain;'"))).map((r) => [r.k.slice(5), JSON.parse(r.v)]));

async function home(env, now) {
  const { db } = env;
  const today = dayOf(now);
  const [kv, last, past, mine, news, photos, threads, month, dayVotes, wearVotes, picture, feel] = await Promise.all([
    getKv(db, 'status', 'forecast', 'message', 'dust'),
    db.prepare('SELECT data FROM readings ORDER BY t DESC LIMIT 1').first(),
    rows(db.prepare('SELECT * FROM days WHERE day >= ? AND day <= ? ORDER BY day').bind(addDays(today, -3), today)),
    ownDays(db, today),
    rows(db.prepare(NEWS)),
    rows(db.prepare(PHOTOS).bind(3)),
    rows(db.prepare(THREADS).bind(4)),
    monthSoFar(db, today),
    rows(db.prepare(VOTES).bind('day', today)),
    rows(db.prepare(VOTES).bind('wear', today)),
    photoOfDay(db),
    feelNow(db, now),
  ]);
  // An old forecast misleads more than a missing one.
  const forecast = await withEdits(db, kv.forecast && now - kv.forecast.t < FORECAST_MAX_AGE ? kv.forecast.value : null, now);
  const model = modelDays(forecast), parts = modelParts(forecast), liked = tally(dayVotes);
  const ahead = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(today, i);
    const shown = publicDay(day, mine[day], model[day]), p = parts[day] ?? {}, m = model[day];
    if (!shown) continue;
    // The parts stay inside the day's own high and low, whoever wrote them.
    const within = (part) => part && { tempC: Math.min(shown.maxC, Math.max(shown.minC, part.tempC)) };
    ahead.push({ ...shown, parts: { morning: within(p.morning), noon: { tempC: shown.maxC }, night: { tempC: shown.minC } },
      sunrise: m?.sunrise ?? null, sunset: m?.sunset ?? null, uvMax: m?.uvMax ?? null, sunS: m?.sunS ?? null, visibilityM: p.noon?.visibilityM ?? null, votes: liked[day] ?? { up: 0, down: 0 } });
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
    dust: dustNow(kv.dust, now), feel,
    news, photos, photoOfDay: picture, threads, month,
    wearVotes: tally(wearVotes)[today] ?? { up: 0, down: 0 },
  };
}

const json = (data, status = 200, headers = {}) =>
  new Response(typeof data === 'string' ? data : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });

const FORUM_PAGE = 20, NEWS_PAGE = 10;
// D1 refuses long patterns, so the search text is short.
const like = (url) => `%${(url.searchParams.get('q') ?? '').trim().slice(0, 20).replace(/[!%_]/g, '!$&')}%`;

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
  '/api/cities': async ({ db }, url, ctx) => {
    const { cities } = await getKv(db, 'cities');
    return json(cities && ctx.now - cities.t < FORECAST_MAX_AGE ? { at: cities.t, cities: cities.value } : { at: null, cities: [] });
  },
  '/api/climate': async ({ db }, url, ctx) => {
    const today = dayOf(ctx.now);
    // Days with under 48 readings (half a day) would pull averages and lows the wrong way.
    const top = (field, order) => db.prepare(`SELECT day, ${field} AS v FROM days WHERE ${field} IS NOT NULL ORDER BY ${field} ${order} LIMIT 1`).first();
    const [months, hot, cold, gust, wet, first, counted] = await Promise.all([
      rows(db.prepare('SELECT substr(day, 1, 7) AS month, AVG(CASE WHEN n >= 48 THEN maxC END) AS maxC, AVG(CASE WHEN n >= 48 THEN minC END) AS minC, SUM(rainMm) AS rainMm, SUM(rainMm >= 1) AS rainDays, COUNT(*) AS days FROM days GROUP BY 1 ORDER BY 1 DESC LIMIT 240')),
      top('maxC', 'DESC'), top('minC', 'ASC'), top('gustKmh', 'DESC'), top('rainMm', 'DESC'),
      db.prepare('SELECT MIN(day) AS day FROM days').first(),
      countedRain(db),
    ]);
    const seasons = {};
    for (const m of months) {
      m.rainMm = Math.max(m.rainMm ?? 0, counted[m.month] ?? 0);
      const s = (seasons[seasonStart(`${m.month}-01`)] ??= { start: seasonStart(`${m.month}-01`), rainMm: 0, rainDays: 0 });
      s.rainMm += m.rainMm ?? 0;
      s.rainDays += m.rainDays ?? 0;
    }
    return json({ today, first: first?.day ?? null, normals: NORMALS, yearly: YEARLY, soFar: normalSoFar(today), months, records: { hot, cold, gust, wet }, seasons: Object.values(seasons) });
  },
  '/api/votes': async ({ db }, url, ctx) => {
    const [days, season] = await Promise.all([
      rows(db.prepare(`SELECT v.k AS day, SUM(v.v = 1) AS up, SUM(v.v = -1) AS down, f.maxC, f.minC, f.icon, f.text FROM votes v JOIN forecasts f ON f.day = v.k WHERE v.kind = 'day' GROUP BY v.k ORDER BY v.k DESC LIMIT 200`)),
      rows(db.prepare("SELECT k, COUNT(*) AS n FROM votes WHERE kind = 'season' GROUP BY k")),
    ]);
    // A day may have been written only in part.
    for (const d of days) d.icon ||= 'part';
    return json({ days, season: Object.fromEntries(season.map((s) => [s.k, s.n])) });
  },
  // One month in summary, beside the long-term average.
  '/api/report': async ({ db }, url, ctx) => {
    const today = dayOf(ctx.now), month = url.searchParams.get('month') ?? today.slice(0, 7);
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new Refused('חודש לא תקין.');
    const [days, first, counted] = await Promise.all([
      rows(db.prepare('SELECT * FROM days WHERE day >= ? AND day <= ? ORDER BY day').bind(`${month}-01`, `${month}-31`)),
      db.prepare('SELECT MIN(day) AS day FROM days').first(), countedRain(db),
    ]);
    return json({ month, today, first: first?.day ?? null, days, normal: NORMALS[Number(month.slice(5)) - 1], rainMm: days.length ? Math.max(days.reduce((a, d) => a + (d.rainMm ?? 0), 0), counted[month] ?? 0) : null });
  },
  '/api/items': async ({ db }) => json(await rows(db.prepare('SELECT id, kind, title, body, url FROM items ORDER BY id LIMIT 300'))),
  '/api/photo-of-day': async ({ db }) => json(await photoOfDay(db)),
  // Every news item stays reachable, newest first.
  '/api/news': async ({ db }, url) => {
    const page = Math.min(1000, Math.max(0, Math.trunc(Number(url.searchParams.get('page'))) || 0));
    const list = await rows(db.prepare(`SELECT ${NEWS_FIELDS} WHERE ?1 = '%%' OR n.title LIKE ?1 ESCAPE '!' OR n.body LIKE ?1 ESCAPE '!' ORDER BY n.t DESC, n.id DESC LIMIT ?2 OFFSET ?3`).bind(like(url), NEWS_PAGE + 1, page * NEWS_PAGE));
    return json({ news: list.slice(0, NEWS_PAGE), more: list.length > NEWS_PAGE });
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
  // Every discussion stays reachable: newest activity first, a page at a time, with a search in titles, names and messages.
  '/api/forum': async ({ db }, url) => {
    const page = Math.min(1000, Math.max(0, Math.trunc(Number(url.searchParams.get('page'))) || 0));
    const list = await rows(db.prepare(`SELECT p.id, p.name, p.title, p.body, p.t, EXISTS (SELECT 1 FROM post_members m WHERE m.post = p.id) AS member, COUNT(r.id) AS replies, MAX(p.t, COALESCE(MAX(r.t), 0)) AS last
      FROM posts p LEFT JOIN posts r ON r.parent = p.id AND r.ok = 1
      WHERE p.ok = 1 AND p.parent IS NULL AND (?1 = '%%' OR p.title LIKE ?1 ESCAPE '!' OR p.body LIKE ?1 ESCAPE '!' OR p.name LIKE ?1 ESCAPE '!'
        OR EXISTS (SELECT 1 FROM posts s WHERE s.parent = p.id AND s.ok = 1 AND s.body LIKE ?1 ESCAPE '!'))
      GROUP BY p.id ORDER BY last DESC, p.id DESC LIMIT ?2 OFFSET ?3`).bind(like(url), FORUM_PAGE + 1, page * FORUM_PAGE));
    // Each question comes with its latest answers, so the forum can be read on one page.
    const threads = list.slice(0, FORUM_PAGE);
    const answers = threads.length ? await rows(db.prepare(`SELECT * FROM (SELECT id, parent, name, body, t, EXISTS (SELECT 1 FROM post_members m WHERE m.post = posts.id) AS member, ROW_NUMBER() OVER (PARTITION BY parent ORDER BY t DESC, id DESC) AS nth
      FROM posts WHERE ok = 1 AND parent IN (${threads.map(() => '?').join()})) WHERE nth <= 3 ORDER BY t, id`).bind(...threads.map((p) => p.id))) : [];
    return json({ threads: threads.map((p) => ({ ...p, answers: answers.filter((a) => a.parent === p.id).map(({ nth, ...a }) => a) })), more: list.length > FORUM_PAGE });
  },
  '/api/thread': async ({ db }, url) => {
    const id = idOf(Number(url.searchParams.get('id')));
    const posts = await rows(db.prepare('SELECT id, name, title, body, t, EXISTS (SELECT 1 FROM post_members m WHERE m.post = posts.id) AS member FROM posts WHERE ok = 1 AND (id = ?1 AND parent IS NULL OR parent = ?1) ORDER BY t LIMIT 500').bind(id));
    if (posts[0]?.id !== id) throw new Refused('הדיון לא נמצא.', 404);
    return json({ thread: posts[0], replies: posts.slice(1) });
  },
  // The visitor's own page: name, and the discussions they took part in, with how many answers came since the last visit.
  '/api/member': async ({ db }, url, ctx, request) => {
    const member = await memberOf(db, request);
    if (!member) return json({ member: null });
    const threads = await rows(db.prepare(`SELECT p.id, p.title, p.t, COUNT(r.id) AS replies, COALESCE(SUM(r.t > ?2 AND NOT EXISTS (SELECT 1 FROM post_members o WHERE o.post = r.id AND o.member = ?1)), 0) AS fresh
      FROM posts p LEFT JOIN posts r ON r.parent = p.id AND r.ok = 1
      WHERE p.ok = 1 AND p.id IN (SELECT COALESCE(q.parent, q.id) FROM posts q JOIN post_members m ON m.post = q.id WHERE m.member = ?1)
      GROUP BY p.id ORDER BY MAX(p.t, COALESCE(MAX(r.t), 0)) DESC LIMIT 50`).bind(member.id, member.seen));
    return json({ member: { name: member.name }, threads });
  },
  '/api/push': async ({ db }) => json({ key: (await pushKeys(db)).pub }),
  '/api/me': async (env, url, ctx, request) => json({ admin: isAdmin(request, env, ctx), local: Boolean(ctx.localAdmin), configured: Boolean(passwordOf(env)) }),
};

const ADMIN_GET = {
  '/api/admin/state': async (env, url, ctx) => {
    const { db } = env;
    const today = dayOf(ctx.now);
    const [kv, own, pending, news, photos, guestPhotos, contacts, compare, hourEdits, pages, picture, items, members, phones] = await Promise.all([
      getKv(db, 'forecast', 'message', 'status', 'reminders'),
      ownDays(db, today),
      rows(db.prepare('SELECT p.id, p.parent, p.name, p.title, p.body, p.t, q.title AS thread FROM posts p LEFT JOIN posts q ON q.id = p.parent WHERE p.ok = 0 ORDER BY p.t LIMIT 100')),
      rows(db.prepare(NEWS)),
      rows(db.prepare(PHOTOS).bind(60)),
      rows(db.prepare('SELECT id, name, caption, t FROM guest_photos ORDER BY t LIMIT 50')),
      rows(db.prepare('SELECT id, name, reply, body, t FROM contacts ORDER BY t DESC LIMIT 100')),
      rows(db.prepare('SELECT d.*, f.maxC AS saidMax, f.minC AS saidMin, f.icon AS saidIcon, f.text AS saidText FROM days d LEFT JOIN forecasts f ON f.day = d.day WHERE d.day >= ? AND d.day <= ? ORDER BY d.day DESC').bind(addDays(today, -30), addDays(today, -1))),
      editsOf(db, 'hour', ctx.now - HOUR),
      rows(db.prepare('SELECT id, title, body, t, data IS NOT NULL AS picture FROM pages ORDER BY id LIMIT 50')),
      photoOfDay(db),
      rows(db.prepare('SELECT id, kind, title, body, url, t FROM items ORDER BY kind, id LIMIT 300')),
      rows(db.prepare('SELECT id, name, t, (SELECT COUNT(*) FROM post_members p WHERE p.member = m.id) AS posts FROM members m ORDER BY t DESC LIMIT 300')),
      db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(instr(topics, 'news') > 0), 0) AS news FROM phones").first(),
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
    return json({ reminders: { on, deadline, hoursBefore, channels: channelsReady(env) }, days, hours, pages, items, members, phones, compare, pending, news, photos, photoOfDay: picture?.id ?? null, guestPhotos, contacts, message: message?.until > ctx.now ? message : null, connected: kv.status?.value.ok ?? false });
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
  // Registration gives a personal code that is shown once. It is the only way back in.
  '/api/join': async ({ db }, body, ctx, request) => {
    if (body.website) return json({ ok: true });
    const name = text(body.name, 30, 'שם'), plain = plainName(name);
    if (plain.length < 2) throw new Refused('השם קצר מדי.');
    if (/^(מנהל|המנהל|הנהלה|ההנהלה|החזאי|חזאי|ביתרweather|admin|user)$/.test(plain)) throw new Refused('השם הזה שמור לאתר. צריך לבחור שם אחר.');
    await limit(db, 'members', ctx, 3, 5000);
    const code = newCode();
    const { results } = await db.prepare('INSERT OR IGNORE INTO members (name, plain, code, seen, who, t) VALUES (?, ?, ?, ?, ?, ?) RETURNING id').bind(name, plain, codeHash(code), ctx.now, ctx.who, ctx.now).all();
    if (!results.length) throw new Refused('השם הזה כבר תפוס. צריך לבחור שם אחר.', 409);
    return json({ name, code: showCode(code) }, 200, memberCookie(request, code));
  },
  '/api/enter': async ({ db }, body, ctx, request) => {
    const code = cleanCode(body.code), recent = await db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE who = ? AND t > ?').bind(`m${ctx.who}`, ctx.now - HOUR / 4).first();
    if (recent.n >= 8) throw new Refused('יותר מדי ניסיונות. אפשר לנסות שוב בעוד רבע שעה.', 429);
    const member = code.length === 12 && await db.prepare('SELECT name FROM members WHERE code = ?').bind(codeHash(code)).first();
    if (!member) {
      await db.prepare('INSERT INTO attempts (who, t) VALUES (?, ?)').bind(`m${ctx.who}`, ctx.now).run();
      throw new Refused('הקוד לא נכון.', 401);
    }
    return json({ name: member.name }, 200, memberCookie(request, code));
  },
  '/api/leave': async (env, body, ctx, request) => json({ ok: true }, 200, memberCookie(request, '')),
  // Remembers that the answers were seen.
  '/api/seen': async ({ db }, body, ctx, request) => {
    const member = await memberOf(db, request);
    if (member) await db.prepare('UPDATE members SET seen = ? WHERE id = ?').bind(ctx.now, member.id).run();
    return json({ ok: true });
  },
  // Turns phone notifications on for this device, or off when no topic is chosen.
  '/api/push': async ({ db }, body, ctx, request) => {
    const endpoint = pushAddress(body.endpoint), topics = TOPICS.filter((t) => Array.isArray(body.topics) && body.topics.includes(t));
    if (!endpoint) throw new Refused('הדפדפן הזה לא נתמך.');
    if (!topics.length) {
      await db.prepare('DELETE FROM phones WHERE endpoint = ?').bind(endpoint).run();
      return json({ topics });
    }
    const known = await db.prepare('SELECT 1 AS x FROM phones WHERE endpoint = ?').bind(endpoint).first();
    if (!known) await limit(db, 'phones', ctx, 10, 5000);
    const member = await memberOf(db, request);
    // A new phone starts from here, and does not get what was sent before.
    await db.prepare(`INSERT INTO phones (endpoint, topics, member, last, who, t) VALUES (?1, ?2, ?3, COALESCE((SELECT MAX(id) FROM alerts), 0), ?4, ?5)
      ON CONFLICT (endpoint) DO UPDATE SET topics = ?2, member = ?3`).bind(endpoint, topics.join(','), member?.id ?? null, ctx.who, ctx.now).run();
    return json({ topics });
  },
  // What a phone that was woken up should show.
  '/api/push-show': async ({ db }, body) => {
    const row = await db.prepare('SELECT a.title, a.body, a.url, a.topic FROM phones p JOIN alerts a ON a.id = p.last WHERE p.endpoint = ?').bind(pushAddress(body.endpoint) ?? '').first();
    return json(row ?? null);
  },
  '/api/post': async ({ db }, body, ctx, request) => {
    // People never see this field; automatic spam fills it.
    if (body.website) return json({ ok: true });
    const parent = body.parent == null ? null : idOf(body.parent);
    const member = await memberOf(db, request);
    // Someone who gives no name is shown as USER.
    const given = member ? '' : text(body.name, 30, 'שם', false), name = member?.name ?? (given || 'USER');
    if (given && plainName(given) !== 'user' && await db.prepare('SELECT 1 AS x FROM members WHERE plain = ?').bind(plainName(name)).first()) throw new Refused('השם הזה שייך למשתמש רשום. אפשר להיכנס עם הקוד האישי, או לבחור שם אחר.', 409);
    const title = parent ? '' : text(body.title, 90, 'נושא');
    const message = text(body.body, 2000, 'הודעה');
    if (parent && !(await db.prepare('SELECT id FROM posts WHERE id = ? AND ok = 1 AND parent IS NULL').bind(parent).first())) throw new Refused('הדיון לא נמצא.', 404);
    const [mine, waiting] = await Promise.all([
      db.prepare('SELECT COUNT(*) AS n FROM posts WHERE who = ? AND t > ?').bind(ctx.who, ctx.now - HOUR).first(),
      db.prepare('SELECT COUNT(*) AS n FROM posts WHERE ok = 0').first(),
    ]);
    if (mine.n >= 6) throw new Refused('שלחת כמה הודעות בשעה האחרונה. אפשר להמשיך עוד מעט.', 429);
    if (waiting.n >= 500) throw new Refused('יש הרבה הודעות שמחכות לאישור. כדאי לנסות שוב מאוחר יותר.', 503);
    const { id } = await db.prepare('INSERT INTO posts (parent, name, title, body, ok, who, t) VALUES (?, ?, ?, ?, 0, ?, ?) RETURNING id').bind(parent, name, title, message, ctx.who, ctx.now).first();
    if (member) await db.prepare('INSERT OR REPLACE INTO post_members (post, member) VALUES (?, ?)').bind(id, member.id).run();
    return json({ ok: true });
  },
};

function jpeg(value) {
  const data = typeof value === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : '';
  const bytes = Buffer.from(data, 'base64');
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Refused('אפשר להעלות רק תמונה.');
  if (bytes.length > MAX_PHOTO_BYTES) throw new Refused('התמונה גדולה מדי.', 413);
  return data;
}
// Limits what one visitor sends in an hour, and how much may wait for the manager.
async function limit(db, table, ctx, mine, waiting) {
  const row = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(who = ? AND t > ?), 0) AS mine FROM ${table}`).bind(ctx.who, ctx.now - HOUR).first();
  if (row.mine >= mine) throw new Refused('שלחת כמה פעמים בשעה האחרונה. אפשר להמשיך עוד מעט.', 429);
  if (row.n >= waiting) throw new Refused('יש הרבה פניות שמחכות. כדאי לנסות שוב מאוחר יותר.', 503);
}
const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
Object.assign(POST, {
  '/api/contact': async ({ db }, body, ctx) => {
    if (body.website) return json({ ok: true });
    const name = text(body.name, 30, 'שם'), reply = text(body.reply, 80, 'דרך לחזור אליך', false), message = text(body.body, 2000, 'הודעה');
    await limit(db, 'contacts', ctx, 3, 300);
    await db.prepare('INSERT INTO contacts (name, reply, body, who, t) VALUES (?, ?, ?, ?, ?)').bind(name, reply, message, ctx.who, ctx.now).run();
    return json({ ok: true });
  },
  // How it feels outside now, from -3 (freezing) to 3 (very hot). One answer an hour for each visitor.
  '/api/feel': async ({ db }, body, ctx) => {
    if (!Number.isInteger(body.v) || Math.abs(body.v) > 3) throw new Refused('ההצבעה לא תקינה.');
    await db.batch([
      db.prepare("DELETE FROM votes WHERE kind = 'feel' AND (t < ? OR (who = ? AND t > ?))").bind(ctx.now - 48 * HOUR, ctx.who, ctx.now - HOUR),
      db.prepare("INSERT OR REPLACE INTO votes (kind, k, who, v, t) VALUES ('feel', ?, ?, ?, ?)").bind(String(Math.floor(ctx.now / HOUR)), ctx.who, body.v, ctx.now),
    ]);
    return json(await feelNow(db, ctx.now));
  },
  // One vote a day for each visitor and subject; voting again replaces it.
  '/api/vote': async ({ db }, body, ctx) => {
    const today = dayOf(ctx.now), { kind, k, v } = body;
    const fine = kind === 'season' ? SEASONS.includes(k) && v === 1
      : (v === 1 || v === -1) && (kind === 'wear' ? k === today : kind === 'day' && typeof k === 'string' && /^\d{4}-\d\d-\d\d$/.test(k) && k >= today && k <= addDays(today, 6));
    if (!fine) throw new Refused('ההצבעה לא תקינה.');
    const work = [db.prepare('INSERT OR REPLACE INTO votes (kind, k, who, v, t) VALUES (?, ?, ?, ?, ?)').bind(kind, k, ctx.who, v, ctx.now)];
    if (kind === 'season') work.unshift(db.prepare("DELETE FROM votes WHERE kind = 'season' AND who = ?").bind(ctx.who));
    await db.batch(work);
    if (kind === 'season') return json({ ok: true });
    return json(tally(await rows(db.prepare(VOTES).bind(kind, k)))[k]);
  },
});

// Kinds of the manager's content, and whether each needs an address.
const ITEMS = { live: true, video: true, route: false, faq: false, social: true };
function link(value, required) {
  const clean = text(value, 500, 'קישור', required);
  if (!clean) return '';
  let url = null;
  try { url = new URL(clean); } catch { /* refused below */ }
  if (url?.protocol !== 'https:') throw new Refused('הקישור צריך להתחיל ב-https://');
  return url.href;
}

const ADMIN_POST = {
  '/api/admin/item': async ({ db }, body, ctx) => {
    if (!Object.hasOwn(ITEMS, body.kind ?? '')) throw new Refused('צריך לבחור סוג.');
    const values = [body.kind, text(body.title, 200, 'כותרת'), text(body.body, 4000, 'תוכן', body.kind === 'faq'), link(body.url, ITEMS[body.kind]), ctx.now];
    if (body.id != null) await changed(db.prepare('UPDATE items SET kind = ?, title = ?, body = ?, url = ?, t = ? WHERE id = ? RETURNING id').bind(...values, idOf(body.id)));
    else {
      if ((await db.prepare('SELECT COUNT(*) AS n FROM items').first()).n >= 300) throw new Refused('אפשר עד 300 פריטים. כדי להוסיף צריך למחוק פריט ישן.');
      await db.prepare('INSERT INTO items (kind, title, body, url, t) VALUES (?, ?, ?, ?, ?)').bind(...values).run();
    }
    return json({ ok: true });
  },
  '/api/admin/item-delete': async ({ db }, body) => {
    await db.prepare('DELETE FROM items WHERE id = ?').bind(idOf(body.id)).run();
    return json({ ok: true });
  },
  // Pops a news item up again from this moment, also for visitors who closed it, or stops it.
  '/api/admin/news-pop': async ({ db }, body, ctx) => {
    await changed(db.prepare('UPDATE news SET pop = ? WHERE id = ? RETURNING id').bind(body.on ? ctx.now : 0, idOf(body.id)));
    return json({ ok: true });
  },
  '/api/admin/guest-photo-approve': async ({ db }, body, ctx) => {
    const id = idOf(body.id);
    await db.batch([
      db.prepare("INSERT INTO photos (caption, data, t) SELECT caption || ' (צילום: ' || name || ')', data, ? FROM guest_photos WHERE id = ?").bind(ctx.now, id),
      db.prepare('DELETE FROM guest_photos WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  },
  '/api/admin/guest-photo-delete': async ({ db }, body) => {
    await db.prepare('DELETE FROM guest_photos WHERE id = ?').bind(idOf(body.id)).run();
    return json({ ok: true });
  },
  '/api/admin/contact-delete': async ({ db }, body) => {
    await db.prepare('DELETE FROM contacts WHERE id = ?').bind(idOf(body.id)).run();
    return json({ ok: true });
  },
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
    if (body.id != null) await changed(db.prepare('UPDATE news SET title = ?, body = ?, pop = CASE WHEN ? = 0 THEN 0 ELSE MAX(pop, 1) END WHERE id = ? RETURNING id').bind(...values, idOf(body.id)));
    else await db.prepare('INSERT INTO news (title, body, pop, t) VALUES (?, ?, ?, ?)').bind(...values, ctx.now).run();
    if (body.push) await addAlert(db, { topic: 'news', title: values[0], body: values[1], url: '/news' }, ctx.now).run();
    return json({ ok: true });
  },
  // Sends a news item to every phone that asked for news.
  '/api/admin/news-push': async ({ db }, body, ctx) => {
    const item = await changed(db.prepare('SELECT title, body FROM news WHERE id = ?').bind(idOf(body.id)));
    await addAlert(db, { topic: 'news', ...item, url: '/news' }, ctx.now).run();
    return json({ ok: true });
  },
  // A lost code cannot be read, only replaced.
  '/api/admin/member-code': async ({ db }, body) => {
    const code = newCode();
    await changed(db.prepare('UPDATE members SET code = ? WHERE id = ? RETURNING id').bind(codeHash(code), idOf(body.id)));
    return json({ code: showCode(code) });
  },
  // The messages stay in the forum; only the registration is removed.
  '/api/admin/member-delete': async ({ db }, body) => {
    const id = idOf(body.id);
    await db.batch([db.prepare('DELETE FROM members WHERE id = ?').bind(id), db.prepare('DELETE FROM post_members WHERE member = ?').bind(id), db.prepare('UPDATE phones SET member = NULL WHERE member = ?').bind(id), db.prepare('DELETE FROM alerts WHERE member = ?').bind(id)]);
    return json({ ok: true });
  },
  '/api/admin/news-delete': async ({ db }, body) => {
    const id = idOf(body.id);
    await db.batch([db.prepare('DELETE FROM news WHERE id = ?').bind(id), db.prepare('DELETE FROM news_photos WHERE news = ?').bind(id)]);
    return json({ ok: true });
  },
  // One uploaded photo beside a news item. No photo removes it.
  '/api/admin/news-photo': async ({ db }, body) => {
    const id = idOf(body.id);
    if (body.photo === null) await db.prepare('DELETE FROM news_photos WHERE news = ?').bind(id).run();
    else {
      const { results } = await db.prepare('INSERT OR REPLACE INTO news_photos (news, photo) SELECT n.id, p.id FROM news n, photos p WHERE n.id = ? AND p.id = ? RETURNING news').bind(id, idOf(body.photo)).all();
      if (!results.length) throw new Refused('הפריט לא נמצא.', 404);
    }
    return json({ ok: true });
  },
  '/api/admin/photo-of-day': async ({ db }, body, ctx) => {
    if (body.id === null) await db.prepare("DELETE FROM kv WHERE k = 'photoOfDay'").run();
    else {
      if (!await db.prepare('SELECT id FROM photos WHERE id = ?').bind(idOf(body.id)).first()) throw new Refused('הפריט לא נמצא.', 404);
      await putKv(db, 'photoOfDay', body.id, ctx.now);
    }
    return json({ ok: true });
  },
  '/api/admin/photo': async ({ db }, body, ctx) => {
    await db.prepare('INSERT INTO photos (caption, data, t) VALUES (?, ?, ?)').bind(text(body.caption, 120, 'כיתוב'), jpeg(body.data), ctx.now).run();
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
    const id = idOf(body.id);
    // SQLite may give a deleted id to a new photo, so nothing may still point to it.
    await db.batch([db.prepare('DELETE FROM photos WHERE id = ?').bind(id), db.prepare('DELETE FROM news_photos WHERE photo = ?').bind(id), db.prepare("DELETE FROM kv WHERE k = 'photoOfDay' AND v = ?").bind(String(id))]);
    return json({ ok: true });
  },
  '/api/admin/post-approve': async ({ db }, body, ctx) => {
    const id = idOf(body.id);
    const post = await db.prepare('UPDATE posts SET ok = 1 WHERE id = ? AND ok = 0 RETURNING parent, name, body').bind(id).first();
    if (post?.parent) {
      // Registered visitors who took part in the discussion hear about the new answer, except the one who wrote it.
      const others = await rows(db.prepare(`SELECT DISTINCT m.member, (SELECT title FROM posts WHERE id = ?1) AS title FROM post_members m JOIN posts p ON p.id = m.post
        WHERE p.ok = 1 AND (p.id = ?1 OR p.parent = ?1) AND m.member NOT IN (SELECT member FROM post_members WHERE post = ?2) LIMIT 100`).bind(post.parent, id));
      if (others.length) await db.batch(others.map((o) => addAlert(db, { topic: 'replies', member: o.member, title: `תגובה חדשה: ${o.title}`, body: `${post.name}: ${post.body}`, url: `/forum?id=${post.parent}` }, ctx.now)));
    }
    return json({ ok: true });
  },
  '/api/admin/post-delete': async ({ db }, body) => {
    const id = idOf(body.id);
    await db.batch([
      db.prepare('DELETE FROM post_members WHERE post IN (SELECT id FROM posts WHERE id = ?1 OR parent = ?1)').bind(id),
      db.prepare('DELETE FROM alerts WHERE url = ?').bind(`/forum?id=${id}`),
      db.prepare('DELETE FROM posts WHERE id = ?1 OR parent = ?1').bind(id),
    ]);
    return json({ ok: true });
  },
};

// Published posts of any age, for the manager to find and delete.
ADMIN_GET['/api/admin/posts'] = async ({ db }, url) => {
  const page = Math.min(1000, Math.max(0, Math.trunc(Number(url.searchParams.get('page'))) || 0));
  const list = await rows(db.prepare(`SELECT p.id, p.parent, p.name, p.title, p.body, p.t, q.title AS thread FROM posts p LEFT JOIN posts q ON q.id = p.parent
    WHERE p.ok = 1 AND (?1 = '%%' OR p.title LIKE ?1 ESCAPE '!' OR p.body LIKE ?1 ESCAPE '!' OR p.name LIKE ?1 ESCAPE '!') ORDER BY p.t DESC LIMIT ?2 OFFSET ?3`).bind(like(url), FORUM_PAGE + 1, page * FORUM_PAGE));
  return json({ posts: list.slice(0, FORUM_PAGE), more: list.length > FORUM_PAGE });
};
ADMIN_GET['/api/admin/guest-photo'] = async ({ db }, url) => {
  const row = await db.prepare('SELECT data FROM guest_photos WHERE id = ?').bind(idOf(Number(url.searchParams.get('id')))).first();
  if (!row) throw new Refused('הפריט לא נמצא.', 404);
  return new Response(Buffer.from(row.data, 'base64'), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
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
