// Reminds the forecaster, by WhatsApp and email, before days without a forecast fall back to the computed one.
const DAY = 86_400_000;
export const DEFAULTS = { on: true, deadline: '20:00', hoursBefore: 3 };
const EVE_DEADLINE = 12 * 60;
const LAST_CALL = 15;
const WINDOW = 15;

const parts = (locale, options) => {
  const format = new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Jerusalem', ...options });
  return (t) => Object.fromEntries(format.formatToParts(new Date(t)).map((p) => [p.type, p.value]));
};
const clock = parts('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const hebrew = parts('en-u-ca-hebrew', { day: 'numeric', month: 'long' });
const weekday = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'long', day: 'numeric', month: 'numeric' });
const noon = (day) => Date.parse(`${day}T10:00:00Z`);
const next = (day) => new Date(noon(day) + DAY).toISOString().slice(0, 10);

const HOLY = new Set(['1 Tishri', '2 Tishri', '10 Tishri', '15 Tishri', '22 Tishri', '15 Nisan', '21 Nisan', '6 Sivan']);
// Shabbat and holidays as kept in Israel.
export function isRest(day) {
  const { day: d, month } = hebrew(noon(day));
  return new Date(noon(day)).getUTCDay() === 6 || HOLY.has(`${d} ${month}`);
}

const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const toClock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Which reminder, if any, belongs to this moment, and which days it covers.
export function dueNow(now, today, settings = DEFAULTS) {
  if (!settings.on || isRest(today)) return null;
  const days = [next(today)];
  while (isRest(days.at(-1))) days.push(next(days.at(-1)));
  // Before Shabbat or a holiday everything moves to midday, and covers the first weekday after it too.
  const deadline = days.length > 1 ? Math.min(EVE_DEADLINE, toMinutes(settings.deadline)) : toMinutes(settings.deadline);
  const { hour, minute } = clock(now);
  const at = Number(hour) * 60 + Number(minute);
  const stage = [['auto', deadline], ['last', deadline - LAST_CALL], ['early', deadline - settings.hoursBefore * 60]]
    .find(([, start]) => at >= start && at < start + WINDOW)?.[0];
  return stage ? { stage, days, deadline: toClock(deadline) } : null;
}

export function compose({ stage, deadline }, missing, link) {
  const names = missing.map((d) => weekday.format(new Date(noon(d)))).join('; ');
  const text = {
    early: `תזכורת: עוד לא מילאת תחזית ל: ${names}. אם לא תמלא עד ${deadline}, תוצג תחזית ממוחשבת.`,
    last: `עוד רבע שעה, ב-${deadline}, תוצג תחזית ממוחשבת ל: ${names}. עדיין אפשר למלא תחזית משלך.`,
    auto: `מעכשיו מוצגת תחזית ממוחשבת ל: ${names}. אפשר להחליף אותה בתחזית שלך בכל רגע.`,
  }[stage];
  return { subject: stage === 'auto' ? 'התחזית התמלאה אוטומטית' : 'חסרה תחזית באתר', text: link ? `${text}\n${link}` : text };
}

const CHANNELS = {
  whatsapp: {
    ready: (env) => env.WHATSAPP_PHONE && env.WHATSAPP_APIKEY,
    request: (env, { text }) => {
      const url = new URL('https://api.callmebot.com/whatsapp.php');
      url.search = new URLSearchParams({ phone: env.WHATSAPP_PHONE, apikey: env.WHATSAPP_APIKEY, text });
      return [url, {}];
    },
  },
  mail: {
    ready: (env) => env.RESEND_API_KEY && env.MANAGER_EMAIL,
    request: (env, { subject, text }) => ['https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM || 'onboarding@resend.dev', to: [env.MANAGER_EMAIL], subject, text }),
    }],
  },
};
export const channelsReady = (env) => Object.fromEntries(Object.entries(CHANNELS).map(([name, c]) => [name, Boolean(c.ready(env))]));

// Sends on every configured channel not in `skip`. One failing channel never stops the other.
export async function send(env, message, skip = []) {
  const names = Object.keys(CHANNELS).filter((n) => CHANNELS[n].ready(env) && !skip.includes(n));
  const results = await Promise.all(names.map(async (name) => {
    try {
      const [url, init] = CHANNELS[name].request(env, message);
      const res = await (env.fetchImpl ?? fetch)(url, { ...init, signal: AbortSignal.timeout(20_000) });
      await res.body?.cancel();
      // CallMeBot answers a refused message with other 2xx codes, so only 200 counts.
      return [name, res.status === 200];
    } catch {
      return [name, false];
    }
  }));
  return Object.fromEntries(results);
}
