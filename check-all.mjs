// Every check in one command: npm run check. GitHub runs it on each change, and Cloudflare before each deploy.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.chdir(import.meta.dirname);
const skip = /^(node_modules|data|\.git|\.wrangler|_backup.*|Claude outputs)$/;
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (skip.test(f.name) ? [] : f.isDirectory() ? walk(join(dir, f.name)) : [join(dir, f.name)]));
const files = walk('.');
const read = (f) => readFileSync(f, 'utf8');
const pages = files.filter((f) => f.endsWith('.html'));

const checks = {
  'אין שגיאות תחביר': () => files.filter((f) => /\.m?js$/.test(f)).flatMap((f) => {
    const run = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    return run.status ? [`${f}: ${run.stderr.split('\n').find((l) => l.includes('Error')) ?? 'שגיאה'}`] : [];
  }),
  'אין מפתחות או סיסמאות בקוד': () => {
    const bad = files.filter((f) => /\.(m?js|json|jsonc|html|md|yml|example|webmanifest)$/.test(f) && !f.endsWith('package-lock.json'))
      .filter((f) => /\b(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{32,}\b|gh[pousr]_\w{30,}|github_pat_\w{30,}|-----BEGI[N]/.test(read(f))).map((f) => `${f}: נראה כמו מפתח סודי`);
    if (!/^\.env$/m.test(read('.gitignore'))) bad.push('.gitignore: חסר .env');
    if (process.env.CI && existsSync('.env')) bad.push('.env עלה למאגר. צריך להסיר אותו ולהחליף את המפתחות');
    return bad;
  },
  'כל קובץ שהדפים צריכים קיים': () => pages.flatMap((f) => [...read(f).matchAll(/(?:src|href)="(\/[^"#?]*)/g)].map((m) => m[1])
    .filter((p) => p !== '/' && !existsSync(`public${p}`) && !existsSync(`public${p}.html`)).map((p) => `${f}: חסר ${p}`)),
  'הקוד והדפים תואמים': () => pages.flatMap((f) => {
    const html = read(f), script = html.match(/src="\/(\w+)\.js"><\/script>\n<\/body>/)?.[1];
    if (!script) return [];
    return [...new Set([...read(`public/${script}.js`).matchAll(/\$\('(\w+)'\)/g)].map((m) => m[1]))].filter((id) => !html.includes(`id="${id}"`)).map((id) => `${f}: חסר id="${id}"`);
  }),
  'הבדיקות האוטומטיות עוברות': () => {
    const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap'], { encoding: 'utf8' });
    return run.status ? run.stdout.split('\n').filter((l) => l.startsWith('not ok')).concat(run.stderr.slice(0, 500)) : [];
  },
  'האתר עולה והדפים נפתחים': async () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-')), PORT = String(20_000 + Math.floor(Math.random() * 20_000));
    // Empty keys keep the check away from the real station.
    const server = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT, DB_FILE: join(dir, 'test.db'), WEATHERLINK_API_KEY: '', WEATHERLINK_API_SECRET: '' }, stdio: 'ignore' });
    const bad = [];
    try {
      const base = `http://localhost:${PORT}`;
      for (let i = 0; i < 50 && !(await fetch(base).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 200));
      for (const [path, want] of [['/', 200], ['/archive', 200], ['/photos', 200], ['/forum', 200], ['/admin', 200], ['/radar', 200], ['/cities', 200], ['/rain', 200], ['/climate', 200], ['/votes', 200], ['/news', 200], ['/reports', 200], ['/more', 200], ['/alerts', 200], ['/join', 200], ['/api/push', 200], ['/api/member', 200], ['/api/report', 200], ['/api/items', 200], ['/api/news', 200], ['/api/photo-of-day', 200], ['/tips', 200], ['/about', 200], ['/accessibility', 200], ['/contact', 200], ['/page', 200], ['/snow', 200], ['/warming', 200], ['/blessings', 200], ['/api/climate', 200], ['/api/votes', 200], ['/api/home', 200], ['/api/archive', 200], ['/.env', 404], ['/..%2f.env', 404], ['/server.mjs', 404]]) {
        const status = (await fetch(base + path).catch(() => null))?.status;
        if (status !== want) bad.push(`${path}: התקבל ${status ?? 'אין תשובה'}, ציפינו ל-${want}`);
      }
    } finally {
      await new Promise((done) => { server.once('exit', done); if (!server.kill()) done(); });
      rmSync(dir, { recursive: true, force: true });
    }
    return bad;
  },
};

let failed = 0;
for (const [name, run] of Object.entries(checks)) {
  let problems;
  try { problems = await run(); } catch (err) { problems = [err.message]; }
  console.log(`${problems.length ? '✗' : '✓'} ${name}`);
  problems.forEach((p) => console.log(`    ${p}`));
  if (problems.length) failed++;
}
console.log(failed ? `\nנכשלו ${failed} בדיקות. לא מעלים.` : '\nהכול תקין.');
process.exit(failed ? 1 : 0);
