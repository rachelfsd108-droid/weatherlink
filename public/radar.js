const HOME = [31.70, 35.12];
// The radar pictures stop at zoom 7, so closer zooms stretch them.
const map = L.map('map', { center: HOME, zoom: 8, minZoom: 5, maxZoom: 10, scrollWheelZoom: false, zoomControl: false });
L.control.zoom({ zoomInTitle: 'הגדלת המפה', zoomOutTitle: 'הקטנת המפה' }).addTo(map);
map.attributionControl.setPrefix('<a href="https://leafletjs.com/" rel="noopener">Leaflet</a>');
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 10, opacity: 0.75, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a>' }).addTo(map);
L.circleMarker(HOME, { radius: 7, color: '#0b2f66', weight: 3, fillColor: '#fcc21f', fillOpacity: 1 }).addTo(map).bindTooltip('ביתר עילית', { permanent: true, direction: 'top', offset: [0, -8] });

let frames = [], timer = 0;
// Some internet filters swap a picture for a small blank one. Stretched over the map it would look like a white cloud, so it is hidden.
function checkTile({ tile }) {
  if (tile.naturalWidth >= 256) return;
  tile.style.visibility = 'hidden';
  $('status').textContent = 'חלק מתמונת המכ"ם נחסם במכשיר הזה, כנראה בגלל סינון אינטרנט. ייתכן שיורד גשם גם במקום שנראה ריק.';
}
const layerOf = (f) => (f.layer ??= L.tileLayer(`${f.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`, { maxNativeZoom: 7, maxZoom: 10, opacity: 0, zIndex: 5 }).on('tileload', checkTile).addTo(map));
function show(i) {
  $('frame').value = i;
  frames.forEach((f, k) => f.layer?.setOpacity(k === i ? 0.75 : 0));
  layerOf(frames[i]).setOpacity(0.75);
  $('when').textContent = time(frames[i].t);
}
function stop() {
  clearInterval(timer);
  timer = 0;
  $('play').lastChild.data = 'הפעלה';
}
async function loadRadar() {
  try {
    const { host, radar } = await (await fetch('https://api.rainviewer.com/public/weather-maps.json')).json();
    stop();
    frames.forEach((f) => f.layer?.remove());
    frames = radar.past.map((f) => ({ host, path: f.path, t: f.time * 1000 }));
    if (!frames.length) throw new Error('empty');
    $('frame').max = frames.length - 1;
    $('status').textContent = '';
    show(frames.length - 1);
  } catch { $('status').textContent = 'תמונת המכ"ם לא זמינה כרגע. כדאי לנסות שוב בעוד כמה דקות.'; }
}
$('frame').addEventListener('input', () => { stop(); if (frames.length) show(Number($('frame').value)); });
$('play').addEventListener('click', () => {
  if (timer) return stop();
  if (!frames.length) return;
  $('play').lastChild.data = 'עצירה';
  timer = setInterval(() => show((Number($('frame').value) + 1) % frames.length), 700);
});
loadRadar();
setInterval(() => { if (!document.hidden && !timer) loadRadar(); }, 10 * 60_000);

const picture = new URLSearchParams({ service: 'WMS', version: '1.1.1', request: 'GetMap', layers: 'mtg_fd:ir105_hrfi', styles: '', bbox: '24,26,42,38', width: 900, height: 600, srs: 'EPSG:4326', format: 'image/jpeg' });
const hideSatellite = () => { $('satellite').closest('section').hidden = true; };
$('satellite').addEventListener('error', hideSatellite);
$('satellite').addEventListener('load', () => { if ($('satellite').naturalWidth < 100) hideSatellite(); });
$('satellite').src = `https://view.eumetsat.int/geoserver/wms?${picture}`;
