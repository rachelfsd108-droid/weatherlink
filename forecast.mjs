// Forecast from Open-Meteo (https://open-meteo.com, CC BY 4.0: the page must credit it).
// Uses the city centre, never the station's exact location, so that location stays private.
const HOURLY = {
  temperatureC: 'temperature_2m',
  feelsC: 'apparent_temperature',
  rainChance: 'precipitation_probability',
  rainMm: 'precipitation',
  code: 'weather_code',
  windKmh: 'wind_speed_10m',
  gustKmh: 'wind_gusts_10m',
  isDay: 'is_day',
  humidityPct: 'relative_humidity_2m',
  visibilityM: 'visibility',
};
const DAILY = {
  code: 'weather_code',
  maxC: 'temperature_2m_max',
  minC: 'temperature_2m_min',
  rainMm: 'precipitation_sum',
  rainChance: 'precipitation_probability_max',
  gustKmh: 'wind_gusts_10m_max',
  uvMax: 'uv_index_max',
  sunS: 'sunshine_duration',
  sunrise: 'sunrise',
  sunset: 'sunset',
};
const TIMES = new Set(['sunrise', 'sunset']);

// Turns Open-Meteo's parallel arrays into one object per hour or day, with times in ms.
export function toRows(block, fields) {
  return block.time.map((time, i) => {
    const row = { t: time * 1000 };
    for (const [name, key] of Object.entries(fields)) {
      const value = block[key]?.[i] ?? null;
      row[name] = value !== null && TIMES.has(name) ? value * 1000 : value;
    }
    return row;
  });
}

export async function fetchForecast({ latitude, longitude, fetchImpl = fetch }) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude,
    longitude,
    hourly: Object.values(HOURLY).join(','),
    daily: Object.values(DAILY).join(','),
    timezone: 'Asia/Jerusalem',
    timeformat: 'unixtime',
    forecast_days: '7',
  });
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Forecast HTTP ${res.status}`);
  const body = await res.json();
  return { fetchedAt: Date.now(), hourly: toRows(body.hourly, HOURLY), daily: toRows(body.daily, DAILY) };
}

// Dust in the air around the city, in micrograms per cubic metre. A model's estimate (CAMS, through Open-Meteo), not a measurement.
export async function fetchDust({ latitude, longitude, fetchImpl = fetch }) {
  const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  url.search = new URLSearchParams({ latitude, longitude, hourly: 'pm10,pm2_5', timezone: 'Asia/Jerusalem', timeformat: 'unixtime', forecast_days: '3' });
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Dust HTTP ${res.status}`);
  return toRows((await res.json()).hourly, { pm10: 'pm10', pm25: 'pm2_5' });
}

// Other cities, for the cities page. Names are ours; coordinates are the city centres.
export const CITIES = [
  ['israel', 'ירושלים', 31.78, 35.22], ['israel', 'בית שמש', 31.75, 34.99], ['israel', 'בני ברק', 32.08, 34.83], ['israel', 'תל אביב', 32.08, 34.78],
  ['israel', 'מודיעין עילית', 31.93, 35.04], ['israel', 'אשדוד', 31.80, 34.65], ['israel', 'חיפה', 32.79, 34.99], ['israel', 'צפת', 32.96, 35.50],
  ['israel', 'טבריה', 32.79, 35.53], ['israel', 'באר שבע', 31.25, 34.79], ['israel', 'חברון', 31.53, 35.10], ['israel', 'אילת', 29.56, 34.95],
  ['world', 'ניו יורק', 40.71, -74.01], ['world', 'לונדון', 51.51, -0.13], ['world', 'אנטוורפן', 51.22, 4.40], ['world', 'פריז', 48.86, 2.35],
  ['world', 'ציריך', 47.38, 8.54], ['world', 'וינה', 48.21, 16.37], ['world', 'בודפשט', 47.50, 19.04], ['world', 'אומן', 48.75, 30.22],
  ['world', 'מונטריאול', 45.50, -73.57], ['world', 'לוס אנג׳לס', 34.05, -118.24], ['world', 'בואנוס איירס', -34.60, -58.38], ['world', 'מלבורן', -37.81, 144.96],
];
export async function fetchCities({ fetchImpl = fetch } = {}) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: CITIES.map((c) => c[2]).join(','), longitude: CITIES.map((c) => c[3]).join(','),
    current: 'temperature_2m,weather_code,is_day', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto', forecast_days: '4',
  });
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Cities HTTP ${res.status}`);
  const body = await res.json();
  if (!Array.isArray(body) || body.length !== CITIES.length) throw new Error('Cities: unexpected answer');
  return body.map((b, i) => ({
    group: CITIES[i][0], name: CITIES[i][1], nowC: b.current.temperature_2m, code: b.current.weather_code, isDay: b.current.is_day,
    days: b.daily.time.map((day, k) => ({ day, code: b.daily.weather_code[k], maxC: b.daily.temperature_2m_max[k], minC: b.daily.temperature_2m_min[k], rainChance: b.daily.precipitation_probability_max[k] })),
  }));
}
