// Messages show at the bottom of the screen. A success leaves by itself; a problem stays.
let hush = 0;
function say(text, good) {
  clearTimeout(hush);
  $('status').className = good ? 'good' : '';
  $('status').replaceChildren(...(text ? [icon(good ? 'ok' : 'info'), text] : []));
  if (good) hush = setTimeout(() => say(''), 6_000);
}

// Runs one admin action, reports the result, and refreshes the lists.
async function act(path, body, done) {
  try {
    await api(`/api/admin/${path}`, body);
    await load();
    say(done, true);
    return true;
  } catch (err) {
    if (err.status === 401) showLogin();
    say(err.message);
    return false;
  }
}
// A table: the names of the columns with their icons, then the rows. With no rows, one line says so.
function fill(table, columns, rows, empty) {
  $(table).replaceChildren(el('thead', null, {}, el('tr', null, {}, ...columns.map(([ic, name]) => withIcon('th', ic, name, { scope: 'col' })))),
    el('tbody', null, {}, ...(rows.length ? rows : [el('tr', null, {}, el('td', null, { colspan: columns.length }, withIcon('span', 'ok', empty, { class: 'empty' })))])));
}
const cells = (...list) => el('tr', null, {}, ...list.map((c) => (c instanceof Element && c.matches('td, th') ? c : el('td', null, {}, c ?? ''))));
const words = (title, body) => el('td', null, { class: 'words' }, el('b', title), ...(body ? [el('p', body)] : []));
const actions = (...list) => el('div', null, { class: 'acts' }, ...list);
const button = (ic, label, run) => { const b = withIcon('button', ic, label, { type: 'button' }); b.addEventListener('click', run); return b; };
// Deleting takes a second click, because it cannot be undone.
const deleteButton = (run) => againButton('trash', 'מחיקה', 'למחוק לתמיד?', run);
function againButton(ic, label, sure, run) {
  const b = button(ic, label, () => {
    if (b.dataset.sure) return run();
    b.dataset.sure = '1';
    b.lastChild.data = sure;
    setTimeout(() => { delete b.dataset.sure; b.lastChild.data = label; }, 4_000);
  });
  return b;
}

// ---------- Forecast values ----------

// Each field: key, icon, label, and for numbers the limits and unit.
const RAIN = [['rainChance', 'umbrella', 'סיכוי לגשם', { min: 0, max: 100, unit: '%' }], ['rainMm', 'drop', 'כמות גשם', { min: 0, max: 200, step: 0.1, unit: ' מ"מ' }]];
const WARMTH = { min: -20, max: 55, unit: '°' }, SPEED = { min: 0, max: 250, unit: ' קמ"ש' };
const DAY_FIELDS = [['maxC', 'sun', 'מעלות ביום', WARMTH], ['minC', 'moon', 'מעלות בלילה', WARMTH], ['icon', 'part', 'שמיים'], ...RAIN, ['text', 'pencil', 'תיאור קצר']];
const HOUR_FIELDS = [['temperatureC', 'temp', 'מעלות', WARMTH], ['icon', 'part', 'שמיים'], ...RAIN, ['windKmh', 'breeze', 'רוח', SPEED], ['gustKmh', 'gust', 'משבי רוח', SPEED]];
const HOUR_SKIES = ['sun', 'part', 'cloud', 'fog', 'rain', 'snow', 'storm'];
const written = (own, key) => own?.[key] !== undefined && own?.[key] !== null && own[key] !== '';
const rounded = (v, limits) => (v === null || v === undefined ? '' : String(limits.step ? Math.round(v * 10) / 10 : Math.round(v)));

