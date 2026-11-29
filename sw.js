/* 线条小狗 · 情侣家庭记账本 — Service Worker
 * 离线优先缓存应用外壳。账本数据不在缓存中，只存放在 IndexedDB。
 */
'use strict';

const CACHE_VERSION = 'line-dog-ledger-v1.4.0';
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/core.js',
  './js/crypto.js',
  './js/db.js',
  './js/app.js',
  './manifest.webmanifest',
  './assets/dogs/transparent/nav-home-normal.png',
  './assets/dogs/transparent/nav-home-active.png',
  './assets/dogs/transparent/nav-diary-normal.png',
  './assets/dogs/transparent/nav-diary-active.png',
  './assets/dogs/transparent/nav-statistics-normal.png',
  './assets/dogs/transparent/nav-statistics-active.png',
  './assets/dogs/transparent/nav-settings-normal.png',
  './assets/dogs/transparent/nav-settings-active.png',
  './assets/dogs/transparent/recent-expense.png',
  './assets/dogs/transparent/daily-detail.png',
  './assets/dogs/transparent/category-statistics.png',
  './assets/dogs/transparent/family-settings.png',
  './assets/dogs/transparent/our-home-1.png',
  './assets/dogs/transparent/our-home-2.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k.startsWith('line-dog-ledger-') && k !== CACHE_VERSION)
          .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then(cache => cache.put('./index.html', copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match('./index.html').then(r => r || caches.match('./')))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request)
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

