const skyIcon = (code, day = true) => { const sky = skyOf(code); return icon(!day && ['sun', 'part'].includes(sky) ? 'moon' : sky, SKIES[sky]); };
api('/api/cities').then(({ at, cities }) => {
  $('status').textContent = at ? `עודכן ${ago(at)}` : 'הנתונים עוד לא הגיעו. כדאי לנסות שוב בעוד כמה דקות.';
  for (const group of ['israel', 'world']) {
    $(group).replaceChildren(...cities.filter((c) => c.group === group).map((c) => el('li', null, {},
      el('header', null, {}, el('h3', c.name), skyIcon(c.code, c.isDay), el('b', deg(c.nowC))),
      el('div', null, {}, ...c.days.slice(1, 4).map((d) => el('span', null, {}, el('b', weekday(d.day)), skyIcon(d.code), range(d.maxC, d.minC), ...(d.rainChance >= 20 ? [withIcon('small', 'drop', `${d.rainChance}%`)] : [])))))));
  }
}).catch((err) => { $('status').textContent = err.message; });
