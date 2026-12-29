// Measured averages of the Jerusalem Centre station, 1991-2020, by month: mean daily high, mean daily low, rain in mm, days with 1 mm or more.
// It is the closest long record we have; Beitar Illit has none. Source: NOAA normals, as listed in https://en.wikipedia.org/wiki/Jerusalem.
// The yearly rain (525 mm) agrees with the Israel Meteorological Service's 522 mm. Model archives show less than half of it, so they are not used here.
export const NORMALS = [
  [12.7, 6.7, 136.8, 9.2], [14, 7.3, 117.9, 8.5], [17.4, 9.5, 67.2, 6.2], [22, 12.5, 21.8, 2.4], [26.2, 16.2, 7.1, 0.8], [28.6, 18.3, 0.3, 0],
  [30, 20, 0, 0], [30.3, 20.2, 0, 0], [28.9, 19.1, 0.7, 0.2], [25.9, 17.3, 10.3, 1.9], [19.9, 12.9, 51.1, 4.7], [14.9, 8.8, 112.3, 7.7],
].map(([maxC, minC, rainMm, rainDays]) => ({ maxC, minC, rainMm, rainDays }));

// The rain season runs from September to August. Returns its first day.
export const seasonStart = (day) => `${Number(day.slice(0, 4)) - (day.slice(5, 7) < '09' ? 1 : 0)}-09-01`;

// Average rain from the season's start up to and including `day`.
export function normalSoFar(day) {
  let mm = 0, days = 0;
  for (let t = Date.parse(seasonStart(day)); t <= Date.parse(day); t += 86_400_000) {
    const d = new Date(t), n = NORMALS[d.getUTCMonth()];
    const length = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    mm += n.rainMm / length;
    days += n.rainDays / length;
  }
  return { rainMm: Math.round(mm), rainDays: Math.round(days) };
}

// Yearly mean temperature around Beitar Illit since 1950, from the ERA5 reanalysis through Open-Meteo's archive (CC BY 4.0).
export const YEARLY = { from: 1950, tempC: [16.27, 16.64, 16.71, 15.8, 16.5, 16.96, 16.48, 16.52, 16.97, 15.76, 17.47, 16.22, 17.48, 17.38, 16.01, 16.76, 17.31, 15.81, 16.71, 16.92, 16.56, 16.31, 16.1, 16.57, 16.49, 16.43, 16.35, 16.63, 16.81, 17.06, 16.61, 16.39, 15.83, 15.64, 16.25, 16.67, 16.48, 16.35, 16.52, 16.44, 16.57, 16.48, 15.43, 16.62, 17.12, 16.69, 17.27, 16.71, 17.87, 17.84, 17.1, 17.73, 17.65, 17.5, 17.34, 17.18, 17.07, 17.38, 17.83, 17.9, 19.28, 17.24, 17.85, 17.73, 17.78, 17.65, 18.18, 17.96, 18.62, 17.87, 18.19, 18.6, 17.83, 18.66, 18.28, 18.28] };
