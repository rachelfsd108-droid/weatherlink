// Accessibility for every page: a menu of display choices, a link that skips to the content, and help for keyboards and screen readers.
(() => {
  const root = document.documentElement, SIZES = [100, 115, 130, 150];
  // Each switch is a class on the page; a11y.css (and scene.js, for "calm") does the rest.
  const SWITCHES = [['contrast', 'sun', 'ניגודיות גבוהה'], ['calm', 'close', 'עצירת תנועה'], ['links', 'pencil', 'הדגשת קישורים'], ['plain', 'book', 'גופן פשוט'], ['airy', 'layout', 'ריווח גדול בין שורות']];
  let saved = {};
  try { saved = JSON.parse(store.get('a11y')) ?? {}; } catch { /* a damaged value counts as none */ }
  // What the device itself asks for is the starting point.
  const wanted = (id) => saved[id] ?? (id === 'contrast' && matchMedia('(prefers-contrast: more)').matches);
  const size = () => (SIZES.includes(saved.size) ? saved.size : 100);
  function apply() {
    for (const [id] of SWITCHES) root.classList.toggle(id, wanted(id));
    root.classList.toggle('bigger', size() > 100);
    root.style.setProperty('--zoom', size() / 100);
    document.dispatchEvent(new Event('a11y'));
  }
  function save(change) { saved = { ...saved, ...change }; store.set('a11y', JSON.stringify(saved)); apply(); draw(); }

  // ---------- The menu ----------

  const amount = el('output', null, { 'aria-live': 'polite' });
  const smaller = el('button', 'הקטנה', { type: 'button' }), larger = el('button', 'הגדלה', { type: 'button' });
  const step = (by) => save({ size: SIZES[Math.min(Math.max(SIZES.indexOf(size()) + by, 0), SIZES.length - 1)] });
  // At the end of the range the button stays reachable, so the focus is not lost.
  smaller.addEventListener('click', () => step(-1));
  larger.addEventListener('click', () => step(1));
  const switches = SWITCHES.map(([id, ic, name]) => {
    const b = withIcon('button', ic, name, { type: 'button', role: 'switch' });
    b.addEventListener('click', () => save({ [id]: !wanted(id) }));
    return [id, b];
  });
  const reset = withIcon('button', 'undo', 'איפוס', { type: 'button' }), close = withIcon('button', 'close', 'סגירה', { type: 'button' });
  reset.addEventListener('click', () => { saved = {}; save({}); });
  const menu = el('dialog', null, { class: 'a11y', id: 'a11yMenu', 'aria-labelledby': 'a11yTitle' }, withIcon('h2', 'access', 'נגישות', { id: 'a11yTitle' }),
    el('div', null, { class: 'size', role: 'group', 'aria-label': 'גודל הטקסט' }, el('span', 'גודל הטקסט'), smaller, amount, larger),
    ...switches.map(([, b]) => b), el('div', null, { class: 'row' }, reset, close), withIcon('a', 'page', 'הצהרת נגישות', { href: '/accessibility' }));
  close.addEventListener('click', () => menu.close());
  menu.addEventListener('click', (e) => { if (e.target === menu) menu.close(); });
  function draw() {
    amount.textContent = `${size()}%`;
    smaller.setAttribute('aria-disabled', size() === SIZES[0]);
    larger.setAttribute('aria-disabled', size() === SIZES.at(-1));
    for (const [id, b] of switches) b.setAttribute('aria-checked', Boolean(wanted(id)));
  }
  const opener = el('button', null, { type: 'button', class: 'a11yOpen', 'aria-label': 'תפריט נגישות', title: 'תפריט נגישות', 'aria-haspopup': 'dialog' }, icon('access'), el('span', 'נגישות'));
  opener.addEventListener('click', () => menu.showModal());
  const header = $('header'), language = header.querySelector('.language');
  if (language) language.after(opener); else header.append(opener);
  document.body.append(menu);
  apply();
  draw();

  // ---------- Keyboard and screen readers ----------

  const skip = el('a', 'דילוג לתוכן', { class: 'skip', href: '#' });
  skip.addEventListener('click', (e) => { e.preventDefault(); const main = document.querySelector('main'); main.focus({ preventScroll: true }); main.scrollIntoView(); });
  document.body.prepend(skip);

  // A wide table scrolls sideways. The arrow keys can do that only when the area takes the focus.
  function reachable(area) {
    const wide = area.scrollWidth > area.clientWidth + 1, name = area.closest('section, main')?.querySelector('h2, h1')?.textContent.trim();
    if (!wide) return ['tabindex', 'role', 'aria-label'].forEach((a) => area.removeAttribute(a));
    area.tabIndex = 0;
    area.setAttribute('role', 'region');
    if (name) area.setAttribute('aria-label', name);
  }

  // The site redraws lists by itself, and a voted button is drawn again. The keyboard then stays on the same place in the new list.
  let last = null;
  function place(node) {
    const path = [], home = node.parentElement?.closest('[id]');
    if (!home) return null;
    for (let at = node; at !== home; at = at.parentElement) path.unshift([...at.parentElement.children].indexOf(at));
    return { node, home: home.id, path };
  }
  addEventListener('focusin', (e) => { last = place(e.target); });
  addEventListener('focusout', () => queueMicrotask(() => { if (last?.node.isConnected && !last.node.disabled && document.activeElement !== last.node) last = null; }));
  function restore() {
    if (!last || last.node.isConnected || document.activeElement !== document.body) return;
    const { node } = last, twin = last.path.reduce((at, i) => at?.children[i], $(last.home));
    if (twin?.tagName === node.tagName) twin.focus({ preventScroll: true }); else last = null;
  }

  addEventListener('DOMContentLoaded', () => {
    const main = document.querySelector('main');
    main.tabIndex = -1;
    const areas = [...document.querySelectorAll('.tableScroll, main .scroll:not([role])')], check = () => areas.forEach(reachable);
    const sizes = new ResizeObserver(check);
    areas.forEach((a) => { sizes.observe(a); if (a.firstElementChild) sizes.observe(a.firstElementChild); });
    new MutationObserver(restore).observe(main, { childList: true, subtree: true });
  });
})();
