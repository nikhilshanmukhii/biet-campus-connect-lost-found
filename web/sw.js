// BIET Campus Connect — Service Worker (Shell Cache + Background Web Push Alerts)
'use strict';

const APP_ORIGIN = 'https://biet-campus-connect.vercel.app';
const SHELL_CACHE = 'biet-lf-shell-v26';
const SHELL_ASSETS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/favicon-32.png',
  '/assets/apple-touch-icon.png',
  '/assets/biet-logo.png',
  '/assets/biet-crest.png',
  '/assets/biet-emblem.png',
];

const ALLOWED_HASH_ROUTES = [
  '#/admin/claims',
  '#/admin/found-reports',
  '#/admin/dashboard',
  '#/my-activity',
  '#/notifications',
  '#/dashboard',
];

function sanitizeTargetUrl(raw) {
  const s = String(raw || '').trim();
  if (ALLOWED_HASH_ROUTES.includes(s)) {
    return self.location.origin + '/' + s;
  }
  return self.location.origin + '/#/notifications';
}

function isCacheableShellRequest(req) {
  if (!req || req.method !== 'GET') return false;
  let url;
  try {
    url = new URL(req.url);
  } catch (_err) {
    return false;
  }
  // NEVER cache cross-origin (Supabase API/auth, CDNs, fonts), env-config.js, sw.js, or OAuth callbacks
  if (url.origin !== self.location.origin) return false;
  if (url.hostname.endsWith('.supabase.co')) return false;
  if (url.pathname === '/env-config.js' || url.pathname === '/sw.js' || url.pathname.startsWith('/auth/callback')) return false;
  if (req.mode === 'navigate') return true;
  return SHELL_ASSETS.includes(url.pathname) || url.pathname.startsWith('/assets/');
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      return cache.addAll(SHELL_ASSETS).catch(function () { return undefined; });
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== SHELL_CACHE; }).map(function (k) { return caches.delete(k); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  if (!isCacheableShellRequest(event.request)) return;

  const isNav = event.request.mode === 'navigate' || new URL(event.request.url).pathname === '/' || new URL(event.request.url).pathname === '/index.html';
  const cacheKey = isNav ? '/' : event.request;

  // Network-First (no-store) for HTML navigations so users always get the latest live build
  if (isNav) {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' }).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(SHELL_CACHE).then(function (cache) {
            cache.put(cacheKey, clone).catch(function () { return undefined; });
          });
        }
        return res;
      }).catch(function () {
        return caches.open(SHELL_CACHE).then(function (cache) {
          return cache.match('/offline.html').then(function (offlinePage) {
            return offlinePage || cache.match(cacheKey);
          });
        });
      })
    );
    return;
  }

  // Stale-while-revalidate for static assets (/assets/*, icons)
  event.respondWith(
    caches.open(SHELL_CACHE).then(function (cache) {
      return cache.match(cacheKey).then(function (cached) {
        const networkFetch = fetch(event.request).then(function (res) {
          if (res && res.ok && res.type === 'basic') {
            cache.put(cacheKey, res.clone()).catch(function () { return undefined; });
          }
          return res;
        }).catch(function () {
          return cached;
        });

        if (cached) {
          event.waitUntil(networkFetch.then(function () { return undefined; }).catch(function () { return undefined; }));
          return cached;
        }
        return networkFetch;
      });
    })
  );
});

self.addEventListener('push', function (event) {
  let data = {
    title: 'BIET Campus Connect',
    body: 'You have a new Lost & Found update.',
    url: '#/notifications',
    tag: 'biet-update',
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      data = Object.assign(data, parsed || {});
    } catch (_err) {
      data.body = event.data.text() || data.body;
    }
  }

  const options = {
    body: String(data.body || 'You have a new Lost & Found update.'),
    icon: '/assets/icon-192.png',
    badge: '/assets/icon-192.png',
    tag: String(data.tag || 'biet-update'),
    renotify: true,
    data: {
      url: sanitizeTargetUrl(data.url),
    },
  };

  event.waitUntil(self.registration.showNotification(String(data.title || 'BIET Campus Connect'), options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url)
    ? event.notification.data.url
    : (APP_ORIGIN + '/#/notifications');

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) {
            return client.navigate(targetUrl).then(function () { return client.focus(); }).catch(function () { return client.focus(); });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
