// Opens every page of the site in a real browser, as a computer and as a phone: npm run check:browser
// The site runs here exactly as on Cloudflare, with a made-up station, so nothing touches the live site or its data.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { getPlatformProxy } from 'wrangler';
import { collect } from './core.mjs';

process.chdir(import.meta.dirname);
const HOUR = 3_600_000, PASSWORD = 'synthetic-password';
const SIZES = { 'מחשב': { width: 1280, height: 800 }, 'טלפון': { width: 390, height: 844, isMobile: true, hasTouch: true } };
const SHOTS = process.env.SHOTS_DIR;
const dir = mkdtempSync(join(tmpdir(), 'browser-check-'));
const problems = new Set();

// ---------- A made-up station and forecast ----------

let clock = Date.now();
const value = (name) => (/^(sunrise|sunset)$/.test(name) ? Math.floor(clock / 1000) : /code/.test(name) ? 61 : /visibility/.test(name) ? 9000 : /max/.test(name) ? 14 : 8);
const block = (names, time) => ({ time, ...Object.fromEntries((names ?? '').split(',').map((n) => [n, time.map(() => value(n))])) });
async function fakeFetch(input) {
  const url = new URL(input), q = url.searchParams, hour = Math.floor(clock / HOUR) * 3600;
  const hours = Array.from({ length: 72 }, (_, i) => hour + i * 3600), days = Array.from({ length: 7 }, (_, i) => hour + i * 86_400);
  if (url.hostname.endsWith('open-meteo.com')) {
    const one = () => ({ hourly: block(q.get('hourly'), hours), daily: block(q.get('daily'), q.has('current') ? days.slice(0, 4).map((t) => new Date(t * 1000).toISOString().slice(0, 10)) : days), current: Object.fromEntries((q.get('current') ?? '').split(',').map((n) => [n, value(n)])) });
    const places = q.get('latitude').split(',');
    return Response.json(places.length > 1 ? places.map(one) : one());
  }
  if (url.pathname.endsWith('/stations')) return Response.json({ stations: [{ station_id: 1, station_name: 'x' }] });
  return Response.json({ sensors: [{ data: [{ ts: Math.floor(clock / 1000), temp: 50, hum: 70, wind_speed_last: 6, wind_dir_last: 270, wind_speed_hi_last_10_min: 11, bar_sea_level: 30, bar_trend: 0.02, rainfall_daily_mm: 4, rainfall_month_mm: 40 }] }] });
}
async function fillDatabase() {
  const { env, dispose } = await getPlatformProxy({ persist: { path: join(dir, 'v3') } });
  try {
    for (clock = Date.now() - 6 * HOUR; clock <= Date.now(); clock += HOUR / 2) await collect({ db: env.DB, WEATHERLINK_API_KEY: 'k', WEATHERLINK_API_SECRET: 's', fetchImpl: fakeFetch }, clock);
  } finally { await dispose(); }
}

// ---------- The site ----------

const freePort = () => new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
async function startSite() {
  const port = await freePort();
  const site = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(await freePort()), '--persist-to', dir, '--var', `ADMIN_PASSWORD:${PASSWORD}`],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32', env: { ...process.env, CI: '1' } });
  let log = '';
  for (const out of [site.stdout, site.stderr]) out.on('data', (d) => { log += d; });
  const stop = () => new Promise((done) => {
    if (site.exitCode !== null) return done();
    site.once('exit', done);
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(site.pid), '/t', '/f']); else process.kill(-site.pid);
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 240; i++) {
    if (site.exitCode !== null) break;
    if ((await fetch(`${base}/api/home`).catch(() => null))?.ok) return { base, stop, log: () => log };
    await new Promise((r) => setTimeout(r, 250));
  }
  await stop();
  throw new Error(`האתר לא עלה:\n${log.slice(-1500)}`);
}

// ---------- The browser ----------

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const executablePath = process.env.CHROME_PATH || (readdirSync('/opt', { withFileTypes: true }).some((f) => f.name === 'pw-browsers') ? '/opt/pw-browsers/chromium' : undefined);

