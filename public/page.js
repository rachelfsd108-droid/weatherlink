// One page that the manager wrote. Its text is always shown as plain text.
const id = Number(new URLSearchParams(location.search).get('id'));
api(`/api/page?id=${id}`).then((page) => {
  document.title = `${page.title} | ${SITE.name}`;
  $('page').replaceChildren(withIcon('h1', 'page', page.title), withIcon('p', 'clock', `עודכן: ${ago(page.t)}`, { class: 'lead meta3' }),
    ...(page.picture ? [el('img', null, { src: `/api/page-photo?id=${page.id}&v=${page.t}`, alt: page.title })] : []),
    ...(page.body ? [el('p', page.body, { class: 'words' })] : []));
  $('status').textContent = '';
}).catch((err) => { $('status').textContent = err.message; });
