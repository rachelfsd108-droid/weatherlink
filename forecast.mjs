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
};
const DAILY = {
  code: 'weather_code',
  maxC: 'temperature_2m_max',
  minC: 'temperature_2m_min',
  rainMm: 'precipitation_sum',
  rainChance: 'precipitation_probability_max',
  gustKmh: 'wind_gusts_10m_max',
  uvMax: 'uv_index_max',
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
