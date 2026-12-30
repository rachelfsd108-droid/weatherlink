api('/api/climate').then(({ yearly: { from, tempC } }) => {
  const mean = (list) => list.reduce((a, v) => a + v, 0) / list.length;
  const early = mean(tempC.slice(0, 30)), late = mean(tempC.slice(-10)), last = from + tempC.length - 1;
  const top = tempC.indexOf(Math.max(...tempC)), low = tempC.indexOf(Math.min(...tempC));
  $('lead').textContent = `בעשר השנים האחרונות היה כאן חם בממוצע ב-${num(late - early)} מעלות לעומת השנים ${from} עד ${from + 29}.`;
  $('tiles').replaceChildren(...[['warm', 'השינוי', `${num(late - early)}°`], ['sun', 'השנה הכי חמה', `${from + top}, ${num(tempC[top])}°`], ['frost', 'השנה הכי קרירה', `${from + low}, ${num(tempC[low])}°`]].map(([ic, name, v]) => el('div', null, {}, withIcon('dt', ic, name), el('dd', v))));
  const W = innerWidth < 700 ? 420 : 900, H = 300, L = 44, R = 14, T = 14, B = 30, lo = 15, hi = 20;
  const x = (i) => L + (i / (tempC.length - 1)) * (W - L - R), y = (v) => H - B - ((v - lo) / (hi - lo)) * (H - T - B);
  const readout = el('span', null, { 'aria-live': 'polite' }), show = (i) => { readout.textContent = `${from + i}: ${num(tempC[i])}°`; };
  const plot = svg('svg', { class: 'plot', viewBox: `0 0 ${W} ${H}`, tabindex: 0, role: 'img', style: 'height:auto', 'aria-label': `טמפרטורה שנתית ממוצעת, ${from} עד ${last}. חצים ימינה ושמאלה למעבר בין שנים` });
  for (let v = lo; v <= hi; v++) plot.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--line)' }), svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, `${v}°`));
  for (let i = 0; i < tempC.length; i += W < 700 ? 25 : 15) plot.append(svg('text', { x: x(i), y: H - 8, 'text-anchor': i ? 'middle' : 'start' }, from + i));
  const dot = svg('circle', { r: 6, fill: 'var(--series)', stroke: 'var(--surface)', 'stroke-width': 2 });
  plot.append(svg('path', { d: tempC.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(''), fill: 'none', stroke: 'var(--series)', 'stroke-width': 3, 'stroke-linejoin': 'round' }), dot);
  let at = tempC.length - 1;
  const select = (i) => { at = Math.max(0, Math.min(tempC.length - 1, i)); dot.setAttribute('cx', x(at)); dot.setAttribute('cy', y(tempC[at])); show(at); };
  select(at);
  plot.addEventListener('pointermove', (e) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(plot.getScreenCTM().inverse()).x; select(Math.round(((p - L) / (W - L - R)) * (tempC.length - 1))); });
  plot.addEventListener('keydown', (e) => { const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (step) { e.preventDefault(); select(at + step); } });
  $('chart').append(el('figcaption', null, {}, withIcon('b', 'temp', 'ממוצע שנתי'), readout), plot);
  const decades = [];
  for (let i = 0; i < tempC.length; i += 10) { const part = tempC.slice(i, i + 10); decades.push([`${from + i} עד ${from + i + part.length - 1}`, mean(part)]); }
  $('decades').replaceChildren(...decades.map(([name, v]) => el('tr', null, {}, el('td', null, {}, withIcon('span', 'calendar', name)), el('td', `${num(v)}°`))));
}).catch((err) => { $('status').textContent = err.message; });