// The values as the site shows them, ready to change inside the table. Nothing is sent before "שמירה".
const dayName = (day) => (day === state.days[0].day ? 'היום' : weekday(day));
function valueTable({ form, fields, skies, items, name, hidden, down, save }) {
  const table = $(form).querySelector('table'), bar = $(form).querySelector('.savebar');
  let rows = [];
  const changed = () => rows.filter((row) => row.inputs.some((f) => f.input.value !== f.first));
  function mark() {
    for (const row of rows) for (const f of row.inputs) f.input.parentNode.classList.toggle('dirty', f.input.value !== f.first);
    const n = changed().length;
    bar.hidden = !n;
    bar.querySelector('span').textContent = n === 1 ? 'שינוי בשורה אחת עוד לא נשמר' : `שינויים ב-${n} שורות עוד לא נשמרו`;
  }
  function line(item) {
    const { own, model } = item, label = name(item);
    const inputs = fields.map(([key, , title, limits]) => {
      let input;
      if (key === 'icon') {
        input = el('select', null, {}, el('option', model ? `${SKIES[model.icon]} (מחשב)` : 'לפי המחשב', { value: '' }), ...skies.map((k) => el('option', SKIES[k], { value: k })));
        input.value = written(own, key) ? own[key] : '';
      } else if (limits) {
        input = el('input', null, { type: 'number', inputmode: 'decimal', min: limits.min, max: limits.max, step: limits.step ?? 1, placeholder: rounded(model?.[key], limits) });
        input.value = rounded(written(own, key) ? own[key] : model?.[key], limits);
      } else {
        input = el('input', null, { maxlength: 80, placeholder: 'למשל: גשם עד הצהריים' });
        input.value = own?.text ?? '';
      }
      input.setAttribute('aria-label', `${title}, ${label}`);
      input.addEventListener('input', mark);
      return { key, input, first: input.value, limits, mine: written(own, key) };
    });
    const mine = inputs.some((f) => f.mine), row = { item, inputs };
    const buttons = [];
    if (down) buttons.push(small('prev', 'העתקת השורה לשעות שאחריה באותו יום', () => {
      for (const next of rows) if (next.item.day === item.day && next.item.t > item.t) next.inputs.forEach((f, i) => { if (inputs[i].mine || inputs[i].input.value !== inputs[i].first) f.input.value = inputs[i].input.value; });
      mark();
    }));
    if (mine) buttons.push(small('undo', 'חזרה לתחזית הממוחשבת', () => { for (const f of inputs) f.input.value = f.mine ? '' : f.first; mark(); }));
    row.node = el('tr', null, {}, withIcon('th', written(own, 'icon') ? own.icon : model?.icon ?? 'part', label, { scope: 'row' }),
      ...inputs.map((f) => el('td', null, { class: `${f.mine ? 'mine ' : ''}${f.limits ? 'number' : f.key}` }, f.input)),
      el('td', null, {}, withIcon('small', mine ? 'user' : 'computer', mine ? 'החזאי' : 'מחשב')), el('td', null, {}, actions(...buttons)));
    return row;
  }
  function show() { for (const row of rows) row.node.hidden = Boolean(hidden?.(row.item)); }
  function render() {
    rows = items().map(line);
    fill(table.id, [['calendar', down ? 'שעה' : 'יום'], ...fields.map(([, ic, title, limits]) => [ic, limits ? `${title} (${limits.unit.trim()})` : title]), ['computer', 'מקור'], ['undo', 'פעולות']], rows.map((row) => row.node), 'עוד אין תחזית.');
    show();
    mark();
  }
  bar.querySelector('button[type=button]').addEventListener('click', render);
  $(form).addEventListener('submit', async (e) => {
    e.preventDefault();
    const wrong = rows.find((row) => row.inputs.some((f) => !f.input.checkValidity()));
    if (wrong) {
      if (wrong.node.hidden) { hourDay = wrong.item.day; renderHours(); }
      return wrong.inputs.find((f) => !f.input.checkValidity()).input.reportValidity();
    }
    // Only what was really changed becomes the forecaster's. An empty field goes back to the computer.
    const list = changed().map(({ item, inputs }) => {
      const values = { ...item.own };
      for (const { key, input, first, limits } of inputs) if (input.value !== first) values[key] = input.value.trim() === '' ? null : limits ? Number(input.value) : input.value.trim();
      return [item, values];
    });
    if (list.length && await save(list)) render();
  });
  return { render, show, dirty: () => changed().length > 0 };
}
const small = (ic, label, run) => { const b = el('button', null, { type: 'button', class: `small ${ic}`, title: label, 'aria-label': label }, icon(ic)); b.addEventListener('click', run); return b; };
const dayTable = valueTable({ form: 'dayForm', fields: DAY_FIELDS, skies: Object.keys(SKIES), items: () => state.days, name: (d) => `${dayName(d.day)} ${shortDate(noon(d.day))}`,
  save: (list) => act('forecast', { days: list.map(([{ day }, values]) => ({ day, ...values })) }, 'התחזית נשמרה ומופיעה באתר.') });
