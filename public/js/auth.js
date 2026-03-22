// Конвертация VAPID ключа
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

// Проверяем, есть ли уже токен — если да, редиректим
(function checkAuth() {
  const token = localStorage.getItem('token');
  const user = localStorage.getItem('user');
  if (token && user) {
    const parsed = JSON.parse(user);
    redirectByRole(parsed.role);
  }
})();

// Редирект по роли
function redirectByRole(role) {
  if (role === 'dispatcher') {
    window.location.href = '/dispatcher.html';
  } else {
    window.location.href = '/driver.html';
  }
}

// Обработка формы логина
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();

  const errorEl = document.getElementById('error');
  errorEl.style.display = 'none';

  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;

  if (!username || !password) {
    errorEl.textContent = 'Заполните все поля';
    errorEl.style.display = 'block';
    return;
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });

    const data = await res.json();

    if (!res.ok) {
      errorEl.textContent = data.error || 'Ошибка входа';
      errorEl.style.display = 'block';
      return;
    }

    // Сохраняем токен и данные пользователя
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));

    // Запрашиваем разрешение на уведомления и подписываемся на push
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission();
      }
      if ('serviceWorker' in navigator && 'PushManager' in window && Notification.permission === 'granted') {
        const reg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        const vapidResp = await fetch('/api/push/vapid-key');
        const { publicKey } = await vapidResp.json();
        const vapidKey = urlBase64ToUint8Array(publicKey);
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey });
        await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + data.token },
          body: JSON.stringify(sub.toJSON())
        });
        console.log('Push-подписка активирована');
      }
    } catch(pushErr) { console.log('Push setup:', pushErr.message); }

    redirectByRole(data.user.role);
  } catch (err) {
    errorEl.textContent = 'Ошибка соединения с сервером';
    errorEl.style.display = 'block';
  }
});
