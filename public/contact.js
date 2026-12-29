$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  try {
    await api('/api/contact', { name: $('name').value, reply: $('reply').value, body: $('body').value, website: $('website').value });
    e.target.reset();
    $('status').textContent = 'תודה! ההודעה נשלחה.';
  } catch (err) { $('status').textContent = err.message; }
  button.disabled = false;
});
