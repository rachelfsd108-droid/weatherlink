// Synthetic data only: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { toRows } from './forecast.mjs';
import { collect, dayOf, handle, remind, notifyPhones } from './core.mjs';
import { quiet } from './push.mjs';
import { dueNow, isRest } from './notify.mjs';
import { openDb } from './sqlite.mjs';
import { createClient, toMetric } from './weatherlink.mjs';

test('converts to metric and keeps missing sensors null', () => {
  const r = toMetric({
    sensors: [
      { data: [{ ts: 1700000000, temp: 50, hum: 80, wind_speed_last: 10, rainfall_daily_mm: 0 }] },
      { data: [{ ts: 1700000060, bar_sea_level: 30 }] },
    ],
  });
  assert.equal(r.temperatureC, 10);
  assert.equal(r.windKmh, 16.1);
  assert.equal(r.pressureHpa, 1015.9);
  assert.equal(r.rainTodayMm, 0);
  assert.equal(r.uvIndex, null);
  assert.equal(r.measuredAt, new Date(1700000060 * 1000).toISOString());
});

test('reads the older station field names', () => {
  const r = toMetric({ sensors: [{ data: [{ ts: 1, temp_out: 32, hum_out: 60, wind_dir: 270 }] }] });
  assert.equal(r.temperatureC, 0);
  assert.equal(r.humidityPct, 60);
  assert.equal(r.windDirDeg, 270);
});

test('retries once after a network failure', async () => {
  let calls = 0;
  const client = createClient({
    apiKey: 'k',
    apiSecret: 's',
    fetchImpl: async () => {
      if (++calls === 1) throw new TypeError('fetch failed');
      return new Response('{"stations":[]}');
    },
  });
  assert.deepEqual(await client.stations(), []);
  assert.equal(calls, 2);
});

test('sends the secret in the header, never in the URL', async () => {
  let seen;
  const client = createClient({
    apiKey: 'k',
    apiSecret: 'fake-secret',
    fetchImpl: async (url, init) => {
      seen = { url: String(url), init };
      return new Response('{"stations":[]}');
    },
  });
  assert.deepEqual(await client.stations(), []);
  assert.equal(seen.init.headers['X-Api-Secret'], 'fake-secret');
  assert.ok(!seen.url.includes('fake-secret'));
});

test('forecast arrays become rows with times in milliseconds', () => {
  const rows = toRows({ time: [10, 20], temperature_2m: [5, null], sunrise: [11, 21] }, { temperatureC: 'temperature_2m', sunrise: 'sunrise' });
  assert.deepEqual(rows, [
    { t: 10_000, temperatureC: 5, sunrise: 11_000 },
    { t: 20_000, temperatureC: null, sunrise: 21_000 },
  ]);
});

const NOW = Date.parse('2026-12-29T12:00:00Z');
const PASSWORD = 'synthetic-password';
const ORIGIN = 'https://site.example';

function fakeFetch(ts) {
  return async (url) => {
    const { pathname, hostname } = new URL(url);
    if (hostname === 'api.open-meteo.com') {
      const t0 = Math.floor(NOW / 1000), fill = (v) => Array(7).fill(v);
      return Response.json({
        hourly: { time: [t0], temperature_2m: [9], weather_code: [61] },
        daily: { time: Array.from({ length: 7 }, (_, i) => t0 + i * 86400), temperature_2m_max: fill(13), temperature_2m_min: fill(7), weather_code: fill(3), sunrise: fill(t0), sunset: fill(t0) },
      });
    }
    if (pathname.endsWith('/stations')) return Response.json({ stations: [{ station_id: 1, station_name: 'x' }] });
    return Response.json({ sensors: [{ data: [{ ts: ts / 1000, temp: 50, rainfall_daily_mm: 4 }] }] });
  };
}
function site() {
  const env = { db: openDb(':memory:'), ADMIN_PASSWORD: PASSWORD, WEATHERLINK_API_KEY: 'k', WEATHERLINK_API_SECRET: 's', fetchImpl: fakeFetch(NOW) };
  const call = async (path, { body, cookie, origin = ORIGIN, ...ctx } = {}) => {
    const headers = { ...(body ? { 'content-type': 'application/json', origin } : {}), ...(cookie ? { cookie } : {}) };
    const res = await handle(new Request(ORIGIN + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) }), env, { ip: '1.1.1.1', now: NOW, ...ctx });
    return { status: res.status, res, data: res.headers.get('content-type')?.includes('json') ? await res.json() : null };
  };
  const login = async () => (await call('/api/login', { body: { password: PASSWORD } })).res.headers.get('set-cookie').split(';')[0];
  return { env, call, login };
}

