let page = 0, words = '';
const fullDate = (t) => (Date.now() - t > 300 * 24 * HOUR ? `${shortDate(t)}.${dayKey(t).slice(0, 4)}` : ago(t));
async function show(add) {
  const { news, more } = await api(`/api/news?page=${page}&q=${encodeURIComponent(words)}`);
  const items = news.map((n) => el('article', null, { class: 'post' }, withIcon('h2', 'news', n.title), withIcon('small', 'calendar', fullDate(n.t)),
    ...(n.photo ? [el('img', null, { src: `/photo/${n.photo}`, alt: '', loading: 'lazy' })] : []), ...(n.body ? [el('p', n.body)] : [])));
  if (add) $('items').append(...items);
  else $('items').replaceChildren(...items);
  $('none').textContent = $('items').children.length ? '' : words ? 'לא נמצאו חדשות. אפשר לנסות מילה אחרת.' : 'עוד אין חדשות.';
  $('more').hidden = !more;
}
const fail = (err) => { $('none').textContent = err.message; };
show().catch(fail);
$('find').addEventListener('submit', (e) => { e.preventDefault(); page = 0; words = $('search').value.trim(); show().catch(fail); });
$('more').addEventListener('click', () => { page++; show(true).catch((err) => { page--; fail(err); }); });
