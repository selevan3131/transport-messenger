// Service Worker для PWA — Транспортный мессенджер

const CACHE_NAME = 'messenger-v3';

// Статические ресурсы для кэширования
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/dispatcher.html',
  '/driver.html',
  '/css/common.css',
  '/css/driver.css',
  '/css/dispatcher.css',
  '/css/msg-icon.svg',
  '/js/auth.js',
  '/js/socket-client.js',
  '/js/notifications.js',
  '/js/file-upload.js',
  '/js/driver.js',
  '/js/dispatcher.js',
  '/manifest.json'
];

// Установка — кэшируем статику
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// Активация — удаляем старые кэши
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Стратегия запросов: network-first для API, cache-first для статики
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // API и Socket.io — только сеть, при ошибке не кэшируем
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) {
    event.respondWith(
      fetch(event.request).catch(() => {
        // Оффлайн-заглушка для API — возвращаем ошибку
        return new Response(
          JSON.stringify({ error: 'Нет подключения к сети' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
    return;
  }

  // Статические ресурсы — сначала кэш, потом сеть
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        // Обновляем кэш в фоне
        fetch(event.request).then((response) => {
          if (response && response.status === 200) {
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, response);
            });
          }
        }).catch(() => {});
        return cached;
      }

      // Нет в кэше — запрашиваем из сети
      return fetch(event.request).then((response) => {
        // Кэшируем успешный ответ
        if (response && response.status === 200) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      }).catch(() => {
        // Оффлайн-заглушка для навигационных запросов
        if (event.request.mode === 'navigate') {
          return caches.match('/').then((fallback) => {
            if (fallback) return fallback;
            return new Response(offlinePage(), {
              headers: { 'Content-Type': 'text/html; charset=utf-8' }
            });
          });
        }
      });
    })
  );
});

// Обработка push-уведомлений
self.addEventListener('push', (event) => {
  let data = { title: 'Новое сообщение', body: '', url: '/' };

  if (event.data) {
    try {
      data = Object.assign(data, event.data.json());
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: '/css/msg-icon.svg',
    badge: '/css/msg-icon.svg',
    vibrate: [200, 100, 200],
    tag: data.tag || 'messenger-notification',
    renotify: true,
    data: { url: data.url || '/' }
  };

  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

// Клик по уведомлению — открываем приложение
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      // Ищем уже открытое окно приложения
      for (const client of windowClients) {
        if (new URL(client.url).origin === self.location.origin) {
          client.focus();
          client.navigate(targetUrl);
          return;
        }
      }
      // Окно не найдено — открываем новое
      return clients.openWindow(targetUrl);
    })
  );
});

// HTML-страница для оффлайн-режима
function offlinePage() {
  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Нет подключения</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex; align-items: center; justify-content: center;
      min-height: 100vh; margin: 0;
      background: #f3f4f6; color: #1f2937; text-align: center;
    }
    .container { padding: 2rem; }
    h1 { font-size: 1.5rem; margin-bottom: 0.5rem; }
    p { color: #6b7280; margin-bottom: 1.5rem; }
    button {
      background: #2563eb; color: #fff; border: none;
      padding: 0.75rem 1.5rem; border-radius: 0.5rem;
      font-size: 1rem; cursor: pointer;
    }
    button:hover { background: #1d4ed8; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Нет подключения к сети</h1>
    <p>Проверьте интернет-соединение и попробуйте снова.</p>
    <button onclick="location.reload()">Повторить</button>
  </div>
</body>
</html>`;
}
