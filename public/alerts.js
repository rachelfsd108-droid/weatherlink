const boxes = [...$('form').querySelectorAll('[type=checkbox]')];
const say = (words) => { $('status').textContent = words; };
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const subscription = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
function show(on) { $('off').hidden = !on; $('save').lastChild.data = on ? 'שמירת הבחירה' : 'הפעלת התראות'; }

if (!supported) { $('save').disabled = true; say('הדפדפן הזה לא תומך בהתראות. באייפון צריך להוסיף את האתר למסך הבית ולפתוח אותו משם.'); }
else subscription().then((sub) => {
  if (!sub) return;
  const kept = (store.get('alerts') ?? '').split(',');
  for (const b of boxes) b.checked = kept.includes(b.value);
  show(true);
  say('ההתראות פועלות במכשיר הזה.');
}).catch(() => {});

async function turnOff() {
  const sub = await subscription();
  if (sub) { await api('/api/push', { endpoint: sub.endpoint, topics: [] }); await sub.unsubscribe(); }
  store.set('alerts', '');
  show(false);
  say('ההתראות כבויות במכשיר הזה.');
}
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const topics = boxes.filter((b) => b.checked).map((b) => b.value);
  $('save').disabled = true;
  try {
    if (!topics.length) return await turnOff();
    if (await Notification.requestPermission() !== 'granted') return say('ההתראות חסומות בדפדפן. אפשר לאשר אותן בהגדרות האתר, ליד הכתובת.');
    const { key } = await api('/api/push');
    const sub = await subscription() ?? await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    await api('/api/push', { endpoint: sub.endpoint, topics });
    store.set('alerts', topics.join(','));
    show(true);
    say('ההתראות פועלות במכשיר הזה.');
  } catch (err) { say(err.status ? err.message : 'לא הצלחנו להפעיל התראות. ייתכן שהדפדפן או סינון האינטרנט חוסמים אותן.'); }
  finally { $('save').disabled = false; }
});
$('off').addEventListener('click', () => turnOff().catch((err) => say(err.message)));
