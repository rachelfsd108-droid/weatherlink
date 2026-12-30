// Phone notifications (Web Push). A push carries no text: the phone wakes up and asks the site what to show.
import { isRest } from './notify.mjs';

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const TOPICS = ['news', 'rain', 'replies'];
// How long a notification is still worth sending, and how many go out in one run. The free plan allows 50 requests a run, shared with the collection.
const FRESH = { news: DAY, rain: HOUR, replies: DAY }, BATCH = 35;
const day = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(t));
const hourOf = (t) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(new Date(t)));
const b64 = (bytes) => Buffer.from(bytes).toString('base64url');

export const PUSH_SCHEMA = [
  // Ids are never used again, because every phone remembers the last one it got. member is set for a notification to one person.
  'CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT NOT NULL, member INTEGER, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT NOT NULL, t INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS phones (endpoint TEXT PRIMARY KEY, topics TEXT NOT NULL, member INTEGER, last INTEGER NOT NULL, who TEXT NOT NULL, t INTEGER NOT NULL)',
];

// Only the push services of the browsers, so the site can never be made to call another address.
export function pushAddress(value) {
  let url = null;
  try { url = new URL(value); } catch { return null; }
  const known = url.hostname === 'fcm.googleapis.com' || ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'].some((h) => url.hostname.endsWith(h));
  return url.protocol === 'https:' && known && !url.port && !url.username && url.href.length <= 1000 ? url.href : null;
}

// Nothing is sent on Shabbat and holidays, from 40 minutes before sunset on the eve until an hour after sunset at the end.
export function quiet(now, sunsets = []) {
  const today = day(now), sunset = sunsets.find((t) => t && day(t) === today);
  const tomorrow = isRest(day(now + DAY));
  if (isRest(today)) return tomorrow || (sunset ? now < sunset + HOUR : hourOf(now) < 21);
  return tomorrow && (sunset ? now > sunset - HOUR * 2 / 3 : hourOf(now) >= 15);
}

// The site's own key pair is made on first use and stays in the database.
export async function pushKeys(db) {
  const read = async () => { const row = await db.prepare("SELECT v FROM kv WHERE k = 'pushKeys'").first(); return row && JSON.parse(row.v); };
  const kept = await read();
  if (kept) return kept;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const made = { pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), jwk: await crypto.subtle.exportKey('jwk', pair.privateKey) };
  await db.prepare("INSERT OR IGNORE INTO kv (k, v, t) VALUES ('pushKeys', ?, ?)").bind(JSON.stringify(made), Date.now()).run();
  return read();
}
async function pass(keys, key, origin, now, contact) {
  const part = (o) => b64(JSON.stringify(o));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact })}`;
  return `vapid t=${body}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body)))}, k=${keys.pub}`;
}

export const addAlert = (db, { topic, member = null, title, body = '', url }, now) =>
  db.prepare('INSERT INTO alerts (topic, member, title, body, url, t) VALUES (?, ?, ?, ?, ?, ?)').bind(topic, member, title, body.slice(0, 160), url, now);

// Sends what is waiting, a batch in each run, so everyone gets it within a few runs.
export async function deliver(env, sunsets, now) {
  const { db } = env;
  if (quiet(now, sunsets)) return;
  const night = hourOf(now) >= 22 || hourOf(now) < 7;
  const fresh = TOPICS.filter((t) => !night || t === 'news').map((t) => `(a.topic = '${t}' AND a.t > ${now - FRESH[t]})`).join(' OR ');
  const { results } = await db.prepare(`SELECT p.endpoint, MAX(a.id) AS id FROM phones p JOIN alerts a ON a.id > p.last AND (${fresh})
    AND (a.member IS NULL OR a.member = p.member) AND instr(p.topics, a.topic) > 0 GROUP BY p.endpoint LIMIT ${BATCH}`).all();
  if (!results.length) return;
  const keys = await pushKeys(db), passes = {};
  const key = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  for (const { origin } of results.map((r) => new URL(r.endpoint))) passes[origin] ??= await pass(keys, key, origin, now, env.SITE_URL ?? 'https://weatherlink.rachel-fsd108.workers.dev');
  // Marked before sending: a phone that wakes up asks at once, and a failure must not repeat the notification forever.
  await db.batch(results.map((r) => db.prepare('UPDATE phones SET last = ? WHERE endpoint = ?').bind(r.id, r.endpoint)));
  const gone = (await Promise.all(results.map(async ({ endpoint }) => {
    try {
      const res = await (env.fetchImpl ?? fetch)(endpoint, { method: 'POST', headers: { TTL: '7200', Urgency: 'normal', Authorization: passes[new URL(endpoint).origin] }, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
      await res.body?.cancel();
      if (!res.ok && ![404, 410].includes(res.status)) console.error(`Push: ${res.status}`);
      return [404, 410].includes(res.status) ? endpoint : null;
    } catch (err) { console.error(`Push: ${err.name}`); return null; }
  }))).filter(Boolean);
  if (gone.length) await db.batch(gone.map((e) => db.prepare('DELETE FROM phones WHERE endpoint = ?').bind(e)));
  await db.prepare('DELETE FROM alerts WHERE t < ?').bind(now - 7 * DAY).run();
}
