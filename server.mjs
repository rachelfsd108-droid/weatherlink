// Runs the site on this computer: node server.mjs
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCharts, collect, ensureSchema, handle, notifyPhones, remind, saveReading } from './core.mjs';
import { openDb } from './sqlite.mjs';

const local = (path) => fileURLToPath(new URL(path, import.meta.url));
if (existsSync(local('.env'))) process.loadEnvFile(local('.env'));
const PORT = Number(process.env.PORT) || 4310;
const POLL_MS = 5 * 60_000;
const PUBLIC = local('public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

mkdirSync(local('data'), { recursive: true });
const db = openDb(process.env.DB_FILE || local('data/site.db'));
const env = { ...process.env, db };

// Without a login, managing works only from this computer. The Host check also blocks other sites and tunnels.
function isLocalAdmin(req) {
  const { host, origin } = req.headers;
  return [`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(host) && (origin === undefined || origin === `http://${host}`);
}

function file(pathname) {
  let path;
  try { path = join(PUBLIC, decodeURIComponent(pathname)); } catch { return null; }
  if (path !== PUBLIC && !path.startsWith(PUBLIC + sep)) return null;
  return [path, `${path}.html`, join(path, 'index.html')].find((p) => TYPES[extname(p)] && existsSync(p) && statSync(p).isFile()) ?? null;
}

async function respond(req, res) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_100_000) { res.statusCode = 413; return res.end(); }
    chunks.push(chunk);
  }
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
  const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string'), body });
  const answer = await handle(request, env, { ip: req.socket.remoteAddress, localAdmin: isLocalAdmin(req) });
  if (answer) {
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    return res.end(Buffer.from(await answer.arrayBuffer()));
  }
  const found = file(new URL(request.url).pathname);
  if (!found) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('Content-Type', TYPES[extname(found)]);
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob: https://tile.openstreetmap.org https://tilecache.rainviewer.com https://view.eumetsat.int; connect-src 'self' https://api.rainviewer.com; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
  return res.end(readFileSync(found));
}

// Readings collected by the first version of the site.
async function importOld() {
  await ensureSchema(db);
  const old = local('data/history.jsonl');
  if (!existsSync(old) || (await db.prepare('SELECT COUNT(*) AS n FROM readings').first()).n) return;
  for (const line of readFileSync(old, 'utf8').split('\n')) {
    try { if (line) await saveReading(db, JSON.parse(line)); } catch { /* a partial line from a crash */ }
  }
  await buildCharts(db, Date.now());
}

async function poll() {
  try { await collect(env); } catch (err) { console.error(err.message); }
  try { await notifyPhones(env); } catch (err) { console.error(err.message); }
  try { await remind(env); } catch (err) { console.error(err.message); }
  setTimeout(poll, POLL_MS);
}

const server = createServer((req, res) => {
  respond(req, res).catch((err) => {
    console.error(err.message);
    if (!res.headersSent) res.statusCode = 400;
    res.end();
  });
});
server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.log(`האתר כבר פועל, אין צורך להפעיל שוב. פותחים בדפדפן: http://localhost:${PORT}`);
  process.exit(0);
});
// This computer only. Polling starts after the port is ours, so a second copy never writes.
server.listen(PORT, '127.0.0.1', async () => {
  console.log(`האתר פועל: http://localhost:${PORT}\nניהול: http://localhost:${PORT}/admin`);
  await importOld();
  poll();
});
