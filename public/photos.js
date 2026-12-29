api('/api/photos').then((photos) => {
  $('photos').replaceChildren(...photos.map((p) => el('figure', null, {}, el('a', null, { href: `/photo/${p.id}` }, el('img', null, { src: `/photo/${p.id}`, alt: p.caption, loading: 'lazy' })), withIcon('figcaption', 'camera', `${p.caption}, ${ago(p.t)}`))));
  if (!photos.length) $('empty').replaceChildren(withIcon('span', 'camera', 'עוד לא עלו תמונות.', { class: 'empty' }));
}).catch((err) => { $('status').textContent = err.message; });

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  $('status').textContent = 'שולח…';
  try {
    let data;
    try { data = await shrink($('file').files[0]); } catch { throw new Error('לא הצלחתי לפתוח את התמונה. כדאי לנסות קובץ JPG או PNG.'); }
    await api('/api/photo', { name: $('name').value, caption: $('caption').value, data, website: $('website').value });
    e.target.reset();
    $('status').textContent = 'תודה! התמונה נשלחה, ותופיע אחרי אישור המנהל.';
  } catch (err) { $('status').textContent = err.message; }
  button.disabled = false;
});
