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
const button = (ic, label, run) => { const b = withIcon('button', ic, label, { type: 'button' }); b.addEventListener('click', run); return b; };
// Deleting takes a second click, because it cannot be undone.
function deleteButton(run) {
  const b = button('trash', 'מחיקה', () => {
    if (b.dataset.sure) return run();
    b.dataset.sure = '1';
    b.lastChild.data = 'למחוק לתמיד?';
    setTimeout(() => { delete b.dataset.sure; b.lastChild.data = 'מחיקה'; }, 4_000);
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

// A line with the values as the site shows them. "עריכה" opens all of them, ready to change.
function valueRow(item, { name, fields, skies, until, save }) {
  const { own, model } = item;
  const value = (key) => (written(own, key) ? own[key] : model?.[key]);
  const mine = fields.some(([key]) => written(own, key));
  const sky = value('icon') ?? 'part';
  const chips = fields.filter(([key]) => key !== 'icon' && (key !== 'text' || written(own, 'text'))).map(([key, ic, label, limits]) =>
    el('span', null, { class: written(own, key) ? 'mine' : '', title: `${label}: ${written(own, key) ? 'החזאי' : 'ממוחשב'}` }, icon(ic, label), limits ? `\u2066${rounded(value(key), limits) || '–'}\u2069${rounded(value(key), limits) ? limits.unit : ''}` : value(key)));
  const row = el('li', null, mine ? { class: 'changed' } : {}, icon(sky, SKIES[sky]), el('b', name, {}, withIcon('small', mine ? 'user' : 'computer', mine ? 'שינוי של החזאי' : model ? 'ממוחשב' : 'אין תחזית')), el('div', null, { class: 'chips' }, ...chips));
  const buttons = el('div', null, { class: 'row' }, button('pencil', 'עריכה', open));
  if (mine) buttons.append(button('undo', 'חזרה לתחזית הממוחשבת', () => save(item, {}, null, 'חזר לתחזית הממוחשבת.')));
  row.append(buttons);

  function open() {
    row.parentNode.querySelector('form')?.closest('li').querySelector('[data-close]').click();
    const inputs = fields.map(([key, ic, label, limits]) => {
      let input;
      if (key === 'icon') {
        input = el('select', null, {}, el('option', `לפי המחשב${model ? ` (${SKIES[model.icon]})` : ''}`, { value: '' }), ...skies.map((k) => el('option', SKIES[k], { value: k })));
        input.value = written(own, key) ? own[key] : '';
      } else if (limits) {
        input = el('input', null, { type: 'number', inputmode: 'decimal', min: limits.min, max: limits.max, step: limits.step ?? 1, placeholder: `לפי המחשב: ${rounded(model?.[key], limits) || 'אין'}` });
        input.value = rounded(value(key), limits);
      } else {
        input = el('input', null, { maxlength: 80, placeholder: 'למשל: גשם עד הצהריים' });
        input.value = own?.text ?? '';
      }
      return { key, input, first: input.value, limits, node: el('label', null, {}, withIcon('span', ic, `${label}${limits ? ` (${limits.unit.trim()})` : ''}`), input) };
    });
    const last = until && el('select', null, {}, ...until(item).map(([t, words]) => el('option', words, { value: t })));
    const form = el('form', null, {}, el('div', null, { class: 'fields' }, ...inputs.map((f) => f.node), ...(last ? [el('label', null, {}, withIcon('span', 'clock', 'להחיל על'), last)] : [])),
      el('p', 'שדה שמוחקים ממנו את הערך חוזר לתחזית הממוחשבת.', { class: 'lead' }),
      el('div', null, { class: 'row' }, withIcon('button', 'save', 'שמירה', { class: 'btn', type: 'submit' }), button('close', 'ביטול', close)));
    form.querySelector('.row button:last-child').dataset.close = '1';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      // Only what was really changed becomes the forecaster's.
      const changes = {};
      for (const { key, input, first, limits } of inputs) if (input.value !== first) changes[key] = input.value.trim() === '' ? null : limits ? Number(input.value) : input.value.trim();
      if (!Object.keys(changes).length && (!last || last.value === String(item.t))) return close();
      save(item, changes, last && Number(last.value), 'נשמר ומופיע באתר.');
    });
    buttons.hidden = true;
    row.append(form);
    inputs[0].input.focus();
    function close() { form.remove(); buttons.hidden = false; buttons.querySelector('button').focus(); }
  }
  return row;
}
const dayName = (day) => (day === state.days[0].day ? 'היום' : weekday(day));
async function saveDay({ day, own }, changes, until, done) {
  const values = done.startsWith('חזר') ? {} : { ...own, ...changes };
  if (await act('forecast', { days: [{ day, ...values }] }, `${dayName(day)}: ${done}`)) renderDays();
}
function renderDays() {
  $('editDays').replaceChildren(...state.days.map((d) => valueRow(d, { name: `${dayName(d.day)} ${shortDate(noon(d.day))}`, fields: DAY_FIELDS, skies: Object.keys(SKIES), save: saveDay })));
}
let hourDay = null;
async function saveHour(item, changes, until, done) {
  const back = done.startsWith('חזר');
  const hours = state.hours.filter((h) => h.t >= item.t && h.t <= (until ?? item.t)).map((h) => {
    // The other hours in the range get the same changed values, and keep the rest of their own.
    return { t: h.t, ...(back ? {} : { ...h.own, ...(h.t === item.t ? {} : item.own), ...changes }) };
  });
  if (await act('hours', { hours }, `${time(item.t)}: ${done}`)) renderHours();
}
function renderHours() {
  const names = [...new Set(state.hours.map((h) => h.day))];
  if (!names.includes(hourDay)) hourDay = names[0];
  $('hourDays').replaceChildren(...names.map((d) => {
    const b = withIcon('button', 'calendar', `${dayName(d)} ${shortDate(noon(d))}`, { type: 'button', 'aria-pressed': d === hourDay });
    b.addEventListener('click', () => { hourDay = d; renderHours(); });
    return b;
  }));
  const list = state.hours.filter((h) => h.day === hourDay);
  const until = ({ t }) => list.filter((h) => h.t >= t).map((h, i) => [h.t, i ? `עד ${time(h.t + HOUR)} (${i + 1} שעות)` : 'רק השעה הזאת']);
  $('editHours').replaceChildren(...(list.length ? list.map((h) => valueRow(h, { name: time(h.t), fields: HOUR_FIELDS, skies: HOUR_SKIES, until, save: saveHour })) : [none('עוד אין תחזית שעתית.')]));
}

// ---------- Lists ----------

function postRow(p, pending) {
  const actions = el('div', null, { class: 'row' });
  if (pending) actions.append(button('ok', 'אישור', () => act('post-approve', { id: p.id }, 'ההודעה פורסמה.')));
  actions.append(deleteButton(() => act('post-delete', { id: p.id }, 'ההודעה נמחקה.')));
  return el('li', null, {}, icon('chat'), el('b', p.parent ? `תגובה ל: ${p.thread ?? 'דיון שנמחק'}` : p.title), withIcon('small', 'user', `${p.name}, ${ago(p.t)}`), el('p', p.body), actions);
}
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
const none = (text) => withIcon('li', 'ok', text, { class: 'empty' });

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
  $('approved').replaceChildren(...(rows.length ? rows.map((p) => postRow(p, false)) : [none(q ? 'לא נמצאו הודעות.' : 'עוד לא פורסמו הודעות.')]));
  $('postMore').hidden = !more;
}
$('postFind').addEventListener('submit', (e) => { e.preventDefault(); postPage = 0; loadPosts().catch((err) => say(err.message)); });
$('postMore').addEventListener('click', () => { postPage++; loadPosts().catch((err) => { postPage--; say(err.message); }); });