// A tab that reports every fault. Outside services get a made-up answer, so their faults never fail the check.
async function openTab(browser, base, size, where) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.isMobile, hasTouch: size.hasTouch, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  await context.route((url) => url.origin !== base, (route) => {
    const cors = { 'access-control-allow-origin': '*' };
    return route.request().url().includes('weather-maps.json')
      ? route.fulfill({ json: { host: 'https://tilecache.rainviewer.com', radar: { past: [{ time: Math.floor(Date.now() / 1000), path: '/x' }] } }, headers: cors })
      : route.fulfill({ contentType: 'image/png', body: PIXEL, headers: cors });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.report = (what) => problems.add(`${where()}: ${what}`);
  page.on('pageerror', (err) => page.report(`שגיאה בקוד: ${err.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !page.quiet) page.report(`שגיאה בדפדפן: ${m.text().slice(0, 250)}`); });
  page.on('response', (res) => { if (res.url().startsWith(base) && res.status() >= 400 && !page.quiet) page.report(`${new URL(res.url()).pathname} החזיר ${res.status()}`); });
  return page;
}

// Accessibility rules of WCAG 2 up to level AA, the base of the Israeli standard 5568.
const AXE = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
async function accessible(page) {
  await page.evaluate(AXE);
  // On the home page these lie on the painted sky, which axe cannot see. It would compare them with plain white.
  const overSky = [['.home .head'], ['.home .sidebar']];
  const faults = await page.evaluate(async (exclude) => (await window.axe.run({ include: [['html']], exclude }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'] }))
    .violations.map((v) => `נגישות, ${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} [${n.any[0]?.message ?? n.none[0]?.message ?? n.all[0]?.message ?? ''}]`).join(' ; ')} (${v.nodes.length})`), overSky);
  faults.forEach((f) => page.report(f));
}

async function look(page, name) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  for (const fault of await page.evaluate(() => {
    const out = [], width = document.documentElement.clientWidth;
    const wide = document.documentElement.scrollWidth - width;
    if (wide > 1) out.push(`הדף רחב מהמסך ב-${wide} פיקסלים`);
    if (!document.querySelector('main')?.innerText.trim()) out.push('הדף ריק');
    for (const img of document.images) if (img.src.startsWith(location.origin) && img.complete && !img.naturalWidth && img.offsetParent) out.push(`תמונה שבורה: ${new URL(img.src).pathname}`);
    if (/\b(undefined|NaN|\[object Object\])\b/.test(document.body.innerText)) out.push('מופיע בדף טקסט תקול (undefined או NaN)');
    return out;
  })) page.report(fault);
  await accessible(page);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

async function publicPages(browser, base, [sizeName, size]) {
  let at = '';
  const page = await openTab(browser, base, size, () => `${at} (${sizeName})`);
  for (const path of readdirSync('public').filter((f) => f.endsWith('.html') && !['admin.html', '404.html', 'page.html'].includes(f)).map((f) => (f === 'index.html' ? '/' : `/${f.slice(0, -5)}`))) {
    at = path;
    const res = await page.goto(base + path);
    if (res.status() !== 200) page.report(`הדף החזיר ${res.status()}`);
    await look(page, `${sizeName}-${path.slice(1) || 'home'}`);
  }
  at = '/';
  await page.goto(base);
  await page.waitForLoadState('networkidle');
  if (!/\d/.test(await page.locator('#temp').innerText())) page.report('הטמפרטורה לא מופיעה בדף הבית');
  // The accessibility menu, with the keyboard alone: the first link skips to the content, and a choice stays on the next page.
  at = 'תפריט נגישות';
  await page.goto(base);
  await page.waitForLoadState('networkidle');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  if (!await page.evaluate(() => document.activeElement.matches('main'))) page.report('הדילוג לתוכן לא עובד');
  await page.locator('.a11yOpen').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('switch', { name: 'ניגודיות גבוהה' }).press('Space');
  await page.getByRole('switch', { name: 'עצירת תנועה' }).press('Space');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'הגדלה' }).press('Enter');
  await look(page, `${sizeName}-a11y-menu`);
  await page.keyboard.press('Escape');
  if (!await page.evaluate(() => document.activeElement.matches('.a11yOpen'))) page.report('סגירת התפריט לא מחזירה את המקלדת לכפתור');
  for (const path of ['/', '/archive', '/forum']) {
    at = `${path} בניגודיות גבוהה וטקסט גדול`;
    await page.goto(base + path);
    await look(page, `${sizeName}-a11y-${path.slice(1) || 'home'}`);
    if (!await page.evaluate(() => ['contrast', 'calm', 'bigger'].every((c) => document.documentElement.classList.contains(c)))) page.report('הבחירה בתפריט הנגישות לא נשמרה');
  }
  await page.context().close();
}