let hourDay = null;
const hourTable = valueTable({ form: 'hourForm', fields: HOUR_FIELDS, skies: HOUR_SKIES, items: () => state.hours, name: (h) => time(h.t), hidden: (h) => h.day !== hourDay, down: true,
  save: (list) => act('hours', { hours: list.map(([{ t }, values]) => ({ t, ...values })) }, 'השעות נשמרו ומופיעות באתר.') });
// Changing the day only hides rows, so values that were typed for another day stay.
function renderHours() {
  const names = [...new Set(state.hours.map((h) => h.day))];
  if (!names.includes(hourDay)) hourDay = names[0];
  $('hourDays').replaceChildren(...names.map((d) => {
    const b = withIcon('button', 'calendar', `${dayName(d)} ${shortDate(noon(d))}`, { type: 'button', 'aria-pressed': d === hourDay });
    b.addEventListener('click', () => { hourDay = d; renderHours(); });
    return b;
  }));
  hourTable.show();
}

// ---------- Lists ----------

const POSTS = [['chat', 'הודעה'], ['user', 'מי כתב'], ['clock', 'מתי'], ['pencil', 'פעולות']];
const postRow = (p, pending) => cells(words(p.parent ? `תגובה ל: ${p.thread ?? 'דיון שנמחק'}` : p.title, p.body), p.name, ago(p.t),
  actions(...(pending ? [button('ok', 'אישור', () => act('post-approve', { id: p.id }, 'ההודעה פורסמה.'))] : []), deleteButton(() => act('post-delete', { id: p.id }, 'ההודעה נמחקה.'))));
// Only here does the site tell the written forecast from the computed one.
function renderCompare(rows) {
  const said = rows.filter((d) => d.saidIcon !== null);
  // Only full days are fair to compare.
  const judged = said.filter((d) => d.saidMax !== null && d.maxC !== null && d.n >= 48);
  const miss = judged.reduce((sum, d) => sum + Math.abs(d.saidMax - d.maxC), 0) / judged.length;
  $('miss').textContent = `30 הימים האחרונים. ${judged.length ? `סטייה ממוצעת של ${num(miss)} מעלות בחום היום.` : 'עוד אין ימים להשוואה.'}`;
  const head = el('tr', null, {}, ...[['calendar', 'יום'], ['user', 'החזאי אמר'], ['temp', 'נמדד'], ['now', 'תיאור']].map(([ic, h]) => withIcon('th', ic, h, { scope: 'col' })));
  $('compare').replaceChildren(...(said.length ? [head] : []), ...said.map((d) => el('tr', null, {}, el('th', `${weekday(d.day)} ${shortDate(noon(d.day))}`, { scope: 'row' }),
    withIcon('td', 'user', range(d.saidMax, d.saidMin)), withIcon('td', 'temp', range(d.maxC, d.minC)), withIcon('td', d.saidIcon || 'computer', d.saidText || SKIES[d.saidIcon] || 'לפי המחשב'))));
}

let postPage = 0;
async function loadPosts() {
  const q = encodeURIComponent($('postSearch').value.trim()), rows = [];
  let more = false;
  // Reloads every page that is open, so a deletion does not fold the list back.
  for (let p = 0; p <= postPage; p++) {
    const part = await api(`/api/admin/posts?page=${p}&q=${q}`);
    rows.push(...part.posts);
    more = part.more;
    if (!more) break;
  }
  fill('approved', POSTS, rows.map((p) => postRow(p, false)), q ? 'לא נמצאו הודעות.' : 'עוד לא פורסמו הודעות.');
  $('postMore').hidden = !more;
}
$('postFind').addEventListener('submit', (e) => { e.preventDefault(); postPage = 0; loadPosts().catch((err) => say(err.message)); });
$('postMore').addEventListener('click', () => { postPage++; loadPosts().catch((err) => { postPage--; say(err.message); }); });

