const id = Number(new URLSearchParams(location.search).get('id')) || null;
const post = (p) => el('div', null, { class: 'post' }, el('b', p.name), el('small', ago(p.t)), el('p', p.body));

async function load() {
  if (!id) {
    const threads = await api('/api/forum');
    $('threads').replaceChildren(...(threads.length ? threads.map((t) => el('li', null, {}, el('a', t.title, { href: `/forum?id=${t.id}` }), el('small', `${t.name}, ${t.replies} תגובות, ${ago(t.t)}`))) : [el('li', 'עוד אין דיונים. אפשר לפתוח את הראשון.')]));
    return;
  }
  $('list').hidden = true;
  $('titleRow').remove();
  $('formTitle').textContent = 'תגובה';
  const { thread, replies } = await api(`/api/thread?id=${id}`);
  $('thread').hidden = false;
  $('thread').replaceChildren(el('a', 'לכל הדיונים', { href: '/forum' }), el('h1', thread.title), post(thread), ...replies.map(post));
}
load().catch((err) => { $('status').textContent = err.message; if (err.status === 404) [...$('form').children].forEach((c) => { c.hidden = c.id !== 'status'; }); });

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
