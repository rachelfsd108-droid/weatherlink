// Runs the site on Cloudflare. Pages in public/ are served directly; this handles /api, /photo and the 5-minute poll.
import { collect, handle, notifyPhones, remind } from './core.mjs';

const NAMES = ['WEATHERLINK_API_KEY', 'WEATHERLINK_API_SECRET', 'WEATHERLINK_STATION_ID', 'FORECAST_LAT', 'FORECAST_LON', 'ADMIN_PASSWORD',
  'WHATSAPP_PHONE', 'WHATSAPP_APIKEY', 'RESEND_API_KEY', 'MANAGER_EMAIL', 'MAIL_FROM'];
const setup = (env) => ({ db: env.DB, ...Object.fromEntries(NAMES.map((n) => [n, env[n]])) });

export default {
  async fetch(request, env) {
    const res = await handle(request, setup(env), { ip: request.headers.get('cf-connecting-ip') ?? '' });
    return res ?? env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(collect(setup(env)).catch((err) => console.error(err)).then(() => notifyPhones(setup(env))));
    ctx.waitUntil(remind(setup(env)));
  },
};
