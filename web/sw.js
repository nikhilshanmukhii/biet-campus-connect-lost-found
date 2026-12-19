// BIET Campus Connect — Service Worker for Background Web Push Alerts
'use strict';

const APP_ORIGIN = 'https://biet-campus-connect.vercel.app';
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

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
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
    icon: '/manifest-icon.svg',
    badge: '/manifest-icon.svg',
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