test('collects a reading once, with daily totals and charts', async () => {
  const { env, call } = site();
  await collect(env, NOW);
  await collect(env, NOW + 300_000);
  const { data } = await call('/api/home');
  assert.equal(data.current.temperatureC, 10);
  assert.equal(data.measuredToday.n, 1);
  assert.equal(data.measuredToday.rainMm, 4);
  assert.equal(data.connected, true);
  for (const hours of [24, 168, 720]) assert.equal((await call(`/api/history?hours=${hours}`)).data.length, 1);
});

test('the forecaster replaces the computed forecast, and only today onward', async () => {
  const { env, call, login } = site();
  await collect(env, NOW);
  const cookie = await login();
  const day = dayOf(NOW + 86_400_000);
  const entry = { day, maxC: 15, minC: 6, icon: 'sun', text: 'נעים' };
  assert.equal((await call('/api/admin/forecast', { body: { days: [entry] }, cookie })).status, 200);
  const { ahead } = (await call('/api/home')).data;
  // Visitors must not be able to tell a written day from a computed one.
  assert.equal(ahead.length, 7);
  assert.deepEqual(new Set(ahead.map((d) => Object.keys(d).join())).size, 1);
  assert.ok(ahead.every((d) => !('by' in d) && !('code' in d) && d.text));
  assert.equal(ahead[1].maxC, 15);
  assert.equal((await call('/api/admin/forecast', { body: { days: [{ ...entry, day: '2026-12-28' }] }, cookie })).status, 400);
  assert.equal((await call('/api/admin/forecast', { body: { days: [{ ...entry, minC: 20 }] }, cookie })).status, 400);
  await collect(env, NOW + 86_400_000);
  const { days } = (await call('/api/archive?month=2026-12', { now: NOW + 86_400_000 })).data;
  assert.equal(days.length, 1);
});

test('the forecaster changes single values, and everything else stays computed', async () => {
  const { env, call, login } = site();
  await collect(env, NOW);
  const cookie = await login(), day = dayOf(NOW + 86_400_000);
  const save = (path, body) => call(`/api/admin/${path}`, { body, cookie });
  const before = (await call('/api/home')).data.ahead;
  assert.equal((await save('forecast', { days: [{ day, maxC: 15, rainChance: 80 }] })).status, 200);
  const { ahead } = (await call('/api/home')).data;
  assert.deepEqual([ahead[1].maxC, ahead[1].minC, ahead[1].icon, ahead[1].rainChance], [15, before[1].minC, before[1].icon, 80]);
  assert.deepEqual(ahead.toSpliced(1, 1), before.toSpliced(1, 1));
  let state = (await call('/api/admin/state', { cookie })).data;
  assert.equal(state.days[1].own.minC, null);
  assert.equal(state.days[2].own, null);
  // A lone value may not cross the computed one, and an emptied day is computed again.
  assert.equal((await save('forecast', { days: [{ day, minC: 14 }] })).status, 400);
  assert.equal((await save('forecast', { days: [{ day }] })).status, 200);
  assert.deepEqual((await call('/api/home')).data.ahead, before);

  const { t } = state.hours[0], [hour] = (await call('/api/home')).data.hourly;
  assert.equal((await save('hours', { hours: [{ t, temperatureC: 4, icon: 'snow' }] })).status, 200);
  const [changed] = (await call('/api/home')).data.hourly;
  assert.deepEqual([changed.temperatureC, changed.code, changed.rainChance], [4, 73, hour.rainChance]);
  assert.ok(!('own' in changed) && !('icon' in changed));
  for (const bad of [{ t: t + 1, temperatureC: 4 }, { t, temperatureC: 99 }, { t, icon: 'wind' }, { t: t - 86_400_000, temperatureC: 4 }]) assert.equal((await save('hours', { hours: [bad] })).status, 400);
  assert.equal((await call('/api/admin/hours', { body: { hours: [{ t }] } })).status, 401);
  assert.equal((await save('hours', { hours: [{ t }] })).status, 200);
  assert.deepEqual((await call('/api/home')).data.hourly[0], hour);
});