let state = null;
async function load() {
  const s = state = await api('/api/admin/state');
  $('login').hidden = true;
  $('panel').hidden = false;
  renderCompare(s.compare);
  // Keep a value that is being typed.
  if (!$('editDays').querySelector('form')) renderDays();
  if (!$('editHours').querySelector('form')) renderHours();
  if (!$('reminders').contains(document.activeElement) && !$('reminders').dataset.dirty) {
    $('rOn').checked = s.reminders.on;
    $('rTime').value = s.reminders.deadline;
    $('rHours').value = s.reminders.hoursBefore;
  }
  const { whatsapp, mail } = s.reminders.channels;
  $('rChannels').replaceChildren(...[['chat', 'וואטסאפ', whatsapp], ['mail', 'מייל', mail]].map(([ic, name, on]) => withIcon('span', ic, `${name}: ${on ? 'מחובר' : 'עוד לא מחובר'}`, { class: 'empty' })));
  $('count').textContent = s.pending.length ? `(${s.pending.length})` : '';
  $('pending').replaceChildren(...(s.pending.length ? s.pending.map((p) => postRow(p, true)) : [none('אין הודעות שמחכות.')]));
  $('guestPhotos').replaceChildren(...(s.guestPhotos.length ? s.guestPhotos.map((p) => el('figure', null, {}, el('img', null, { src: `/api/admin/guest-photo?id=${p.id}`, alt: p.caption, loading: 'lazy' }), withIcon('figcaption', 'user', `${p.caption}, ${p.name}, ${ago(p.t)}`),
    el('div', null, { class: 'row' }, button('ok', 'אישור', () => act('guest-photo-approve', { id: p.id }, 'התמונה עלתה לאתר.')), deleteButton(() => act('guest-photo-delete', { id: p.id }, 'התמונה נמחקה.'))))) : [withIcon('p', 'ok', 'אין תמונות שמחכות.', { class: 'empty' })]));
  $('contacts').replaceChildren(...(s.contacts.length ? s.contacts.map((c) => el('li', null, {}, icon('mail'), el('b', c.name), withIcon('small', 'clock', [c.reply, ago(c.t)].filter(Boolean).join(', ')), el('p', c.body), el('div', null, { class: 'row' }, deleteButton(() => act('contact-delete', { id: c.id }, 'הפנייה נמחקה.'))))) : [none('אין פניות.')]));
  $('newsList').replaceChildren(...(s.news.length ? s.news.map((n) => el('li', null, {}, icon('news'), el('b', n.title), withIcon('small', 'clock', `${ago(n.t)}${n.pop ? ', קופצת באתר' : ''}`), ...(n.body ? [el('p', n.body)] : []),
    el('div', null, { class: 'row' }, button('pencil', 'עריכה', () => editNews(n)), newsPhoto(n, s.photos), deleteButton(() => act('news-delete', { id: n.id }, 'החדשה נמחקה.'))))) : [none('עוד אין חדשות.')]));
  $('photoList').replaceChildren(...s.photos.map(photoCard));
  $('pageList').replaceChildren(...(s.pages.length ? s.pages.map((p) => el('li', null, {}, icon('page'), el('a', p.title, { href: `/page?id=${p.id}` }), withIcon('small', 'clock', `עודכן: ${ago(p.t)}`),
    el('div', null, { class: 'row' }, button('pencil', 'עריכה', () => editPage(p)), deleteButton(() => act('page-delete', { id: p.id }, 'הדף נמחק.'))))) : [none('עוד אין דפים.')]));
  if (s.message && !$('mTitle').value && !$('mText').value) { $('mTitle').value = s.message.title; $('mText').value = s.message.text; }
  renderHome(s);
  route();
  await loadPosts();
}
// Any picture already on the site can go with a news item.
function newsPhoto(n, photos) {
  const pick = el('select', null, {}, el('option', 'בלי תמונה', { value: '' }), ...photos.map((p) => el('option', p.caption, { value: p.id })));
  // An older picture is not in the list of the latest ones, but stays chosen.
  if (n.photo && !photos.some((p) => p.id === n.photo)) pick.append(el('option', 'תמונה ישנה יותר', { value: n.photo }));
  pick.value = n.photo ?? '';
  pick.addEventListener('change', () => act('news-photo', { id: n.id, photo: Number(pick.value) || null }, pick.value ? 'התמונה צורפה לחדשה.' : 'התמונה הוסרה מהחדשה.'));
  return el('label', null, { class: 'pick' }, withIcon('span', 'camera', 'תמונה'), pick);
}
function photoCard(p) {
  const today = state.photoOfDay === p.id;
  const star = button('sun', 'תמונת היום', () => act('photo-of-day', { id: today ? null : p.id }, today ? 'אין עכשיו תמונת יום.' : 'התמונה מופיעה באתר כתמונת היום.'));
  star.setAttribute('aria-pressed', today);
  const card = el('figure', null, {}, el('img', null, { src: `/photo/${p.id}`, alt: p.caption, loading: 'lazy' }), withIcon('figcaption', 'camera', p.caption));
  const buttons = el('div', null, { class: 'row' }, button('pencil', 'עריכת הכיתוב', () => {
    const input = el('input', null, { maxlength: 120, required: '', 'aria-label': 'כיתוב' });
    input.value = p.caption;
    const form = el('form', null, {}, input, el('div', null, { class: 'row' }, withIcon('button', 'save', 'שמירה', { class: 'btn', type: 'submit' }), button('close', 'ביטול', () => { form.remove(); buttons.hidden = false; })));
    form.addEventListener('submit', (e) => { e.preventDefault(); act('photo-caption', { id: p.id, caption: input.value }, 'הכיתוב נשמר.'); });
    buttons.hidden = true;
    card.append(form);
    input.focus();
  }), star, deleteButton(() => act('photo-delete', { id: p.id }, 'התמונה נמחקה.')));
  card.append(buttons);
  return card;
}

