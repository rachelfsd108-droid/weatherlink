api('/api/photos').then((photos) => {
  $('photos').replaceChildren(...photos.map((p) => el('figure', null, {}, el('a', null, { href: `/photo/${p.id}` }, el('img', null, { src: `/photo/${p.id}`, alt: p.caption, loading: 'lazy' })), el('figcaption', `${p.caption}, ${ago(p.t)}`))));
  if (!photos.length) $('status').textContent = 'עוד לא עלו תמונות.';
}).catch((err) => { $('status').textContent = err.message; });
