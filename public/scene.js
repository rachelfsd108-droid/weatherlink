// The living sky behind the home page. It draws what is really happening outside: the hour, the season, clouds, rain, snow, fog and wind.
const scene = (() => {
  const canvas = document.getElementById('scene'), box = canvas.parentElement, ctx = canvas.getContext('2d');
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  // The picture also stands still when the visitor stops motion in the accessibility menu (a11y.js).
  const still = { get matches() { return media.matches || document.documentElement.classList.contains('calm'); } };
  const HOUR_MS = 3_600_000, DAY_MS = 24 * HOUR_MS;
  const clamp = (v, lo = 0, hi = 1) => Math.min(Math.max(v, lo), hi);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const css = (c, a = 1) => `rgba(${c.map(Math.round).join()},${a})`;
  // The same "random" numbers each time, so hills and houses never jump.
  const rand = (seed) => { const x = Math.sin(seed * 127.1) * 43758.5453; return x - Math.floor(x); };

  // Each sky from top to horizon.
  const SKY = {
    night: ['#0a1633', '#1a3768', '#40588a'], greyNight: ['#0d1828', '#1d2c42', '#33445a'], golden: ['#1b3b70', '#66709f', '#f0ae78'],
    summer: ['#0d549f', '#2f86c6', '#d9dfc4'], autumn: ['#1c5c9a', '#4a90bf', '#e2d5bd'], winter: ['#1f5f98', '#4f8db9', '#c6dae4'], spring: ['#15599f', '#3f92c8', '#cfe5dc'],
    cloud: ['#38566f', '#5d7c94', '#a5b7c2'], rain: ['#26394b', '#41586c', '#758797'], storm: ['#18222f', '#2c3a48', '#525f6b'], snow: ['#4b627a', '#7288a0', '#b4c2ce'], fog: ['#576a7a', '#77889', '#a9b4bb'], dust: ['#77592f', '#a07a47', '#cfae7c'],
  };
  SKY.fog[1] = '#778899';
  const LAND = { summer: ['#bfa26c', '#a98a52', '#8a6f40'], autumn: ['#a98f63', '#8f7446', '#705a36'], winter: ['#7f9a72', '#5f8255', '#456a45'], spring: ['#8fae6c', '#6f9a50', '#4f7f41'] };
  const NIGHT_LAND = ['#4c5d88', '#2f4269', '#172a4b'].map(rgb), SOIL = rgb('#0b1830');

  let W = 0, H = 0, now = null, from = null, blend = 1, base = null, drops = [], flakes = [], clouds = [], raf = 0, last = 0, clock = 0, flash = 0, seen = true, star = null, birds = null;

  function season(t) { const m = new Date(t).getMonth(); return m >= 5 && m <= 8 ? 'summer' : m >= 9 && m <= 10 ? 'autumn' : m >= 2 && m <= 4 ? 'spring' : 'winter'; }
  // How much daylight there is, how close the sun is to the horizon, and how far it is along its way.
  function light(t, sun) {
    const rise = sun?.sunrise ?? new Date(t).setHours(6, 0, 0, 0), set = sun?.sunset ?? new Date(t).setHours(18, 0, 0, 0);
    const since = (((t - rise) % DAY_MS) + DAY_MS) % DAY_MS, long = set - rise, part = since / long;
    const edge = Math.min(since, DAY_MS - since, Math.abs(since - long)) / 60_000, up = part <= 1;
    return { day: clamp(up ? 0.5 + edge / 90 : 0.5 - edge / 90), gold: clamp(1 - edge / 75), part, up };
  }
  function look({ t, sky, sun, rainMm = 0, windKmh = 0, rainbow = false }) {
    const s = season(t), l = light(t, sun), clear = ['sun', 'part', 'wind'].includes(sky);
    const day = clear ? SKY[s] : SKY[sky] ?? SKY.cloud, night = clear ? SKY.night : SKY.greyNight;
    const colors = [0, 1, 2].map((i) => { const c = mix(rgb(night[i]), rgb(day[i]), l.day); return clear || sky === 'cloud' ? mix(c, rgb(SKY.golden[i]), l.gold * (clear ? 0.9 : 0.35)) : c; });
    const bright = l.day * (clear ? 1 : 0.72), white = sky === 'snow';
    const land = [0, 1, 2].map((i) => mix(mix(NIGHT_LAND[i], white ? rgb('#dfe8ef') : rgb(LAND[s][i]), bright * 0.92 + (white ? 0.08 : 0)), colors[2], [0.45, 0.22, 0.05][i] * (sky === 'fog' || sky === 'dust' ? 1.8 : 1)));
    const cover = { sun: 0, part: 4, wind: 3, cloud: 9, fog: 5, rain: 10, storm: 12, snow: 9, dust: 0 }[sky] ?? 4;
    const wet = ['rain', 'storm'].includes(sky);
    return { t, sky, s, ...l, clear, colors, land, soil: mix(SOIL, white ? rgb('#1d3350') : mix(rgb(LAND[s][2]), rgb('#10294b'), 0.72), l.day * 0.55), cover, wet, rain: wet ? clamp(90 + rainMm * 70, 90, 480) : 0, snow: white ? 170 : 0, wind: windKmh, rainbow: rainbow && l.up && l.part > 0.05 && l.part < 0.95 };
  }

  // On a phone the town stands in the gap below the first words, and everything after it is on the dark ground.
  const words = box.querySelector('.now > div'), phone = () => matchMedia('(max-width: 800px)').matches;
  let line = 0;
  const middle = (e) => (e.offsetLeft + e.offsetWidth / 2) / W, note = box.querySelector('.note');
  // The free sky between the two columns of words, as [center, half of its width]. The sun and the moon move there.
  function gap() {
    if (phone()) return document.dir === 'ltr' ? [0.79, 0.09] : [0.21, 0.09];
    const [a, b] = [words, note].sort((x, y) => x.offsetLeft - y.offsetLeft), from = (a.offsetLeft + a.offsetWidth) / W, to = b.offsetLeft / W;
    return [(from + to) / 2, clamp((to - from) / 2 - 0.05, 0, 0.09)];
  }
  const horizon = () => line;
  const ridge = (x, i) => horizon() + H * [-0.015, 0.02, 0.055, 0.1][i] * (phone() ? 780 / H : 1) + Math.min(H, 900) * 0.017 * (Math.sin(x / 190 + [1, 2.6, 4, 5.2][i]) + 0.5 * Math.sin(x / 83 + [2.3, 6, 9.2, 12][i]));
  function hill(g, i, color) {
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W + 12; x += 12) g.lineTo(x, ridge(x, i));
    g.lineTo(W, H);
    g.fillStyle = color;
    g.fill();
  }
  // The moon as it really is tonight.
  function moon(g, v) {
    const age = ((((v.t - Date.UTC(2000, 0, 6, 18, 14)) / DAY_MS) % 29.530588) + 29.530588) % 29.530588, lit = age / 29.530588, r = Math.min(W, H) * 0.034;
    const x = W * gap()[0], y = phone() ? line * 0.5 : H * 0.2, glow = g.createRadialGradient(x, y, r * 0.5, x, y, r * 6);
    glow.addColorStop(0, `rgba(255,240,205,${0.28 * Math.sin(Math.PI * lit) + 0.04})`);
    glow.addColorStop(1, 'rgba(255,240,205,0)');
    g.fillStyle = glow;
    g.fillRect(x - r * 6, y - r * 6, r * 12, r * 12);
    g.fillStyle = 'rgba(255,240,205,.08)';
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    // Lit from the right while it grows, and from the left while it shrinks.
    const side = lit < 0.5 ? 1 : -1, bulge = Math.cos(2 * Math.PI * lit) * r;
    g.fillStyle = '#fff3d6';
    g.beginPath();
    g.arc(x, y, r, -Math.PI / 2, Math.PI / 2, side < 0);
    g.ellipse(x, y, Math.abs(bulge), r, 0, Math.PI / 2, -Math.PI / 2, side > 0 ? bulge > 0 : bulge < 0);
    g.fill();
  }
  function town(g, v) {
    const stone = mix(rgb('#14263f'), v.sky === 'snow' ? rgb('#e9e4d8') : rgb('#dccba6'), v.day * (v.clear ? 0.92 : 0.66)), lit = clamp(1 - v.day * 1.6), friday = new Date(v.t).getDay() === 5;
    const n = Math.round(clamp(W * 0.38, 150, 700) / 17), start = phone() ? W * 0.04 : clamp(middle(words) * W - n * 8.5, 20, W - n * 17 - 20);
    for (let k = 0; k < n; k++) {
      const x = start + k * 17, w = 13 + rand(k + 1) * 8, h = 15 + rand(k + 40) * 26, y = ridge(x + w / 2, 2) + 3;
      g.fillStyle = css(mix(stone, [0, 0, 0], rand(k + 80) * 0.16));
      g.fillRect(x, y - h, w, h + 8);
      if (rand(k + 9) > 0.72 && v.sky !== 'snow') { g.fillStyle = css(mix(rgb('#1b2338'), rgb('#a4583f'), v.day * 0.9)); g.beginPath(); g.moveTo(x - 1.5, y - h); g.lineTo(x + w / 2, y - h - 6); g.lineTo(x + w + 1.5, y - h); g.fill(); }
      for (let row = 0; row < Math.floor((h - 5) / 7); row++) for (let col = 0; col < 3; col++) {
        const on = rand(k * 31 + row * 7 + col) < (friday ? 0.85 : 0.55);
        g.fillStyle = lit > 0.05 && on ? `rgba(255,208,120,${0.35 + 0.6 * lit})` : css(mix(stone, rgb('#22344d'), 0.45), 0.55);
        g.fillRect(x + 2.4 + col * (w - 4) / 3, y - h + 4 + row * 7, 2.2, 3);
      }
    }
  }
  // Everything that stands still is painted once, and again only when the sky changes.
  function paint(v) {
    const b = document.createElement('canvas'), d = canvas.width / W;
    b.width = canvas.width; b.height = canvas.height;
    const g = b.getContext('2d');
    g.scale(d, d);
    const y0 = horizon(), sky = g.createLinearGradient(0, 0, 0, y0 + H * 0.05);
    v.colors.forEach((c, i) => sky.addColorStop([0, 0.55, 1][i], css(c)));
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    if (v.clear && v.day < 0.5) for (let k = 0; k < W / 11; k++) { g.fillStyle = `rgba(255,255,255,${(0.2 + rand(k) * 0.65) * (1 - v.day * 2)})`; g.beginPath(); g.arc(rand(k + 300) * W, rand(k + 700) ** 1.4 * y0 * 0.8, 0.4 + rand(k + 50) * 0.8, 0, 7); g.fill(); }
    if (v.clear && !v.up && v.day < 0.35) moon(g, v);
    if (v.clear && v.up) {
      // From right to left, like the hours on the line below.
      const x = W * (gap()[0] + gap()[1] * (1 - 2 * v.part)), y = y0 - Math.sin(Math.PI * v.part) * y0 * (phone() ? 0.62 : 0.73), r = Math.min(W, H) * 0.04;
      const glow = g.createRadialGradient(x, y, r * 0.4, x, y, r * 8), warm = mix(rgb('#fff6da'), rgb('#ffc27d'), v.gold);
      glow.addColorStop(0, css(warm, 0.85)); glow.addColorStop(0.14, css(warm, 0.4)); glow.addColorStop(1, css(warm, 0));
      g.fillStyle = glow;
      g.fillRect(x - r * 8, y - r * 8, r * 16, r * 16);
      g.fillStyle = css(mix([255, 252, 238], rgb('#ffdca6'), v.gold));
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    if (v.rainbow) ['#ff6b5e', '#ffa94d', '#ffe066', '#69db7c', '#4dabf7', '#9775fa'].forEach((c, i) => { g.strokeStyle = css(rgb(c), 0.32); g.lineWidth = 7; g.beginPath(); g.arc(W * (phone() ? 0.3 : 0.42), y0 + 60, y0 * (phone() ? 0.72 : 0.92) - i * 7, Math.PI, 2 * Math.PI); g.stroke(); });
    hill(g, 0, css(v.land[0]));
    hill(g, 1, css(v.land[1]));
    town(g, v);
    hill(g, 2, css(v.land[2]));
    if (v.s === 'spring' && v.day > 0.4 && v.sky !== 'snow') for (let k = 0; k < W / 9; k++) { const x = rand(k + 11) * W, top = ridge(x, 2); g.fillStyle = ['#e0483e', '#f4d35e', '#fff'][k % 3]; g.globalAlpha = 0.8 * v.day; g.fillRect(x, top + 5 + rand(k + 90) * H * 0.035, 2, 2); g.globalAlpha = 1; }
    hill(g, 3, css(v.soil));
    return b;
  }

  // One soft cloud, made once for each tone.
  const puffs = new Map();
  function puff(tone) {
    if (puffs.has(tone)) return puffs.get(tone);
    const c = document.createElement('canvas');
    c.width = 420; c.height = 170;
    const g = c.getContext('2d');
    for (let k = 0; k < 46; k++) {
      const u = rand(k + 5), x = 70 + u * 280, r = 22 + Math.sin(Math.PI * u) * 34 * (0.6 + rand(k + 60) * 0.5), y = 118 - rand(k + 33) * 50 * Math.sin(Math.PI * u);
      const s = g.createRadialGradient(x, y - r * 0.2, 0, x, y, r);
      s.addColorStop(0, `rgba(${tone},.3)`); s.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = s;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    puffs.set(tone, c);
    return c;
  }
  function people(v) {
    clouds = Array.from({ length: v.cover }, (_, k) => ({ x: rand(k + 21) * (W + 500) - 250, y: horizon() * (0.12 + rand(k + 71) * (v.cover > 8 ? 0.62 : 0.5)), size: (0.7 + rand(k + 13)) * clamp(W / 1100, 0.55, 1.25), speed: 3 + rand(k + 3) * 5 }));
    drops = Array.from({ length: Math.round(v.rain * clamp(W / 1200, 0.45, 1.3)) }, (_, k) => ({ x: Math.random() * W * 1.3, y: Math.random() * H, deep: 0.45 + rand(k) * 0.55 }));
    flakes = Array.from({ length: Math.round(v.snow * clamp(W / 1200, 0.45, 1.3)) }, (_, k) => ({ x: Math.random() * W, y: Math.random() * H, r: 0.9 + rand(k) * 2, a: rand(k + 4) * 7 }));
  }

  function frame(dt) {
    const v = now, y0 = horizon();
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    if (from && blend < 1) { blend = Math.min(blend + dt * 2.2, 1); ctx.globalAlpha = 1; ctx.drawImage(from, 0, 0, W, H); ctx.globalAlpha = blend; ctx.drawImage(base, 0, 0, W, H); ctx.globalAlpha = 1; } else { from = null; ctx.drawImage(base, 0, 0, W, H); }
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, y0 + H * 0.03); ctx.clip();
    const dark = ['rain', 'storm'].includes(v.sky), tone = v.day < 0.4 ? '96,116,152' : v.sky === 'dust' ? '205,172,120' : dark ? '176,190,204' : '255,255,255';
    ctx.globalAlpha = (v.day < 0.4 ? 0.5 : dark ? 0.5 : v.cover > 8 ? 0.42 : 0.72) * blend;
    for (const c of clouds) {
      const w = 420 * c.size * (v.cover > 8 ? 1.7 : 1), h = 170 * c.size;
      c.x -= dt * c.speed * (1 + v.wind / 12);
      if (c.x < -w) c.x = W + 20;
      ctx.drawImage(puff(tone), c.x, c.y - h / 2, w, h);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    // A quiet shade behind the words keeps them easy to read on a bright sky.
    const dim = v.day * ({ snow: 0.5, cloud: 0.46, fog: 0.46 }[v.sky] ?? 0.34);
    for (const [x, y, rx, ry] of phone() ? [[W * 0.7, y0 * 0.6, W * 0.95, y0 * 0.55]] : [[W * middle(words), y0 * 0.5, W * 0.3, y0 * 0.62], [W * middle(note), y0 * 0.52, W * 0.3, y0 * 0.62]]) {
      ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry);
      const s = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      s.addColorStop(0, `rgba(10,32,62,${dim})`); s.addColorStop(0.55, `rgba(10,32,62,${dim * 0.72})`); s.addColorStop(1, 'rgba(10,32,62,0)');
      ctx.fillStyle = s; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
    }
    if (v.sky === 'fog' || v.sky === 'dust') for (let k = 0; k < 4; k++) {
      const y = y0 * (0.72 + k * 0.13), s = ctx.createLinearGradient(0, y - H * 0.09, 0, y + H * 0.09), c = v.sky === 'fog' ? mix(rgb('#5b6b7c'), rgb('#e6ebee'), v.day) : rgb('#d8b98a'), a = 0.3 + 0.1 * Math.sin(clock / 5 + k * 2);
      s.addColorStop(0, css(c, 0)); s.addColorStop(0.5, css(c, a)); s.addColorStop(1, css(c, 0));
      ctx.fillStyle = s;
      ctx.fillRect(0, y - H * 0.09, W, H * 0.18);
    }
    if (drops.length) {
      const lean = clamp(v.wind / 55, 0.04, 0.8);
      for (const near of [false, true]) {
        ctx.strokeStyle = near ? 'rgba(214,234,250,.5)' : 'rgba(200,222,242,.26)';
        ctx.lineWidth = near ? 1.3 : 0.9;
        ctx.beginPath();
        for (const d of drops) {
          if ((d.deep > 0.75) !== near) continue;
          const fall = 760 * d.deep, long = 24 * d.deep;
          d.y += fall * dt; d.x -= fall * lean * dt;
          if (d.y > H) { d.y = -long; d.x = Math.random() * W * (1 + lean); }
          ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + long * lean, d.y - long);
        }
        ctx.stroke();
      }
      // Little rings where the rain meets the ground.
      ctx.strokeStyle = 'rgba(200,225,245,.35)';
      ctx.lineWidth = 1;
      for (let k = 0; k < drops.length / 14; k++) { const age = (clock * 1.7 + rand(k)) % 1, round = Math.floor(clock * 1.7 + rand(k)), x = rand(k * 3 + round) * W, y = ridge(x, 3) + 6 + rand(k + round) * H * 0.03; ctx.globalAlpha = 1 - age; ctx.beginPath(); ctx.ellipse(x, y, 1 + age * 8, 0.5 + age * 2.4, 0, 0, 7); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    if (flakes.length) {
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.beginPath();
      for (const f of flakes) { f.y += (26 + f.r * 20) * dt; f.x += (Math.sin(clock + f.a) * 14 - v.wind * 1.2) * dt; if (f.y > H) { f.y = -4; f.x = Math.random() * W * 1.2; } if (f.x < -5) f.x = W + 4; ctx.moveTo(f.x + f.r, f.y); ctx.arc(f.x, f.y, f.r, 0, 7); }
      ctx.fill();
    }
    // One soft flash now and then, never a flicker.
    if (v.sky === 'storm' && !still.matches) {
      flash = flash > 0 ? flash - dt * 1.4 : Math.random() < dt / 11 ? 1 : 0;
      if (flash > 0) { ctx.fillStyle = `rgba(214,226,255,${0.26 * flash})`; ctx.fillRect(0, 0, W, y0 + H * 0.05); }
    }
    if (v.clear && v.day < 0.2 && !still.matches) {
      if (!star && Math.random() < dt / 24) star = { x: W * (0.3 + Math.random() * 0.4), y: H * 0.06 + Math.random() * H * 0.1, a: 1 };
      if (star) { const s = ctx.createLinearGradient(star.x, star.y, star.x + 90, star.y - 34); s.addColorStop(0, `rgba(255,255,255,${star.a})`); s.addColorStop(1, 'rgba(255,255,255,0)'); ctx.strokeStyle = s; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(star.x, star.y); ctx.lineTo(star.x + 90, star.y - 34); ctx.stroke(); star.x -= 520 * dt; star.y += 196 * dt; star.a -= dt * 1.1; if (star.a <= 0) star = null; }
    }
    // Storks pass over the hills in spring and autumn.
    if (v.clear && v.day > 0.6 && ['spring', 'autumn'].includes(v.s) && !still.matches) {
      if (!birds && Math.random() < dt / 14) birds = { x: W + 40, y: H * (0.3 + Math.random() * 0.1) };
      if (birds) {
        birds.x -= 46 * dt;
        ctx.strokeStyle = 'rgba(20,34,58,.75)'; ctx.lineWidth = 1.4;
        for (let k = 0; k < 9; k++) { const row = Math.ceil(k / 2), x = birds.x + row * 17, y = birds.y + (k % 2 ? -1 : 1) * row * 8, flap = Math.sin(clock * 5 + k) * 3; ctx.beginPath(); ctx.moveTo(x - 6, y - flap); ctx.quadraticCurveTo(x - 2, y - 2, x, y); ctx.quadraticCurveTo(x + 2, y - 2, x + 6, y - flap); ctx.stroke(); }
        if (birds.x < -220) birds = null;
      }
    }
  }
  function loop(at) {
    raf = 0;
    if (!now || !seen || document.hidden) return;
    if (still.matches) return run();
    const dt = Math.min((at - last) / 1000, 0.05);
    // About thirty pictures a second look smooth here and keep a phone cool.
    if (at - last >= 30) { last = at; clock += dt; frame(dt); }
    raf = requestAnimationFrame(loop);
  }
  const run = () => { if (still.matches) { if (now) { blend = 1; frame(0); } } else if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } };
  function size() {
    const w = box.clientWidth, h = box.clientHeight;
    const at = phone() ? words.offsetTop + words.offsetHeight + 12 : h * 0.55;
    if (!w || !h || (w === W && h === H && at === line)) return;
    W = w; H = h;
    line = at;
    const d = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
    if (now) { from = null; blend = 1; base = paint(now); people(now); run(); }
  }
  new ResizeObserver(size).observe(box);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) run(); }).observe(box);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) run(); });
  for (const [target, event] of [[media, 'change'], [document, 'a11y']]) target.addEventListener(event, () => run());

  let key = '';
  return {
    show(what) {
      size();
      const k = [Math.round(what.t / 300_000), what.sky, Math.round((what.rainMm ?? 0) * 2), Math.round((what.windKmh ?? 0) / 5), what.rainbow].join();
      if (k === key || !W) return;
      const next = look(what), same = now && now.sky === next.sky && now.rain === next.rain;
      key = k;
      from = base; blend = from ? 0 : 1;
      now = next;
      base = paint(now);
      if (!same) people(now);
      box.dataset.sky = what.sky;
      run();
    },
  };
})();
