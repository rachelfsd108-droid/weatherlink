api('/api/photo-of-day').then((p) => {
  if (!p) return;
  const box = el('section', null, { id: 'day' }, withIcon('h2', 'camera', p.day === dayKey(Date.now()) ? 'תמונת היום' : 'התמונה הנבחרת'),
    el('div', null, { class: 'photos one' }, el('figure', null, {}, el('a', null, { href: `/photo/${p.id}` }, el('img', null, { src: `/photo/${p.id}`, alt: p.caption })), withIcon('figcaption', 'camera', p.caption))));
  $('photos').before(box);
  if (location.hash === '#day') box.scrollIntoView();
}).catch(() => { /* the list below shows its own error */ });
api('/api/photos').then((photos) => {
  $('photos').replaceChildren(...photos.map((p) => el('figure', null, {}, el('a', null, { href: `/photo/${p.id}` }, el('img', null, { src: `/photo/${p.id}`, alt: p.caption, loading: 'lazy' })), withIcon('figcaption', 'camera', `${p.caption}, ${ago(p.t)}`))));
  if (!photos.length) $('empty').replaceChildren(withIcon('span', 'camera', 'עוד לא עלו תמונות.', { class: 'empty' }));
}).catch((err) => { $('status').textContent = err.message; });