async function manage(browser, base, [sizeName, size]) {
  let at = '';
  const page = await openTab(browser, base, size, () => `ניהול, ${at} (${sizeName})`);
  const visitor = await openTab(browser, base, size, () => `מבקר, ${at} (${sizeName})`);
  const wait = (tab, text, what) => tab.getByText(text).first().waitFor().catch(() => tab.report(what));
  try {
    at = 'כניסה';
    page.quiet = true; // Before the login the site answers 401 on purpose.
    await page.goto(`${base}/admin`);
    await page.fill('#password', 'wrong-password-1');
    await page.click('#login button');
    await page.waitForFunction(() => document.getElementById('status').textContent);
    if (await page.locator('#panel').isVisible()) page.report('סיסמה שגויה נכנסת לניהול');
    await page.fill('#password', PASSWORD);
    await page.click('#login button');
    await page.locator('#panel').waitFor();
    await page.waitForLoadState('networkidle');
    page.quiet = false;
    for (const screen of ['', ...await page.locator('#panel > section').evaluateAll((list) => list.map((n) => n.dataset.screen))]) {
      at = screen || 'סיכום';
      await page.goto(`${base}/admin#${screen}`);
      await page.locator(screen ? `[data-screen="${screen}"]` : '#home').waitFor();
      await look(page, `${sizeName}-admin-${screen || 'home'}`);
    }

    at = 'פרסום חדשה';
    const news = `חדשה לבדיקה ${sizeName}`;
    await page.goto(`${base}/admin#news`);
    await page.click('[data-screen="news"] .add');
    await page.fill('#nTitle', news);
    await page.click('#newsForm button[type="submit"]');
    await page.locator('#newsList').getByText(news).waitFor();
    await visitor.goto(`${base}/news`);
    await wait(visitor, news, 'חדשה שפורסמה לא מופיעה באתר');

    at = 'הודעה בפורום';
    const post = `דיון לבדיקה ${sizeName}`;
    await visitor.goto(`${base}/forum`);
    await visitor.waitForLoadState('networkidle');
    if (!await visitor.locator('#title').isVisible()) await visitor.click('#open');
    await visitor.fill('#name', 'בודק');
    await visitor.fill('#title', post);
    await visitor.fill('#body', 'טקסט');
    await visitor.click('#form button[type="submit"]');
    await visitor.waitForLoadState('networkidle');
    await visitor.goto(`${base}/forum`);
    await visitor.waitForLoadState('networkidle');
    if (await visitor.locator('#threads').getByText(post).count()) visitor.report('הודעה הופיעה בלי אישור');
    await page.goto(`${base}/admin?again#pending`);
    await page.locator('#pending tr', { hasText: post }).getByRole('button', { name: 'אישור' }).click();
    await page.locator('#pending').getByText(post).waitFor({ state: 'detached' });
    await visitor.goto(`${base}/forum`);
    await wait(visitor, post, 'הודעה שאושרה לא מופיעה בפורום');
  } catch (err) { page.report(err.message.split('\n')[0]); }
  await page.context().close();
  await visitor.context().close();
}

let site, browser;
try {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  await fillDatabase();
  site = await startSite();
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
  await Promise.all(Object.entries(SIZES).flatMap((size) => [publicPages(browser, site.base, size), manage(browser, site.base, size)]));
} catch (err) {
  problems.add(err.message);
} finally {
  await browser?.close();
  await site?.stop();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
for (const p of problems) console.log(`✗ ${p}`);
console.log(problems.size ? `\nנמצאו ${problems.size} תקלות בדפדפן. לא מעלים.` : '✓ כל הדפים ואזור הניהול תקינים בדפדפן, במחשב ובטלפון.');
process.exit(problems.size ? 1 : 0);
