// WeatherLink v2 API client. Docs: https://weatherlink.github.io/v2-api/
const BASE_URL = 'https://api.weatherlink.com/v2';

const RETRY_DELAYS_MS = [1000, 3000];

export class WeatherLinkError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'WeatherLinkError';
    this.status = status;
  }
}

export function createClient({ apiKey, apiSecret, fetchImpl = fetch }) {
  if (!apiKey || !apiSecret) throw new Error('Missing WeatherLink API key or secret');

  async function get(path) {
    const url = new URL(BASE_URL + path);
    url.searchParams.set('api-key', apiKey);
    const request = () =>
      fetchImpl(url, {
        headers: { 'X-Api-Secret': apiSecret, Accept: 'application/json' },
        signal: AbortSignal.timeout(20_000),
      });
    // Brief network drops happen, and these calls only read, so retrying is safe.
    let res;
    for (let attempt = 1; !res; attempt++) {
      try {
        res = await request();
      } catch (err) {
        if (attempt === RETRY_DELAYS_MS.length + 1) throw err;
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt - 1]));
      }
    }
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new WeatherLinkError(res.status, `Non-JSON response (HTTP ${res.status})`);
    }
    if (!res.ok) throw new WeatherLinkError(res.status, body.message ?? `HTTP ${res.status}`);
    return body;
  }

  return {
    stations: async () => (await get('/stations')).stations ?? [],
    current: (stationId) => get(`/current/${encodeURIComponent(stationId)}`),
  };
}

const round = (n) => Math.round(n * 10) / 10;
const fToC = (f) => round(((f - 32) * 5) / 9);
const mphToKmh = (mph) => round(mph * 1.609344);
const inHgToHpa = (inHg) => round(inHg * 33.8638866667);
const same = (n) => n;

// Field names differ between Davis station models, so each reading lists alternatives.
const FIELDS = {
  temperatureC: [['temp', 'temp_out'], fToC],
  humidityPct: [['hum', 'hum_out'], same],
  dewPointC: [['dew_point'], fToC],
  windKmh: [['wind_speed_last', 'wind_speed'], mphToKmh],
  windGustKmh: [['wind_speed_hi_last_10_min', 'wind_gust_10_min'], mphToKmh],
  windDirDeg: [['wind_dir_last', 'wind_dir'], same],
  pressureHpa: [['bar_sea_level', 'bar'], inHgToHpa],
  rainTodayMm: [['rainfall_daily_mm', 'rainfall_day_mm', 'rain_day_mm'], same],
  rainRateMmH: [['rain_rate_last_mm', 'rain_rate_mm'], same],
  rainLastHourMm: [['rainfall_last_60_min_mm'], same],
  rain24hMm: [['rainfall_last_24_hr_mm'], same],
  rainStormMm: [['rain_storm_current_mm'], same],
  rainMonthMm: [['rainfall_month_mm', 'rain_month_mm'], same],
  rainYearMm: [['rainfall_year_mm', 'rain_year_mm'], same],
  pressureTrendHpa: [['bar_trend'], inHgToHpa],
  solarWm2: [['solar_rad'], same],
  uvIndex: [['uv_index', 'uv'], same],
};

// Flattens a /current response to metric readings; a missing sensor gives null, never 0.
export function toMetric(current) {
  const records = (current.sensors ?? []).flatMap((s) => s.data ?? []);
  const result = { measuredAt: null };
  const times = [];
  for (const [name, [keys, convert]] of Object.entries(FIELDS)) {
    result[name] = null;
    for (const key of keys) {
      const record = records.find((r) => typeof r[key] === 'number');
      if (record) {
        result[name] = convert(record[key]);
        if (record.ts) times.push(record.ts);
        break;
      }
    }
  }
  if (times.length) result.measuredAt = new Date(Math.max(...times) * 1000).toISOString();
  return result;
}