test('the manager adds, edits and deletes news, captions and pages', async () => {
  const { call, login } = site(), cookie = await login();
  const save = (path, body) => call(`/api/admin/${path}`, { body, cookie });
  const state = async () => (await call('/api/admin/state', { cookie })).data;
  await save('news', { title: 'ישן', body: '', pop: true });
  const [{ id }] = (await state()).news;
  assert.equal((await save('news', { id, title: 'חדש', body: 'x', pop: false })).status, 200);
  assert.deepEqual((await state()).news.map((n) => [n.title, n.pop]), [['חדש', 0]]);
  assert.equal((await save('news', { id: 99, title: 'x' })).status, 404);
  const data = Buffer.from([0xff, 0xd8, 0xff, 1]).toString('base64');
  await save('photo', { caption: 'א', data });
  const photo = (await state()).photos[0].id;
  assert.equal((await save('photo-caption', { id: photo, caption: 'ב' })).status, 200);
  assert.equal((await state()).photos[0].caption, 'ב');

  const page = (await save('page', { title: 'דף', body: '<b>טקסט</b>', data })).data.id;
  assert.deepEqual((await call('/api/pages')).data, [{ id: page, title: 'דף' }]);
  assert.equal((await call(`/api/page-photo?id=${page}`)).status, 200);
  await save('page', { id: page, title: 'דף 2', body: 'y' });
  assert.equal((await call(`/api/page?id=${page}`)).data.picture, 1);
  await save('page', { id: page, title: 'דף 2', body: 'y', removePicture: true });
  assert.equal((await call(`/api/page-photo?id=${page}`)).status, 404);
  assert.equal((await call('/api/admin/page', { body: { title: 'x' } })).status, 401);
  await save('page-delete', { id: page });
  assert.equal((await call(`/api/page?id=${page}`)).status, 404);
});

