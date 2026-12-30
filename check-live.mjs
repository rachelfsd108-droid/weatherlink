// Looks at the live site after an update: npm run check:live. It only reads, and changes nothing.
const BASE = process.env.SITE_URL || 'https://weatherlink.rachel-fsd108.workers.dev';
const { GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_TOKEN, WAIT_FOR_DEPLOY } = process.env;
const DEPLOY = 'Workers Builds: weatherlink';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (path) => fetch(BASE + path, { signal: AbortSignal.timeout(20_000), headers: { 'cache-control': 'no-cache' } });

// Cloudflare reports its build of each version on GitHub.
async function waitForDeploy() {
  const url = `https://api.github.com/repos/${GITHUB_REPOSITORY}/commits/${GITHUB_SHA}/check-runs?check_name=${encodeURIComponent(DEPLOY)}`;
  for (let i = 0; i < 60; i++, await sleep(10_000)) {
    const res = await fetch(url, { headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json' } }).catch(() => null);
    const run = res?.ok ? (await res.json()).check_runs[0] : null;
    if (run?.status !== 'completed') continue;
    if (run.conclusion !== 'success') throw new Error(`Cloudflare לא העלה את הגרסה (${run.conclusion}). הגרסה הקודמת נשארה באוויר. ${run.details_url}`);
    return;
  }
  throw new Error('Cloudflare לא סיים להעלות את הגרסה בתוך עשר דקות.');
}

const PATHS = [['/', 200], ['/archive', 200], ['/photos', 200], ['/forum', 200], ['/news', 200], ['/radar', 200], ['/admin', 200], ['/style.css', 200], ['/base.js', 200], ['/api/news', 200], ['/api/climate', 200], ['/api/history?hours=24', 200],
  // Closed to visitors.
  ['/api/admin/state', 401], ['/.env', 404], ['/server.mjs', 404], ['/no-such-page', 404]];
async function look() {
  const bad = (await Promise.all(PATHS.map(async ([path, want]) => {
    const status = await get(path).then((r) => r.status, () => 'אין תשובה');
    return status === want ? [] : [`${path}: התקבל ${status}, ציפינו ל-${want}`];
  }))).flat();
  try {
    const home = await (await get('/api/home')).json();
    if (typeof home.current?.temperatureC !== 'number') bad.push('/api/home: אין טמפרטורה');
    // A silent station is not a fault of the new version, so it is only mentioned.
    else if (Date.now() - Date.parse(home.current.measuredAt) > 2 * 3_600_000) console.log(`שימו לב: המדידה האחרונה מהתחנה היא מ-${home.current.measuredAt}`);
  } catch { bad.push('/api/home: אין תשובה תקינה'); }
  return bad;
}

let bad;
try {
  if (WAIT_FOR_DEPLOY) await waitForDeploy();
  // A new version reaches all of Cloudflare within seconds, so a fault counts only if it stays.
  for (let i = 0; i < 4; i++) {
    if (i) await sleep(10_000);
    bad = await look();
    if (!bad.length) break;
  }
} catch (err) { bad = [err.message]; }
bad.forEach((b) => console.log(`✗ ${b}`));
console.log(bad.length ? '\nיש תקלה באתר החי.' : `✓ האתר החי תקין: ${BASE}`);
process.exitCode = bad.length ? 1 : 0;
