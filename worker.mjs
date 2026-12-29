// Runs the site on Cloudflare. Pages in public/ are served directly; this handles /api, /photo and the 5-minute poll.
import { collect, handle } from './core.mjs';

const NAMES = ['WEATHERLINK_API_KEY', 'WEATHERLINK_API_SECRET', 'WEATHERLINK_STATION_ID', 'FORECAST_LAT', 'FORECAST_LON', 'ADMIN_PASSWORD'];
const setup = (env) => ({ db: env.DB, ...Object.fromEntries(NAMES.map((n) => [n, env[n]])) });

export default {
  async fetch(request, env) {
    const res = await handle(request, setup(env), { ip: request.headers.get('cf-connecting-ip') ?? '' });
    return res ?? env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(collect(setup(env)));
  },
};
