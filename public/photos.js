api('/api/photos').then((photos) => {
  $('photos').replaceChildren(...photos.map((p) => el('figure', null, {}, el('a', null, { href: `/photo/${p.id}` }, el('img', null, { src: `/photo/${p.id}`, alt: p.caption, loading: 'lazy' })), withIcon('figcaption', 'camera', `${p.caption}, ${ago(p.t)}`))));
  if (!photos.length) $('status').replaceChildren(withIcon('span', 'camera', 'עוד לא עלו תמונות.', { class: 'empty' }));
}).catch((err) => { $('status').textContent = err.message; });
