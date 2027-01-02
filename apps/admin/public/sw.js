// Notifications for staff, and nothing else. Never add a fetch handler or a
// cache here: admin pages hold students' details and must always come from the
// server.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch (_) {
    // Still show something: a browser may stop a site whose pushes show nothing.
  }
  e.waitUntil(self.registration.showNotification(data.title || 'RajyaRank Admin', { body: data.body || '', icon: '/icon-192.png', data: { url: data.url } }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  let url = new URL('/', self.location.origin);
  try {
    const wanted = new URL(e.notification.data.url, self.location.origin);
    if (wanted.origin === self.location.origin) url = wanted;
  } catch (_) { /* opens the first page */ }
  // The address in a notice has no language in it; the open page's has.
  const page = (address) => new URL(address).pathname.replace(/^\/(hi|en)(?=\/)/, '');
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
      // Other open pages are left alone: someone may be typing in one.
      const same = open.find((c) => page(c.url) === page(url.href));
      return same ? same.focus() : self.clients.openWindow(url.href);
    }),
  );
});
