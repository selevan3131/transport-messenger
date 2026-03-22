// Тихая переподписка на push при повторных заходах (разрешение уже дано при логине)
(async function() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const resp = await fetch('/api/push/vapid-key');
      const { publicKey } = await resp.json();
      const padding = '='.repeat((4 - publicKey.length % 4) % 4);
      const base64 = (publicKey + padding).replace(/-/g, '+').replace(/_/g, '/');
      const rawData = window.atob(base64);
      const key = new Uint8Array(rawData.length);
      for (let i = 0; i < rawData.length; ++i) key[i] = rawData.charCodeAt(i);
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    const token = localStorage.getItem('token');
    if (token) {
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify(sub.toJSON())
      });
    }
  } catch(e) { console.log('Push re-subscribe:', e.message); }
})();
