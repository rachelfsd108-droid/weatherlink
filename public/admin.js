const say = (text) => { $('status').textContent = text; };
let days = [];

// Runs one admin action, reports the result, and refreshes the lists.
async function act(path, body, done) {
  try {
    await api(`/api/admin/${path}`, body);
    await load();
    say(done);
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

function dayRow({ day, own, model }, i) {
  const field = (ic, label, node) => el('label', null, {}, withIcon('span', ic, label), node);
  const number = (key) => el('input', null, { type: 'number', min: -20, max: 55, step: 1, 'data-k': key, value: own ? own[key] : '', placeholder: model ? Math.round(model[key]) : '' });
  const select = el('select', null, { 'data-k': 'icon' }, ...Object.entries(SKIES).map(([k, name]) => el('option', name, { value: k })));
  select.value = own?.icon ?? skyOf(model?.code);
  const source = own ? withIcon('small', 'user', 'החזאי') : withIcon('small', 'computer', model ? 'ממוחשב' : 'אין תחזית');
  return el('div', null, { class: 'editDay', 'data-i': i }, el('b', `${i ? weekday(day) : 'היום'} ${shortDate(noon(day))}`, {}, source),
    field('sun', 'יום', number('maxC')), field('moon', 'לילה', number('minC')), field('part', 'שמיים', select), field('pencil', 'תיאור קצר', el('input', null, { maxlength: 80, 'data-k': 'text', value: own?.text ?? '' })));
}
function postRow(p, pending) {
  const actions = el('div', null, { class: 'row' });
  if (pending) actions.append(button('ok', 'אישור', () => act('post-approve', { id: p.id }, 'ההודעה פורסמה.')));
  actions.append(deleteButton(() => act('post-delete', { id: p.id }, 'ההודעה נמחקה.')));
  return el('li', null, {}, icon('chat'), el('b', p.parent ? `תגובה ל: ${p.thread ?? 'דיון שנמחק'}` : p.title), withIcon('small', 'user', `${p.name}, ${ago(p.t)}`), el('p', p.body), actions);
}
// Only here does the site tell the written forecast from the computed one.
function renderCompare(rows) {
  const said = rows.filter((d) => d.saidMax !== null);
  // Only full days are fair to compare.
  const judged = said.filter((d) => d.maxC !== null && d.n >= 48);
  const miss = judged.reduce((sum, d) => sum + Math.abs(d.saidMax - d.maxC), 0) / judged.length;
  $('miss').textContent = `30 הימים האחרונים. ${judged.length ? `סטייה ממוצעת של ${num(miss)} מעלות בחום היום.` : 'עוד אין ימים להשוואה.'}`;
  const head = el('tr', null, {}, ...[['calendar', 'יום'], ['user', 'החזאי אמר'], ['temp', 'נמדד'], ['now', 'תיאור']].map(([ic, h]) => withIcon('th', ic, h, { scope: 'col' })));
  $('compare').replaceChildren(...(said.length ? [head] : []), ...said.map((d) => el('tr', null, {}, el('th', `${weekday(d.day)} ${shortDate(noon(d.day))}`, { scope: 'row' }),
    withIcon('td', 'user', range(d.saidMax, d.saidMin)), withIcon('td', 'temp', range(d.maxC, d.minC)), withIcon('td', d.saidIcon, d.saidText || SKIES[d.saidIcon]))));
}
const none = (text) => withIcon('li', 'ok', text, { class: 'empty' });

async function load() {
  const s = await api('/api/admin/state');
  $('login').hidden = true;
  $('panel').hidden = false;
  days = s.days;
  renderCompare(s.compare);
  // Keep a forecast that is being typed.
  if (!$('editDays').contains(document.activeElement) && !$('forecast').dataset.dirty) $('editDays').replaceChildren(...days.map(dayRow));
  if (!$('reminders').contains(document.activeElement) && !$('reminders').dataset.dirty) {
    $('rOn').checked = s.reminders.on;
    $('rTime').value = s.reminders.deadline;
    $('rHours').value = s.reminders.hoursBefore;
  }
  const { whatsapp, mail } = s.reminders.channels;
  $('rChannels').replaceChildren(...[['chat', 'וואטסאפ', whatsapp], ['send', 'מייל', mail]].map(([ic, name, on]) => withIcon('span', ic, `${name}: ${on ? 'מחובר' : 'עוד לא מחובר'}`, { class: 'empty' })));
  $('count').textContent = s.pending.length ? `(${s.pending.length})` : '';
  $('pending').replaceChildren(...(s.pending.length ? s.pending.map((p) => postRow(p, true)) : [none('אין הודעות שמחכות.')]));
  $('approved').replaceChildren(...(s.approved.length ? s.approved.map((p) => postRow(p, false)) : [none('עוד לא פורסמו הודעות.')]));
  $('newsList').replaceChildren(...s.news.map((n) => el('li', null, {}, icon('news'), el('b', n.title), withIcon('small', 'clock', `${ago(n.t)}${n.pop ? ', קופצת באתר' : ''}`), el('div', null, { class: 'row' }, deleteButton(() => act('news-delete', { id: n.id }, 'החדשה נמחקה.'))))));
  $('photoList').replaceChildren(...s.photos.map((p) => el('figure', null, {}, el('img', null, { src: `/photo/${p.id}`, alt: p.caption, loading: 'lazy' }), withIcon('figcaption', 'camera', p.caption), deleteButton(() => act('photo-delete', { id: p.id }, 'התמונה נמחקה.')))));
  if (s.message && !$('mTitle').value && !$('mText').value) { $('mTitle').value = s.message.title; $('mText').value = s.message.text; }
}
function showLogin() { $('panel').hidden = true; $('login').hidden = false; }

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

$('forecast').addEventListener('input', () => { $('forecast').dataset.dirty = '1'; });
$('forecast').addEventListener('submit', async (e) => {
  e.preventDefault();
  const out = [];
  for (const row of $('editDays').children) {
    const get = (k) => row.querySelector(`[data-k=${k}]`).value.trim();
    const { day, own } = days[row.dataset.i];
    const max = get('maxC'), min = get('minC');
    if (!max && !min) {
      if (get('text')) return say(`${weekday(day)}: חסרות טמפרטורות.`);
      if (own) out.push({ day, clear: true });
    } else if (!max || !min) return say(`${weekday(day)}: צריך למלא גם יום וגם לילה.`);
    else out.push({ day, maxC: Number(max), minC: Number(min), icon: get('icon'), text: get('text') });
  }
  delete $('forecast').dataset.dirty;
  document.activeElement?.blur();
  if (!(await act('forecast', { days: out }, 'התחזית נשמרה ומופיעה באתר.'))) $('forecast').dataset.dirty = '1';
});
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
  act('message', { title: $('mTitle').value, text: $('mText').value, hours: Number($('mHours').value) }, 'דבר החזאי פורסם.');
});
$('mClear').addEventListener('click', () => { $('mTitle').value = ''; $('mText').value = ''; act('message', { clear: true }, 'דבר החזאי הוסר.'); });
$('newsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await act('news', { title: $('nTitle').value, body: $('nBody').value, pop: $('nPop').checked }, 'החדשה פורסמה.')) e.target.reset();
});

// Phones take huge pictures, so the browser shrinks them first. This also drops location data hidden in the file.
async function shrink(file) {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  for (const [side, quality] of [[1600, 0.82], [1400, 0.72], [1100, 0.65], [800, 0.6]]) {
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    const canvas = el('canvas', null, { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (data.length * 0.75 < 650_000) return data;
  }
  throw new Error('התמונה גדולה מדי.');
}
$('photoForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  say('מעלה תמונה…');
  let data;
  try { data = await shrink($('pFile').files[0]); } catch { return say('לא הצלחתי לפתוח את התמונה. כדאי לנסות קובץ JPG או PNG.'); }
  if (await act('photo', { caption: $('pCaption').value, data }, 'התמונה עלתה לאתר.')) e.target.reset();
});

api('/api/me').then(({ admin, configured }) => {
  if (admin) return load();
  showLogin();
  if (!configured) say('הסיסמה עוד לא הוגדרה בשרת.');
}).catch((err) => say(err.message));
