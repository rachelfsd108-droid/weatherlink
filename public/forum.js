const id = Number(new URLSearchParams(location.search).get('id')) || null;
let page = 0, words = '', manager = false;

// Only the manager sees a delete button, and the server checks the login again. A second click confirms.
function removeButton(p, isThread) {
  const b = withIcon('button', 'trash', 'מחיקה', { type: 'button' });
  b.addEventListener('click', async () => {
    if (!b.dataset.sure) {
      b.dataset.sure = '1';
      b.lastChild.data = isThread ? 'למחוק את כל הדיון?' : 'למחוק לתמיד?';
      setTimeout(() => { delete b.dataset.sure; b.lastChild.data = 'מחיקה'; }, 4_000);
      return;
    }
    try {
      await api('/api/admin/post-delete', { id: p.id });
      if (isThread) location.href = '/forum';
      else await showThread();
    } catch (err) { $('status').textContent = err.message; }
  });
  return el('div', null, { class: 'row' }, b);
}
const post = (p, isThread) => el('div', null, { class: 'post' }, withIcon('b', 'user', p.name), ...(p.member ? [withIcon('span', 'ok', 'רשום', { class: 'signed' })] : []), withIcon('small', 'clock', ago(p.t)), el('p', p.body), ...(manager ? [removeButton(p, isThread)] : []));
const fullDate = (t) => (Date.now() - t > 300 * 24 * HOUR ? `${shortDate(t)}.${dayKey(t).slice(0, 4)}` : ago(t));

async function showList(add) {
  const { threads, more } = await api(`/api/forum?page=${page}&q=${encodeURIComponent(words)}`);
  const items = threads.map((t) => el('li', null, {}, icon('chat'), el('a', t.title, { href: `/forum?id=${t.id}` }),
    el('div', null, { class: 'meta3' }, withIcon('small', 'user', t.name), withIcon('small', 'calendar', fullDate(t.t)), withIcon('small', 'chat', t.replies === 1 ? 'תגובה אחת' : `${t.replies} תגובות`), ...(t.replies ? [withIcon('small', 'clock', `תגובה אחרונה: ${fullDate(t.last)}`)] : []))));
  if (add) $('threads').append(...items);
  else $('threads').replaceChildren(...items);
  $('threads').hidden = !$('threads').children.length;
  $('none').textContent = $('threads').children.length ? '' : words ? 'לא נמצאו דיונים. אפשר לנסות מילה אחרת.' : 'עוד אין דיונים. אפשר לפתוח את הראשון.';
  $('more').hidden = !more;
}
async function showThread() {
  const { thread, replies } = await api(`/api/thread?id=${id}`);
  $('thread').hidden = false;
  $('thread').replaceChildren(withIcon('a', 'prev', 'לכל הדיונים', { class: 'back', href: '/forum' }), withIcon('h1', 'chat', thread.title), post(thread, true), ...replies.map((r) => post(r, false)));
}
async function load() {
  if (!id) {
    $('form').hidden = true;
    return showList();
  }
  $('list').hidden = true;
  $('titleRow').remove();
  $('formTitle').lastChild.data = 'הוספת תגובה';
  manager = await api('/api/me').then((me) => me.admin, () => false);
  await showThread();
}
load().catch((err) => {
  if (!id) { $('none').textContent = err.message; return; }
  $('status').textContent = err.message;
  if (err.status === 404) [...$('form').children].forEach((c) => { c.hidden = c.id !== 'status'; });
});
$('open').addEventListener('click', () => { $('form').hidden = false; $('form').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('name').focus({ preventScroll: true }); });
$('find').addEventListener('submit', (e) => { e.preventDefault(); page = 0; words = $('search').value.trim(); showList().catch((err) => { $('none').textContent = err.message; }); });
$('more').addEventListener('click', () => { page++; showList(true).catch((err) => { page--; $('none').textContent = err.message; }); });

// A registered visitor writes under the registered name.
api('/api/member').then(({ member }) => {
  if (member) { $('name').value = member.name; $('name').readOnly = true; }
  else $('name').closest('label').after(el('p', null, { class: 'lead' }, el('a', 'הרשמה שומרת את השם שלך, בלי מייל ובלי טלפון', { href: '/join' })));
}).catch(() => {});
try { $('name').value = localStorage.getItem('name') ?? ''; } catch { /* storage is off */ }
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  try {
    await api('/api/post', { parent: id, name: $('name').value, title: $('title')?.value, body: $('body').value, website: $('website').value });
    try { localStorage.setItem('name', $('name').value); } catch { /* storage is off */ }
    $('body').value = '';
    if ($('title')) $('title').value = '';
    $('status').textContent = 'תודה! ההודעה נשלחה, ותופיע אחרי אישור המנהל.';
  } catch (err) { $('status').textContent = err.message; }
  button.disabled = false;
});