let state = null;
async function load() {
  const s = state = await api('/api/admin/state');
  $('login').hidden = true;
  $('panel').hidden = false;
  try { localStorage.setItem('manager', '1'); } catch { /* storage is off */ }
  renderCompare(s.compare);
  // Keep a value that is being typed.
  if (!dayTable.dirty()) dayTable.render();
  if (!hourTable.dirty()) hourTable.render();
  renderHours();
  if (!$('reminders').contains(document.activeElement) && !$('reminders').dataset.dirty) {
    $('rOn').checked = s.reminders.on;
    $('rTime').value = s.reminders.deadline;
    $('rHours').value = s.reminders.hoursBefore;
  }
  const { whatsapp, mail } = s.reminders.channels;
  $('rChannels').replaceChildren(...[['chat', 'וואטסאפ', whatsapp], ['mail', 'מייל', mail]].map(([ic, name, on]) => withIcon('span', ic, `${name}: ${on ? 'מחובר' : 'עוד לא מחובר'}`, { class: 'empty' })));
  $('count').textContent = s.pending.length ? `(${s.pending.length})` : '';
  fill('pending', POSTS, s.pending.map((p) => postRow(p, true)), 'אין הודעות שמחכות.');
  fill('guestPhotos', [['camera', 'תמונה'], ['pencil', 'כיתוב'], ['user', 'מי שלח'], ['clock', 'מתי'], ['pencil', 'פעולות']], s.guestPhotos.map((p) => cells(thumb(`/api/admin/guest-photo?id=${p.id}`, p.caption), words(p.caption), p.name, ago(p.t),
    actions(button('ok', 'אישור', () => act('guest-photo-approve', { id: p.id }, 'התמונה עלתה לאתר.')), deleteButton(() => act('guest-photo-delete', { id: p.id }, 'התמונה נמחקה.'))))), 'אין תמונות שמחכות.');
  fill('contacts', [['mail', 'פנייה'], ['send', 'איך לחזור'], ['clock', 'מתי'], ['pencil', 'פעולות']], s.contacts.map((c) => cells(words(c.name, c.body), c.reply, ago(c.t), actions(deleteButton(() => act('contact-delete', { id: c.id }, 'הפנייה נמחקה.'))))), 'אין פניות.');
  fill('newsList', [['news', 'חדשה'], ['clock', 'מתי'], ['bell', 'קופצת'], ['camera', 'תמונה'], ['pencil', 'פעולות']], s.news.map((n) => cells(words(n.title, n.body), ago(n.t), popping(n) ? withIcon('span', 'bell', 'קופצת עכשיו') : 'לא', newsPhoto(n, s.photos),
    actions(popping(n) ? button('close', 'להפסיק להקפיץ', () => act('news-pop', { id: n.id, on: false }, 'החדשה כבר לא קופצת.')) : button('bell', 'להקפיץ עכשיו', () => act('news-pop', { id: n.id, on: true }, 'החדשה קופצת באתר במשך שלושה ימים.')), againButton('send', 'לשלוח לטלפונים', 'לשלוח עכשיו?', () => act('news-push', { id: n.id }, 'ההתראה תישלח בדקות הקרובות. בשבת ובחג היא מחכה.')), button('pencil', 'עריכה', () => editNews(n)), deleteButton(() => act('news-delete', { id: n.id }, 'החדשה נמחקה.'))))), 'עוד אין חדשות.');
  if (!$('photoList').contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') fill('photoList', [['camera', 'תמונה'], ['pencil', 'כיתוב'], ['sun', 'תמונת היום'], ['pencil', 'פעולות']], s.photos.map(photoRow), 'עוד אין תמונות.');
  fill('pageList', [['page', 'דף'], ['clock', 'עודכן'], ['pencil', 'פעולות']], s.pages.map((p) => cells(el('a', p.title, { href: `/page?id=${p.id}` }), ago(p.t),
    actions(button('pencil', 'עריכה', () => editPage(p)), deleteButton(() => act('page-delete', { id: p.id }, 'הדף נמחק.'))))), 'עוד אין דפים.');
  fill('itemList', [['tag', 'סוג'], ['pencil', 'מה כתוב'], ['globe', 'קישור'], ['pencil', 'פעולות']], s.items.map((i) => cells(withIcon('span', ITEM_KINDS[i.kind][1], ITEM_KINDS[i.kind][0]), words(i.title, i.body), i.url ? el('a', new URL(i.url).hostname, { href: i.url, target: '_blank', rel: 'noopener', dir: 'ltr' }) : '',
    actions(button('pencil', 'עריכה', () => editItem(i)), deleteButton(() => act('item-delete', { id: i.id }, 'הפריט נמחק.'))))), 'עוד לא הוספת כלום.');
  $('phones').textContent = s.phones.n ? `מכשירים שביקשו התראות על חדשות: ${s.phones.news}, מתוך ${s.phones.n} שביקשו התראות.` : 'עוד אף מכשיר לא ביקש התראות. מפעילים אותן בדף "התראות לטלפון" שבתפריט.';
  fill('memberList', [['user', 'שם'], ['clock', 'נרשם'], ['chat', 'הודעות'], ['pencil', 'פעולות']], s.members.map((m) => cells(m.name, ago(m.t), String(m.posts),
    actions(againButton('lock', 'קוד חדש', 'להחליף את הקוד?', () => memberCode(m)), deleteButton(() => act('member-delete', { id: m.id }, 'ההרשמה נמחקה.'))))), 'עוד אף אחד לא נרשם.');
  if (s.message && !$('mTitle').value && !$('mText').value) { $('mTitle').value = s.message.title; $('mText').value = s.message.text; }
  renderHome(s);
  route();
  await loadPosts();
}
// The new code is shown once, for the manager to pass on.
async function memberCode(m) {
  try { const { code } = await api('/api/admin/member-code', { id: m.id }); $('memberCode').hidden = false; $('memberCode').textContent = code; say(`קוד חדש עבור ${m.name}. כדאי להעתיק אותו עכשיו, כי הוא לא יופיע שוב.`); } catch (err) { say(err.message); }
}
// A news item pops up for three days from when it was written, or from when the manager asked again.
const popping = (n) => Boolean(n.pop) && Date.now() - Math.max(n.t, n.pop) < 72 * HOUR;
// Any picture already on the site can go with a news item.
function newsPhoto(n, photos) {
  const pick = el('select', null, {}, el('option', 'בלי תמונה', { value: '' }), ...photos.map((p) => el('option', p.caption, { value: p.id })));
  // An older picture is not in the list of the latest ones, but stays chosen.
  if (n.photo && !photos.some((p) => p.id === n.photo)) pick.append(el('option', 'תמונה ישנה יותר', { value: n.photo }));
  pick.value = n.photo ?? '';
  pick.addEventListener('change', () => act('news-photo', { id: n.id, photo: Number(pick.value) || null }, pick.value ? 'התמונה צורפה לחדשה.' : 'התמונה הוסרה מהחדשה.'));
  pick.setAttribute('aria-label', `תמונה לחדשה: ${n.title}`);
  return pick;
}
const thumb = (src, alt) => el('img', null, { src, alt, loading: 'lazy', class: 'thumb' });
// A caption is changed in its place and saved when leaving the field.
function photoRow(p) {
  const today = state.photoOfDay === p.id;
  const star = button('sun', today ? 'זו תמונת היום' : 'לבחור', () => act('photo-of-day', { id: today ? null : p.id }, today ? 'אין עכשיו תמונת יום.' : 'התמונה מופיעה באתר כתמונת היום.'));
  star.setAttribute('aria-pressed', today);
  const input = el('input', null, { maxlength: 120, 'aria-label': 'כיתוב' });
  input.value = p.caption;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  input.addEventListener('change', () => { if (input.value.trim()) act('photo-caption', { id: p.id, caption: input.value.trim() }, 'הכיתוב נשמר.'); else input.value = p.caption; });
  return cells(thumb(`/photo/${p.id}`, p.caption), el('td', null, { class: 'text' }, input), star, actions(deleteButton(() => act('photo-delete', { id: p.id }, 'התמונה נמחקה.'))));
}

// ---------- Opening screen ----------

const GROUPS = [['write', 'לכתוב ולהוסיף', 'pencil'], ['', 'לאשר ולנהל', 'bell'], ['follow', 'מעקב והגדרות', 'trend']];
const screens = [...$('panel').querySelectorAll(':scope > section')];
screens.forEach((node, i) => {
  node.dataset.screen ??= `more${i}`;
});
// Where each thing written here shows on the site.
const PLACES = { forecast: ['/#daysSection', 'דף הבית, "הימים הקרובים"'], hours: ['/#hourlySection', 'דף הבית, "השעות הקרובות"'], message: ['/', 'ראש דף הבית'], news: ['/news', 'דף החדשות ודף הבית'], photos: ['/photos', 'דף התמונות'], pages: ['/tips', 'התפריט, "מידע ועזרה"'], items: ['/more', 'דף "לראות ולקרוא", ובתפריט'],
  pending: ['/forum', 'הפורום, אחרי אישור'], guests: ['/photos', 'דף התמונות, אחרי אישור'], contacts: [null, 'רק כאן'], forum: ['/forum', 'הפורום'], members: ['/join', 'דף ההרשמה'], compare: [null, 'רק כאן'], reminders: [null, 'רק כאן'] };
const place = (key, before = '') => { const [href, name] = PLACES[key] ?? []; return !name ? null : href ? withIcon('a', 'eye', before + name, { href, class: 'see' }) : withIcon('span', 'lock', name, { class: 'see' }); };
for (const n of screens) if (PLACES[n.dataset.screen]?.[0]) n.querySelector('h2').after(place(n.dataset.screen, 'מופיע באתר: '));
const labelOf = (node) => [...node.querySelector('h2').childNodes].find((n) => n.nodeType === 3 && n.data.trim()).data.trim();
function renderHome(s) {
  const waiting = { pending: s.pending.length, guests: s.guestPhotos.length, contacts: s.contacts.length };
  const state = {
    forecast: s.days[1].own ? 'למחר יש תחזית שלך' : 'למחר עוד אין תחזית שלך, ומוצגת הממוחשבת',
    hours: s.hours.some((h) => h.own) ? `שעות עם ערכים שלך: ${s.hours.filter((h) => h.own).length}` : 'הכול לפי המחשב', photos: s.photoOfDay ? 'נבחרה תמונת יום' : 'לא נבחרה תמונת יום',
    forum: 'חיפוש ומחיקה של הודעות', members: s.members.length ? `רשומים: ${s.members.length}` : 'עוד אף אחד לא נרשם', compare: 'מה נחזה ומה נמדד ב-30 הימים האחרונים',
    message: s.message ? `מוצגת: ${s.message.title}` : 'אין הודעה באתר', news: s.news[0] ? `האחרונה: ${s.news[0].title}` : 'עוד אין חדשות',
    pages: s.pages.length ? `דפים באתר: ${s.pages.length}` : 'עוד אין דפים', reminders: s.reminders.on ? 'פועלות' : 'כבויות', items: s.items.length ? `פריטים באתר: ${s.items.length}` : 'עוד לא הוספת כלום',
  };
  for (const [key, n] of Object.entries(waiting)) state[key] = n ? `מחכות: ${n}` : 'אין מה לאשר';
  if (!waiting.contacts) state.contacts = 'אין פניות';
  const groups = GROUPS.map(([group, title, ic]) => [title, ic, screens.filter((n) => (n.dataset.group ?? '') === group && (n.dataset.screen !== 'guests' || waiting.guests))]);
  const to = (n, name = labelOf(n)) => withIcon('a', n.querySelector('h2').dataset.ic, name, { href: `#${n.dataset.screen}` });
  $('tabs').replaceChildren(withIcon('a', 'lock', 'סיכום', { href: '#' }), ...groups.flatMap(([, , list]) => list).map((n) => {
    const a = to(n, n.dataset.short ?? labelOf(n)), count = waiting[n.dataset.screen];
    if (count) a.append(el('em', count, { class: 'badge', 'aria-label': `${count} מחכים` }));
    return a;
  }));
  $('today').hidden = s.connected;
  $('today').replaceChildren(withIcon('span', 'station', 'אין כרגע קשר עם התחנה. האתר מנסה שוב לבד כל כמה דקות.'));
  fill('tiles', [['menu', 'אזור'], ['info', 'מה המצב'], ['eye', 'איפה זה באתר']], groups.flatMap(([title, ic, list]) => [
    el('tr', null, { class: 'group' }, withIcon('th', ic, title, { colspan: 3, scope: 'colgroup' })),
    ...list.map((n) => { const row = cells(to(n), state[n.dataset.screen] ?? '', place(n.dataset.screen)); if (waiting[n.dataset.screen]) row.className = 'waiting'; return row; })]), '');
}
// The address after # says which screen is open, so the phone's back button works.
function route() {
  const open = screens.find((n) => n.dataset.screen === location.hash.slice(1));
  screens.forEach((n) => { n.hidden = n !== open; });
  $('home').hidden = Boolean(open);
  $('adminTitle').hidden = false;
  for (const a of $('tabs').children) {
    const here = a.hash.slice(1) === (open?.dataset.screen ?? '');
    if (here) { a.setAttribute('aria-current', 'page'); $('tabs').scrollLeft += a.getBoundingClientRect().left - $('tabs').getBoundingClientRect().left - ($('tabs').clientWidth - a.offsetWidth) / 2; } else a.removeAttribute('aria-current');
  }
}
addEventListener('hashchange', () => { if (!$('panel').hidden) { route(); scrollTo({ top: 0, behavior: 'instant' }); } });

function showLogin() { $('panel').hidden = true; $('login').hidden = $('adminTitle').hidden = false; }

$('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/login', { password: $('password').value });
    $('password').value = '';
    say('');
    await load();
  } catch (err) { say(err.message); }
});
$('logout').addEventListener('click', async () => {
  try { localStorage.removeItem('manager'); } catch { /* storage is off */ }
  await api('/api/logout', {}).catch(() => {}); location.reload(); });

