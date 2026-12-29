// Long-term averages for Beitar Illit's city centre, 1991-2020, by month: mean daily high, mean daily low, rain in mm, days with 1 mm or more.
// Computed from the ERA5 reanalysis through Open-Meteo's archive (CC BY 4.0). A model estimate, not a station record.
export const NORMALS = [
  [13.7, 5.7, 53.8, 8.7], [14.8, 6.1, 47.6, 8.1], [18.3, 8, 33, 6.2], [23, 11, 12.8, 2.9], [27.6, 14.6, 6.7, 1.5], [30.6, 17.2, 0.8, 0.2],
  [32.5, 19.2, 0.1, 0], [32.7, 19.8, 0.1, 0], [30.8, 18.6, 1.3, 0.5], [27, 16.4, 10.4, 2.5], [20.7, 11.9, 22.7, 4.7], [15.7, 7.8, 37.2, 6.8],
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
