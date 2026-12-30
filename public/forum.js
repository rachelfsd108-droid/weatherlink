// The forum on one page: every question with its answers, a place to answer under each one, and a new question at the side.
const id = Number(new URLSearchParams(location.search).get('id')) || null;
let page = 0, words = '', manager = false, member = null;

// Only the manager sees a delete button, and the server checks the login again. A second click confirms.
function removeButton(p, isThread, after) {
  const b = withIcon('button', 'trash', 'מחיקה', { type: 'button', class: 'quiet' });
  b.addEventListener('click', async () => {
    if (!b.dataset.sure) {
      b.dataset.sure = '1';
      b.lastChild.data = isThread ? 'למחוק את כל הדיון?' : 'למחוק לתמיד?';
      setTimeout(() => { delete b.dataset.sure; b.lastChild.data = 'מחיקה'; }, 4_000);
      return;
    }
    try { await api('/api/admin/post-delete', { id: p.id }); after(); } catch (err) { b.lastChild.data = err.message; }
  });
  return b;
}
const fullDate = (t) => (Date.now() - t > 300 * 24 * HOUR ? `${shortDate(t)}.${dayKey(t).slice(0, 4)}` : ago(t));
const writer = (p) => el('p', null, { class: 'writer' }, withIcon('b', 'user', p.name), ...(p.member ? [el('span', 'רשום', { class: 'signed' })] : []), el('small', fullDate(p.t)));
const remember = (name) => { if (name) store.set('name', name); };
// The name is not required. A registered visitor always writes under the registered name.
function setName(input) {
  input.value = member ? member.name : store.get('name') ?? '';
  input.readOnly = Boolean(member);
}

function answerForm(parent, done) {
  const name = el('input', null, { maxlength: 30, autocomplete: 'nickname', placeholder: 'שם, לא חובה', 'aria-label': 'שם, לא חובה' });
  const body = el('textarea', null, { rows: 3, maxlength: 2000, required: '', placeholder: 'התשובה שלך', 'aria-label': 'התשובה שלך' });
  const trap = el('input', null, { class: 'trap', tabindex: -1, autocomplete: 'off', 'aria-hidden': 'true' });
  const send = withIcon('button', 'send', 'שליחה', { type: 'submit', class: 'btn' }), status = el('p', null, { role: 'status' });
  const form = el('form', null, { class: 'reply' }, body, name, trap, send, status);
  setName(name);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    send.disabled = true;
    try {
      await api('/api/post', { parent, name: name.value, body: body.value, website: trap.value });
      if (!member) remember(name.value.trim());
      done('תודה! התשובה תופיע אחרי אישור המנהל.');
    } catch (err) { status.textContent = err.message; send.disabled = false; }
  });
  return form;
}

function question(t) {
  const box = el('article', null, { class: 'question' }), answers = el('div', null, { class: 'answers' }), foot = el('div', null, { class: 'row' });
  const show = (list) => answers.replaceChildren(...list.map((a) => {
    const row = el('div', null, { class: 'answer' }, writer(a), el('p', a.body));
    if (manager) row.append(removeButton(a, false, () => row.remove()));
    return row;
  }));
  show(t.answers);
  const said = el('p', null, { class: 'lead', role: 'status' });
  const reply = withIcon('button', 'chat', 'לענות', { type: 'button', 'aria-expanded': 'false' });
  let form = null;
  const close = (note) => { form.remove(); form = null; reply.hidden = false; reply.setAttribute('aria-expanded', 'false'); said.textContent = note; };
  reply.addEventListener('click', () => {
    form = answerForm(t.id, close);
    said.textContent = '';
    reply.hidden = true;
    foot.after(form);
    form.querySelector('textarea').focus();
  });
  foot.append(reply);
  if (t.replies > t.answers.length) {
    const all = withIcon('button', 'down', `לכל ${t.replies} התשובות`, { type: 'button', class: 'quiet' });
    all.firstChild.remove();
    all.addEventListener('click', async () => {
      try { show((await api(`/api/thread?id=${t.id}`)).replies); all.remove(); } catch (err) { said.textContent = err.message; }
    });
    foot.append(all);
  }
  if (manager) foot.append(removeButton(t, true, () => (id ? location.assign('/forum') : box.remove())));
  box.append(el('h2', null, {}, el('a', t.title, { href: `/forum?id=${t.id}` })), writer(t), el('p', t.body), answers, foot, said);
  return box;
}

async function showList(add) {
  const { threads, more } = await api(`/api/forum?page=${page}&q=${encodeURIComponent(words)}`);
  const items = threads.map(question);
  if (add) $('threads').append(...items);
  else $('threads').replaceChildren(...items);
  $('none').textContent = $('threads').children.length ? '' : words ? 'לא נמצאו שאלות. אפשר לנסות מילה אחרת.' : 'עוד אין שאלות. אפשר לשאול את הראשונה.';
  $('more').hidden = !more;
}
async function showOne() {
  $('list').hidden = true;
  $('back').hidden = false;
  const { thread, replies } = await api(`/api/thread?id=${id}`);
  $('threads').replaceChildren(question({ ...thread, answers: replies, replies: replies.length }));
  document.title = `${thread.title} | ${SITE.name}`;
}
const failed = (err) => { $('none').textContent = err.message; };

$('open').addEventListener('click', () => { $('ask').classList.add('shown'); $('title').focus(); });
$('find').addEventListener('submit', (e) => { e.preventDefault(); page = 0; words = $('search').value.trim(); showList().catch(failed); });
$('more').addEventListener('click', () => { page++; showList(true).catch((err) => { page--; failed(err); }); });
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  try {
    await api('/api/post', { parent: null, name: $('name').value, title: $('title').value, body: $('body').value, website: $('website').value });
    if (!member) remember($('name').value.trim());
    $('body').value = $('title').value = '';
    $('status').textContent = 'תודה! השאלה תופיע אחרי אישור המנהל.';
  } catch (err) { $('status').textContent = err.message; }
  button.disabled = false;
});
(async () => {
  setName($('name'));
  [manager, member] = await Promise.all([api('/api/me').then((me) => me.admin, () => false), api('/api/member').then((m) => m.member, () => null)]);
  setName($('name'));
  await (id ? showOne() : showList());
})().catch(failed);