test('managing needs a login: no cookie, forged, expired or cross-site is refused', async () => {
  const { call, login } = site();
  const body = { title: 'x' };
  assert.equal((await call('/api/admin/state')).status, 401);
  assert.equal((await call('/api/admin/news', { body })).status, 401);
  assert.equal((await call('/api/admin/news', { body, cookie: `admin=${NOW + 1e9}.${'0'.repeat(64)}` })).status, 401);
  const cookie = await login();
  assert.equal((await call('/api/admin/news', { body, cookie })).status, 200);
  assert.equal((await call('/api/admin/news', { body, cookie, origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('/api/admin/state', { cookie, now: NOW + 31 * 86_400_000 })).status, 401);
});

test('login: guesses are limited, and a short password is never accepted', async () => {
  const { env, call } = site();
  for (let i = 0; i < 8; i++) assert.equal((await call('/api/login', { body: { password: 'wrong' } })).status, 401);
  assert.equal((await call('/api/login', { body: { password: PASSWORD } })).status, 429);
  env.ADMIN_PASSWORD = 'short';
  assert.equal((await call('/api/login', { body: { password: 'short' } })).status, 503);
});

test('forum posts stay hidden until approved', async () => {
  const { call, login } = site();
  const post = { name: 'א', title: 'גשם', body: 'יורד' };
  assert.equal((await call('/api/post', { body: post })).status, 200);
  assert.equal((await call('/api/forum')).data.threads.length, 0);
  assert.equal((await call('/api/thread?id=1')).status, 404);
  assert.equal((await call('/api/post', { body: { ...post, parent: 1 } })).status, 404);
  const cookie = await login();
  assert.equal((await call('/api/admin/state', { cookie })).data.pending.length, 1);
  await call('/api/admin/post-approve', { body: { id: 1 }, cookie });
  await call('/api/post', { body: { ...post, parent: 1 } });
  assert.equal((await call('/api/thread?id=1')).data.replies.length, 0);
  await call('/api/admin/post-approve', { body: { id: 2 }, cookie });
  assert.equal((await call('/api/thread?id=1')).data.replies.length, 1);
  assert.equal((await call('/api/forum')).data.threads[0].replies, 1);
  for (let i = 0; i < 4; i++) await call('/api/post', { body: post });
  assert.equal((await call('/api/post', { body: post })).status, 429);
});

test('photos: only a real JPEG is stored and served', async () => {
  const { call, login } = site();
  const cookie = await login();
  const send = (bytes) => call('/api/admin/photo', { body: { caption: 'x', data: Buffer.from(bytes).toString('base64') }, cookie });
  assert.equal((await send('<svg onload=1>')).status, 400);
  assert.equal((await send([0xff, 0xd8, 0xff, 1])).status, 200);
  const { res } = await call('/photo/1');
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  assert.equal((await res.arrayBuffer()).byteLength, 4);
});

test('reminders: Shabbat and holidays are silent, and their eve moves to midday', () => {
  for (const day of ['2027-01-02', '2026-09-13', '2026-09-21', '2027-04-22', '2027-06-11']) assert.ok(isRest(day), day);
  assert.ok(!isRest('2026-12-29'));
  const at = (iso) => dueNow(Date.parse(iso), iso.slice(0, 10));
  assert.deepEqual(at('2026-12-29T15:00:00Z'), { stage: 'early', days: ['2026-12-30'], deadline: '20:00' });
  assert.equal(at('2026-12-29T17:45:00Z').stage, 'last');
  assert.equal(at('2026-12-29T18:00:00Z').stage, 'auto');
  assert.equal(at('2026-12-29T16:00:00Z'), null);
  assert.equal(at('2027-01-01T18:00:00Z'), null);
  assert.deepEqual(at('2027-01-01T09:45:00Z'), { stage: 'last', days: ['2027-01-02', '2027-01-03'], deadline: '12:00' });
  assert.equal(at('2027-01-02T18:00:00Z'), null);
});

test('reminders: once per channel, a failed one is retried, and a filled day is left alone', async () => {
  const { env, call, login } = site();
  const calls = [];
  let mailStatus = 500;
  Object.assign(env, { WHATSAPP_PHONE: '1', WHATSAPP_APIKEY: 'k', RESEND_API_KEY: 'r', MANAGER_EMAIL: 'a@example.com', fetchImpl: async (url) => {
    const { hostname } = new URL(url);
    calls.push(hostname);
    return new Response('', { status: hostname.includes('resend') ? mailStatus : 200 });
  } });
  const t = Date.parse('2026-12-29T15:00:00Z');
  await remind(env, t);
  mailStatus = 200;
  await remind(env, t + 300_000);
  await remind(env, t + 600_000);
  assert.deepEqual(calls.sort(), ['api.callmebot.com', 'api.resend.com', 'api.resend.com']);
  const cookie = await login();
  await call('/api/admin/forecast', { body: { days: [{ day: '2026-12-30', maxC: 14, minC: 7, icon: 'sun' }] }, cookie });
  await remind(env, Date.parse('2026-12-29T17:45:00Z'));
  assert.equal(calls.length, 3);
  const { reminders } = (await call('/api/admin/state', { cookie })).data;
  assert.deepEqual(reminders, { on: true, deadline: '20:00', hoursBefore: 3, channels: { whatsapp: true, mail: true } });
  assert.equal((await call('/api/admin/reminders', { body: { on: true, deadline: '25:00', hoursBefore: 3 }, cookie })).status, 400);
  assert.equal((await call('/api/admin/reminders', { body: { on: false, deadline: '19:00', hoursBefore: 2 }, cookie })).status, 200);
  await remind(env, Date.parse('2026-12-30T15:00:00Z'));
  assert.equal(calls.length, 3);
});

test('votes: one per visitor and day, and only for days that are still ahead', async () => {
  const { env, call } = site();
  await collect(env, NOW);
  const day = dayOf(NOW);
  const vote = (body, ip) => call('/api/vote', { body, ip });
  await vote({ kind: 'day', k: day, v: 1 });
  assert.deepEqual((await vote({ kind: 'day', k: day, v: -1 })).data, { up: 0, down: 1 });
  assert.deepEqual((await vote({ kind: 'day', k: day, v: 1 }, '2.2.2.2')).data, { up: 1, down: 1 });
  assert.deepEqual((await call('/api/home')).data.ahead[0].votes, { up: 1, down: 1 });
  for (const bad of [{ kind: 'day', k: '2026-01-01', v: 1 }, { kind: 'day', k: day, v: 50 }, { kind: 'x', k: day, v: 1 }, { kind: 'season', k: 'x', v: 1 }]) assert.equal((await vote(bad)).status, 400);
  await vote({ kind: 'season', k: 'winter', v: 1 });
  await vote({ kind: 'season', k: 'summer', v: 1 });
  assert.deepEqual((await call('/api/votes')).data.season, { summer: 1 });
});

test('only the manager uploads photos; older visitor photos and messages still wait', async () => {
  const { env, call, login } = site();
  const data = Buffer.from([0xff, 0xd8, 0xff, 1]).toString('base64');
  assert.equal((await call('/api/photo', { body: { name: 'דן', caption: 'ענן', data } })).status, 404);
  assert.equal((await call('/api/admin/photo', { body: { caption: 'ענן', data } })).status, 401);
  await env.db.prepare("INSERT INTO guest_photos (name, caption, data, who, t) VALUES ('דן', 'ענן', ?, 'x', 1)").bind(data).run();
  assert.equal((await call('/api/photos')).data.length, 0);
  assert.equal((await call('/api/admin/guest-photo?id=1')).status, 401);
  const cookie = await login();
  assert.equal((await call('/api/admin/guest-photo?id=1', { cookie })).res.headers.get('content-type'), 'image/jpeg');
  await call('/api/admin/guest-photo-approve', { body: { id: 1 }, cookie });
  assert.equal((await call('/api/photos')).data[0].caption, 'ענן (צילום: דן)');
  for (let i = 0; i < 3; i++) assert.equal((await call('/api/contact', { body: { name: 'דן', body: 'שלום' } })).status, 200);
  assert.equal((await call('/api/contact', { body: { name: 'דן', body: 'שלום' } })).status, 429);
  assert.equal((await call('/api/admin/state', { cookie })).data.contacts.length, 3);
});

test('climate: season totals, records and the long-term average so far', async () => {
  const { env, call } = site();
  await collect(env, NOW);
  const { data } = await call('/api/climate');
  assert.equal(data.seasons[0].start, '2026-09-01');
  assert.equal(data.seasons[0].rainMm, 4);
  assert.equal(data.records.hot.v, 10);
  assert.ok(data.soFar.rainMm > 160 && data.soFar.rainMm < 172, data.soFar.rainMm);
  assert.equal(Math.round(data.normals.reduce((a, n) => a + n.rainMm, 0)), 526);
  assert.equal(data.yearly.tempC.length, 76);
  assert.equal((await call('/api/cities')).data.cities.length, 0);
});

test('forum: the list carries the latest answers, and a writer without a name is USER', async () => {
  const { call, login } = site();
  await call('/api/post', { body: { title: 'יורד גשם?', body: 'אצלי יבש' } });
  const cookie = await login();
  await call('/api/admin/post-approve', { body: { id: 1 }, cookie });
  await call('/api/post', { body: { parent: 1, body: 'גם אצלי' } });
  await call('/api/admin/post-approve', { body: { id: 2 }, cookie });
  const [thread] = (await call('/api/forum')).data.threads;
  assert.equal(thread.name, 'USER');
  assert.equal(thread.body, 'אצלי יבש');
  assert.deepEqual(thread.answers.map((a) => [a.name, a.body]), [['USER', 'גם אצלי']]);
  assert.equal((await call('/api/join', { body: { name: 'user' } })).status, 400);
});

test('forum: old discussions are paged, searchable, open to replies, and deletable', async () => {
  const { env, call, login } = site();
  const cookie = await login();
  await call('/api/me');
  const add = (parent, title, body, t) => env.db.prepare('INSERT INTO posts (parent, name, title, body, ok, who, t) VALUES (?, ?, ?, ?, 1, ?, ?)').bind(parent, 'דן', title, body, 'w', t).run();
  for (let i = 1; i <= 25; i++) await add(null, `דיון ${i}`, i === 1 ? '100% שלג' : 'גשם', NOW - (26 - i) * 86_400_000);
  const list = async (q) => (await call(`/api/forum?${q}`)).data;
  const first = await list(''), second = await list('page=1');
  assert.deepEqual([first.threads.length, first.more, second.threads.length, second.more], [20, true, 5, false]);
  assert.equal(first.threads[0].title, 'דיון 25');
  assert.deepEqual((await list(`q=${encodeURIComponent('100%')}`)).threads.map((t) => t.title), ['דיון 1']);
  assert.equal((await list(`q=${encodeURIComponent('_')}`)).threads.length, 0);
  // An approved reply brings an old discussion back to the top.
  assert.equal((await call('/api/post', { body: { name: 'רות', body: 'גם אצלי', parent: 1 } })).status, 200);
  assert.equal((await list('')).threads[0].title, 'דיון 25');
  await call('/api/admin/post-approve', { body: { id: 26 }, cookie });
  assert.equal((await list('')).threads[0].title, 'דיון 1');
  assert.equal((await call('/api/admin/posts')).status, 401);
  assert.equal((await call(`/api/admin/posts?q=${encodeURIComponent('גם אצלי')}`, { cookie })).data.posts[0].id, 26);
  assert.equal((await call('/api/admin/post-delete', { body: { id: 26 } })).status, 401);
  await call('/api/admin/post-delete', { body: { id: 26 }, cookie });
  assert.equal((await call('/api/thread?id=1')).data.replies.length, 0);
});

test('news: old items are paged and searchable, with a picture and a picture of the day', async () => {
  const { env, call, login } = site();
  const cookie = await login();
  await call('/api/me');
  for (let i = 1; i <= 12; i++) await env.db.prepare('INSERT INTO news (title, body, pop, t) VALUES (?, ?, 0, ?)').bind(`חדשה ${i}`, i === 1 ? 'ברד' : '', NOW - (13 - i) * 86_400_000).run();
  for (const caption of ['ענן', 'קשת']) await env.db.prepare('INSERT INTO photos (caption, data, t) VALUES (?, ?, ?)').bind(caption, 'x', NOW).run();
  const list = async (q) => (await call(`/api/news?${q}`)).data;
  const first = await list(''), second = await list('page=1');
  assert.deepEqual([first.news.length, first.more, second.news.length, second.more], [10, true, 2, false]);
  assert.deepEqual((await list(`q=${encodeURIComponent('ברד')}`)).news.map((n) => n.title), ['חדשה 1']);
  const act = async (path, body, who = cookie) => (await call(`/api/admin/${path}`, { body, cookie: who })).status;
  assert.equal(await act('news-photo', { id: 12, photo: 2 }, ''), 401);
  assert.equal(await act('photo-of-day', { id: 2 }, ''), 401);
  assert.equal(await act('news-photo', { id: 12, photo: 9 }), 404);
  assert.equal(await act('photo-of-day', { id: 9 }), 404);
  assert.equal(await act('news-photo', { id: 12, photo: 2 }), 200);
  assert.equal(await act('photo-of-day', { id: 2 }), 200);
  const home = (await call('/api/home')).data;
  assert.deepEqual([home.news[0].photo, home.news[1].photo, home.photoOfDay.caption], [2, null, 'קשת']);
  assert.equal((await call('/api/admin/state', { cookie })).data.photoOfDay, 2);
  // Deleting the photo removes it everywhere, even when a new photo gets the same id.
  await act('photo-delete', { id: 2 });
  await env.db.prepare('INSERT INTO photos (caption, data, t) VALUES (?, ?, ?)').bind('חדשה', 'x', NOW).run();
  assert.equal((await list('')).news[0].photo, null);
  assert.equal((await call('/api/photo-of-day')).data, null);
});

test('feel: one answer an hour for each visitor, counted over three hours', async () => {
  const { call } = site();
  assert.equal((await call('/api/feel', { body: { v: 4 } })).status, 400);
  assert.deepEqual((await call('/api/feel', { body: { v: -1 } })).data, { '-1': 1 });
  assert.deepEqual((await call('/api/feel', { body: { v: -2 } })).data, { '-2': 1 });
  assert.deepEqual((await call('/api/feel', { body: { v: -2 }, ip: '2.2.2.2' })).data, { '-2': 2 });
  assert.deepEqual((await call('/api/home', { now: NOW + 4 * 3_600_000 })).data.feel, {});
});

test('the manager adds broadcasts, videos, routes, answers and social links', async () => {
  const { call, login } = site();
  const cookie = await login();
  const add = async (body, who = cookie) => (await call('/api/admin/item', { body, cookie: who })).status;
  const video = { kind: 'video', title: 'ברד', body: '', url: 'https://example.com/v' };
  assert.equal(await add(video, ''), 401);
  for (const url of ['', 'http://example.com', 'javascript:alert(1)', 'example']) assert.equal(await add({ ...video, url }), 400);
  assert.equal(await add({ ...video, kind: 'constructor' }), 400);
  assert.equal(await add({ kind: 'faq', title: 'מתי?', body: '' }), 400);
  assert.equal(await add(video), 200);
  assert.equal(await add({ kind: 'faq', title: 'מתי?', body: 'מחר' }), 200);
  assert.equal(await add({ ...video, id: 1, title: 'ברד כבד' }), 200);
  assert.deepEqual((await call('/api/items')).data.map((i) => i.title), ['ברד כבד', 'מתי?']);
  assert.equal((await call('/api/admin/item-delete', { body: { id: 1 }, cookie })).status, 200);
  assert.equal((await call('/api/items')).data.length, 1);
});

test('news pops up again when the manager asks, and an edit keeps that moment', async () => {
  const { call, login } = site();
  const cookie = await login(), later = NOW + 5 * 86_400_000;
  const pop = async () => (await call('/api/news')).data.news[0].pop;
  await call('/api/admin/news', { body: { title: 'גשם', body: '', pop: false }, cookie });
  assert.equal(await pop(), 0);
  assert.equal((await call('/api/admin/news-pop', { body: { id: 1, on: true } })).status, 401);
  await call('/api/admin/news-pop', { body: { id: 1, on: true }, cookie, now: later });
  await call('/api/admin/news', { body: { id: 1, title: 'גשם חזק', body: '', pop: true }, cookie, now: later });
  assert.equal(await pop(), later);
  await call('/api/admin/news-pop', { body: { id: 1, on: false }, cookie });
  assert.equal(await pop(), 0);
});

test('monthly report: uses the station\'s own rain count when it is higher', async () => {
  const { env, call } = site();
  await call('/api/me');
  await env.db.prepare("INSERT INTO days VALUES ('2026-05-02', 10, 20, 30, 5, 1, 280)").run();
  assert.equal((await call('/api/report?month=2026-05')).data.rainMm, 5);
  await env.db.prepare("INSERT INTO kv VALUES ('rain:2026-05', '40', 1)").run();
  assert.equal((await call('/api/report?month=2026-05')).data.rainMm, 40);
  assert.equal((await call('/api/climate')).data.months.find((m) => m.month === '2026-05').rainMm, 40);
  assert.equal((await call('/api/report?month=2026-06')).data.rainMm, null);
  assert.equal((await call('/api/report?month=x')).status, 400);
});

test('registration: one name, a code that is shown once, and answers that are reported', async () => {
  const { env, call, login } = site();
  const cookieOf = (r) => r.res.headers.get('set-cookie').split(';')[0];
  const join = (name, ip) => call('/api/join', { body: { name }, ip });
  const dana = await join('דנה', '1.1.1.1');
  assert.match(dana.data.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal((await join(' ד נ ה! ', '2.2.2.2')).status, 409);
  assert.equal((await join('המנהל', '2.2.2.2')).status, 400);
  assert.ok(!JSON.stringify(await env.db.prepare('SELECT * FROM members').all()).includes(dana.data.code.replaceAll('-', '')));
  const d = cookieOf(dana), y = cookieOf(await join('יוסי', '2.2.2.2')), admin = await login();
  assert.equal((await call('/api/post', { body: { name: 'דנה', title: 'א', body: 'ב' }, ip: '3.3.3.3' })).status, 409);
  await call('/api/post', { body: { name: 'אחר', title: 'שלג?', body: 'ב' }, cookie: d });
  await call('/api/admin/post-approve', { body: { id: 1 }, cookie: admin });
  await call('/api/post', { body: { parent: 1, body: 'כן' }, cookie: y, ip: '2.2.2.2', now: NOW + 1000 });
  await call('/api/admin/post-approve', { body: { id: 2 }, cookie: admin, now: NOW + 2000 });
  const { thread, replies } = (await call('/api/thread?id=1')).data;
  assert.deepEqual([thread.name, thread.member, replies[0].name], ['דנה', 1, 'יוסי']);
  assert.equal((await call('/api/member', { cookie: d })).data.threads[0].fresh, 1);
  assert.equal((await call('/api/member', { cookie: y })).data.threads[0].fresh, 0);
  assert.deepEqual((await env.db.prepare('SELECT member FROM alerts').all()).results.map((a) => a.member), [1]);
  // A new code ends the old login.
  const { code } = (await call('/api/admin/member-code', { body: { id: 1 }, cookie: admin })).data;
  assert.equal((await call('/api/member', { cookie: d })).data.member, null);
  assert.equal((await call('/api/enter', { body: { code: dana.data.code } })).status, 401);
  assert.equal((await call('/api/enter', { body: { code: code.toLowerCase() } })).data.name, 'דנה');
  for (let i = 0; i < 8; i++) await call('/api/enter', { body: { code: 'x' } });
  assert.equal((await call('/api/enter', { body: { code } })).status, 429);
  assert.equal((await call('/api/admin/member-delete', { body: { id: 1 } })).status, 401);
});

test('phone notifications: only known services, signed, once, and never on Shabbat', async () => {
  const { env, call, login } = site();
  const phone = 'https://fcm.googleapis.com/fcm/send/abc', gone = 'https://web.push.apple.com/x';
  const on = (endpoint, topics) => call('/api/push', { body: { endpoint, topics } });
  for (const bad of ['https://example.com/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.example.com/x', 'https://fcm.googleapis.com:8443/x']) assert.equal((await on(bad, ['news'])).status, 400);
  const { key } = (await call('/api/push')).data;
  assert.equal((await call('/api/push')).data.key, key);
  await on(phone, ['news']);
  await on(gone, ['news', 'rain']);
  const sent = [];
  env.fetchImpl = async (url, init) => { sent.push([String(url), init]); return new Response(null, { status: url === gone ? 410 : 201 }); };
  const cookie = await login(), weekday = Date.parse('2026-05-12T09:00:00Z');
  await call('/api/admin/news', { body: { title: 'סערה', body: 'בערב', push: true }, cookie, now: weekday });
  await notifyPhones(env, weekday);
  await notifyPhones(env, weekday + 300_000);
  assert.equal(sent.length, 2);
  const [, t, k] = sent[0][1].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/), [head, claims, mark] = t.split('.');
  assert.equal(k, key);
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, new URL(sent[0][0]).origin);
  const pub = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(mark, 'base64url'), Buffer.from(`${head}.${claims}`)));
  assert.equal((await call('/api/push-show', { body: { endpoint: phone } })).data.title, 'סערה');
  assert.equal((await call('/api/push-show', { body: { endpoint: gone } })).data, null);
  // Friday evening and Shabbat are silent; it goes out after Shabbat ends.
  const friday = Date.parse('2026-05-15T13:00:00Z');
  await call('/api/admin/news-push', { body: { id: 1 }, cookie, now: friday + 6 * 3_600_000 });
  await notifyPhones(env, friday + 6 * 3_600_000);
  await notifyPhones(env, friday + 24 * 3_600_000);
  assert.equal(sent.length, 2);
  await notifyPhones(env, friday + 29 * 3_600_000);
  assert.equal(sent.length, 3);
  const sunset = friday + 3.5 * 3_600_000;
  assert.deepEqual([quiet(friday, [sunset]), quiet(sunset - 1_800_000, [sunset]), quiet(weekday)], [false, true, false]);
  await on(phone, []);
  assert.equal((await env.db.prepare('SELECT COUNT(*) AS n FROM phones').first()).n, 0);
});

test('rain that starts after dry hours is announced once', async () => {
  const { env } = site();
  const base = env.fetchImpl;
  let at = NOW;
  env.fetchImpl = async (url) => (new URL(url).pathname.includes('/current') ? Response.json({ sensors: [{ data: [{ ts: at / 1000, temp: 50, rain_rate_last_mm: 2 }] }] }) : base(url));
  for (const add of [0, 1, 2]) { at = NOW + add * 900_000; await collect(env, at); }
  assert.deepEqual((await env.db.prepare('SELECT topic FROM alerts').all()).results.map((a) => a.topic), ['rain']);
});
