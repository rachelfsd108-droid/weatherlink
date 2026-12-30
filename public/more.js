// Everything the manager added: broadcast, videos, routes and answers. Links open the other site; nothing from it loads here.
const OPEN = { live: 'לצפייה בשידור', video: 'לצפייה בסרטון', route: 'למפת המסלול' };
api('/api/items').then((items) => {
  const kinds = Object.entries(ITEM_KINDS).filter(([kind]) => kind !== 'social' && items.some((i) => i.kind === kind));
  $('status').textContent = kinds.length ? '' : 'עוד לא נוסף כאן תוכן.';
  $('items').replaceChildren(...kinds.map(([kind, [name, ic]]) => el('section', null, { id: kind }, withIcon('h2', ic, name), ...items.filter((i) => i.kind === kind).map((i) => (kind === 'faq'
    ? el('div', null, { class: 'ask' }, el('details', null, {}, withIcon('summary', 'question', i.title), el('p', i.body, { class: 'words' })))
    : el('article', null, { class: 'post' }, withIcon('b', ic, i.title), ...(i.body ? [el('p', i.body)] : []), ...(i.url ? [withIcon('a', 'eye', OPEN[kind], { class: 'btn', href: i.url, target: '_blank', rel: 'noopener' })] : [])))))));
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}).catch((err) => { $('status').textContent = err.message; });