// ---------- Opening screen ----------

const GROUPS = [['write', 'לכתוב ולהוסיף', 'pencil'], ['', 'לאשר ולנהל', 'bell'], ['follow', 'מעקב והגדרות', 'trend']];
const screens = [...$('panel').querySelectorAll(':scope > section')];
screens.forEach((node, i) => {
  node.dataset.screen ??= `more${i}`;
  node.prepend(withIcon('a', 'prev', 'לכל האפשרויות', { class: 'back', href: '#' }));
});
const labelOf = (node) => [...node.querySelector('h2').childNodes].find((n) => n.nodeType === 3 && n.data.trim()).data.trim();
function renderHome(s) {
  const waiting = { pending: s.pending.length, guests: s.guestPhotos.length, contacts: s.contacts.length };
  $('tiles').replaceChildren(...GROUPS.map(([group, title, ic]) => el('section', null, {}, withIcon('h2', ic, title), el('div', null, { class: 'options' }, ...screens.filter((n) => (n.dataset.group ?? '') === group).map((n) => {
    const count = waiting[n.dataset.screen];
    return withIcon('a', n.querySelector('h2').dataset.ic, labelOf(n), { href: `#${n.dataset.screen}` }).appendChild(el('em', count || '', count ? { class: 'badge', 'aria-label': `${count} מחכים` } : { hidden: '' })).parentNode;
  })))));
  const some = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
  const todo = [
    s.days[1].own ? null : ['part', 'עוד אין תחזית משלך למחר. בינתיים מוצגת התחזית הממוחשבת.', 'forecast'],
    waiting.pending ? ['chat', some(waiting.pending, 'הודעה אחת בפורום מחכה לאישור.', 'הודעות בפורום מחכות לאישור.'), 'pending'] : null,
    waiting.guests ? ['camera', some(waiting.guests, 'תמונה אחת מגולש מחכה לאישור.', 'תמונות מגולשים מחכות לאישור.'), 'guests'] : null,
    waiting.contacts ? ['mail', some(waiting.contacts, 'פנייה אחת מ"צרו קשר".', 'פניות מ"צרו קשר".'), 'contacts'] : null,
    s.connected ? null : ['station', 'אין כרגע קשר עם התחנה. האתר מנסה שוב לבד כל כמה דקות.', null],
  ].filter(Boolean);
  $('today').replaceChildren(...(todo.length ? todo.map(([ic, words, to]) => el('li', null, {}, to ? withIcon('a', ic, words, { href: `#${to}` }) : withIcon('span', ic, words))) : [el('li', null, {}, withIcon('span', 'ok', 'הכול מעודכן. אין משהו שמחכה.'))]));
}
// The address after # says which screen is open, so the phone's back button works.
function route() {
  const open = screens.find((n) => n.dataset.screen === location.hash.slice(1));
  screens.forEach((n) => { n.hidden = n !== open; });
  $('home').hidden = $('adminTitle').hidden = $('logout').hidden = Boolean(open);
  if ($('login').hidden === false) $('adminTitle').hidden = false;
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
$('logout').addEventListener('click', async () => { await api('/api/logout', {}).catch(() => {}); location.reload(); });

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
// One form both adds and edits; `id` is empty when adding.
function formFor(form, title, cancel, addTitle, editTitle) {
  let id = null;
  const set = (value) => { id = value; $(title).textContent = id ? editTitle : addTitle; $(cancel).hidden = !id; };
  const reset = () => { $(form).reset(); set(null); };
  $(cancel).addEventListener('click', reset);
  return { reset, id: () => id, edit: (value) => { set(value); $(form).scrollIntoView({ block: 'center' }); $(form).querySelector('input').focus({ preventScroll: true }); } };
}
const newsForm = formFor('newsForm', 'newsFormTitle', 'nCancel', 'הוספת חדשה', 'עריכת חדשה');
function editNews(n) { $('nTitle').value = n.title; $('nBody').value = n.body; $('nPop').checked = Boolean(n.pop); newsForm.edit(n.id); }
$('newsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await act('news', { id: newsForm.id(), title: $('nTitle').value, body: $('nBody').value, pop: $('nPop').checked }, newsForm.id() ? 'החדשה עודכנה.' : 'החדשה פורסמה.')) newsForm.reset();
});
const pageForm = formFor('pageForm', 'pageFormTitle', 'gCancel', 'הוספת דף', 'עריכת דף');
$('gCancel').addEventListener('click', () => { $('gRemoveRow').hidden = true; });
function editPage(p) { $('pageForm').reset(); $('gTitle').value = p.title; $('gBody').value = p.body; $('gRemoveRow').hidden = !p.picture; pageForm.edit(p.id); }
const opened = async (file) => { try { return await shrink(file); } catch { say('לא הצלחתי לפתוח את התמונה. כדאי לנסות קובץ JPG או PNG.'); return null; } };
$('pageForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = $('gFile').files[0], data = file ? await opened(file) : null;
  if (file && !data) return;
  if (await act('page', { id: pageForm.id(), title: $('gTitle').value, body: $('gBody').value, data, removePicture: $('gRemove').checked }, 'הדף נשמר ומופיע בתפריט הצד.')) { pageForm.reset(); $('gRemoveRow').hidden = true; }
});
$('photoForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  say('מעלה תמונה…');
  const data = await opened($('pFile').files[0]);
  if (data && await act('photo', { caption: $('pCaption').value, data }, 'התמונה עלתה לאתר.')) e.target.reset();
});

api('/api/me').then(({ admin, configured }) => {
  if (admin) return load();
  showLogin();
  if (!configured) say('הסיסמה עוד לא הוגדרה בשרת.');
}).catch((err) => say(err.message));
