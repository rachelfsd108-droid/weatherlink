api('/api/home').then(({ current: c, ahead }) => {
  const coldest = ahead.toSorted((a, b) => a.minC - b.minC)[0], snowy = ahead.filter((d) => d.icon === 'snow');
  const name = (d) => `${longWeekday(noon(d.day))} ${shortDate(noon(d.day))}`;
  $('stats').replaceChildren(...[['temp', 'עכשיו', c?.temperatureC == null ? '–' : `${num(c.temperatureC)}°`], ['frost', 'הלילה הכי קר השבוע', coldest ? deg(coldest.minC) : '–'], ['snowman', 'ימים עם שלג בתחזית', String(snowy.length)]]
    .map(([ic, label, v]) => el('div', null, {}, icon(ic), el('span', label), el('b', v))));
  $('status').textContent = !ahead.length ? 'אין כרגע תחזית. כדאי לנסות שוב מאוחר יותר.' : snowy.length ? `בתחזית מופיע שלג: ${snowy.map(name).join(', ')}. כדאי לבדוק שוב ככל שמתקרבים.` : 'לא צפוי שלג בשבוע הקרוב.';
  $('days').replaceChildren(...ahead.map((d) => el('li', null, {}, el('div', null, { class: 'date' }, el('b', weekday(d.day)), el('small', shortDate(noon(d.day)))), icon(d.icon, SKIES[d.icon]), el('div', null, { class: 'what' }, el('b', d.text)),
    el('span', null, { class: 'deg' }, icon('sun', 'ביום'), el('strong', deg(d.maxC))), el('span', null, { class: 'deg' }, icon('moon', 'בלילה'), el('strong', deg(d.minC))))));
}).catch((err) => { $('status').textContent = err.message; });
