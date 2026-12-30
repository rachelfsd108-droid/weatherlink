const say = (words) => { $('status').textContent = words; };
async function load() {
  const { member, threads } = await api('/api/member');
  $('guest').hidden = Boolean(member);
  $('member').hidden = !member;
  $('title').lastChild.data = member ? `שלום, ${member.name}` : 'הרשמה וכניסה';
  if (!member) { $('fresh').hidden = true; return; }
  $('threads').hidden = !threads.length;
  $('none').textContent = threads.length ? '' : 'עוד לא כתבת בפורום. דיון או תגובה יופיעו כאן אחרי אישור המנהל.';
  $('threads').replaceChildren(...threads.map((t) => el('li', null, {}, icon('chat'), el('a', t.title, { href: `/forum?id=${t.id}` }),
    withIcon('small', t.fresh ? 'bell' : 'chat', t.fresh ? (t.fresh === 1 ? 'תגובה חדשה אחת' : `${t.fresh} תגובות חדשות`) : t.replies === 1 ? 'תגובה אחת' : `${t.replies} תגובות`))));
  if (threads.some((t) => t.fresh)) api('/api/seen', {}).catch(() => {});
}
function send(form, run) {
  $(form).addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = e.target.querySelector('button');
    button.disabled = true;
    try { say(''); await run(); e.target.reset(); await load(); } catch (err) { say(err.message); }
    button.disabled = false;
  });
}
send('join', async () => {
  const { code } = await api('/api/join', { name: $('name').value, website: $('website').value });
  if (code) { $('newCode').textContent = code; $('fresh').hidden = false; }
});
send('enter', () => api('/api/enter', { code: $('code').value }));
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('newCode').textContent); say('הקוד הועתק.'); } catch { say('לא הצלחנו להעתיק. אפשר לסמן את הקוד ולהעתיק.'); }
});
$('leave').addEventListener('click', () => api('/api/leave', {}).then(load).catch((err) => say(err.message)));
load().catch((err) => say(err.message));