$('reminders').addEventListener('input', () => { $('reminders').dataset.dirty = '1'; });
$('reminders').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await act('reminders', { on: $('rOn').checked, deadline: $('rTime').value, hoursBefore: Number($('rHours').value) }, 'התזכורות נשמרו.')) delete $('reminders').dataset.dirty;
});
$('rTest').addEventListener('click', async () => {
  say('שולח…');
  try {
    const { sent } = await api('/api/admin/reminders-test', {});
    say(Object.entries(sent).map(([k, ok]) => `${k === 'mail' ? 'מייל' : 'וואטסאפ'}: ${ok ? 'נשלח' : 'נכשל'}`).join('. '));
  } catch (err) { say(err.message); }
});
$('message').addEventListener('submit', (e) => {
  e.preventDefault();
  act('message', { title: $('mTitle').value, text: $('mText').value, hours: Number($('mHours').value) }, 'ההודעה פורסמה.');
});
$('mClear').addEventListener('click', () => { $('mTitle').value = ''; $('mText').value = ''; act('message', { clear: true }, 'ההודעה הוסרה.'); });
// One form both adds and edits; `id` is empty when adding. It stays closed until it is needed.
function formFor(form, title, cancel, addTitle, editTitle) {
  let id = null;
  const add = $(form).previousElementSibling;
  const show = (on) => { $(form).hidden = !on; add.hidden = on; };
  const set = (value) => { id = value; $(title).textContent = id ? editTitle : addTitle; };
  const reset = () => { $(form).reset(); set(null); show(false); };
  const open = (value) => { set(value); show(true); $(form).scrollIntoView({ block: 'center' }); $(form).querySelector('input').focus({ preventScroll: true }); };
  $(cancel).addEventListener('click', reset);
  add.addEventListener('click', () => open(null));
  return { reset, id: () => id, edit: open };
}
const newsForm = formFor('newsForm', 'newsFormTitle', 'nCancel', 'הוספת חדשה', 'עריכת חדשה');
function editNews(n) { $('nTitle').value = n.title; $('nBody').value = n.body; $('nPop').checked = Boolean(n.pop); $('nPush').checked = false; newsForm.edit(n.id); }
$('newsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await act('news', { id: newsForm.id(), title: $('nTitle').value, body: $('nBody').value, pop: $('nPop').checked, push: $('nPush').checked }, newsForm.id() ? 'החדשה עודכנה.' : 'החדשה פורסמה.')) newsForm.reset();
});
const pageForm = formFor('pageForm', 'pageFormTitle', 'gCancel', 'הוספת דף', 'עריכת דף');
$('gCancel').addEventListener('click', () => { $('gRemoveRow').hidden = true; });
function editPage(p) { $('pageForm').reset(); $('gTitle').value = p.title; $('gBody').value = p.body; $('gRemoveRow').hidden = !p.picture; pageForm.edit(p.id); }
const itemForm = formFor('itemForm', 'itemFormTitle', 'iCancel', 'הוספה', 'עריכה');
// The form asks only for what the chosen kind needs.
function itemFields() {
  const kind = $('iKind').value, name = (id, words) => { $(id).lastChild.data = words; };
  name('iTitleName', { faq: 'השאלה', social: 'שם הרשת' }[kind] ?? 'כותרת');
  name('iBodyName', kind === 'faq' ? 'התשובה' : 'תיאור, לא חובה');
  name('iUrlName', kind === 'route' ? 'קישור למפה, לא חובה' : 'קישור');
  $('iBodyRow').hidden = kind === 'social';
  $('iUrlRow').hidden = kind === 'faq';
  $('iBody').required = kind === 'faq';
  $('iUrl').required = !['faq', 'route'].includes(kind);
}
$('iKind').append(...Object.entries(ITEM_KINDS).map(([kind, [name]]) => el('option', name, { value: kind })));
$('iKind').addEventListener('change', itemFields);
// The names of the fields get their icons only when the page is ready.
addEventListener('DOMContentLoaded', itemFields);
$('itemForm').addEventListener('reset', () => setTimeout(itemFields));
function editItem(i) { $('iKind').value = i.kind; $('iTitle').value = i.title; $('iBody').value = i.body; $('iUrl').value = i.url; itemFields(); itemForm.edit(i.id); }
$('itemForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const kind = $('iKind').value;
  if (await act('item', { id: itemForm.id(), kind, title: $('iTitle').value, body: kind === 'social' ? '' : $('iBody').value, url: kind === 'faq' ? '' : $('iUrl').value }, 'נשמר ומופיע באתר.')) itemForm.reset();
});
const photoForm = formFor('photoForm', 'photoFormTitle', 'pCancel', 'הוספת תמונה', '');
const opened = async (file) => { try { return await shrink(file); } catch { say('לא הצלחתי לפתוח את התמונה. כדאי לנסות קובץ JPG או PNG.'); return null; } };
$('pageForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = $('gFile').files[0], data = file ? await opened(file) : null;
  if (file && !data) return;
  if (await act('page', { id: pageForm.id(), title: $('gTitle').value, body: $('gBody').value, data, removePicture: $('gRemove').checked }, 'הדף נשמר ומופיע בתפריט.')) { pageForm.reset(); $('gRemoveRow').hidden = true; }
});
$('photoForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  say('מעלה תמונה…');
  const data = await opened($('pFile').files[0]);
  if (data && await act('photo', { caption: $('pCaption').value, data }, 'התמונה עלתה לאתר.')) photoForm.reset();
});

api('/api/me').then(({ admin, configured }) => {
  if (admin) return load();
  showLogin();
  if (!configured) say('הסיסמה עוד לא הוגדרה בשרת.');
}).catch((err) => say(err.message));
