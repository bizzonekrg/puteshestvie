/* SPARTA PRO: только Push-уведомления и бейдж. Страницы и скрипты не кэшируются (нет обработчика fetch). */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { try { d = { body: e.data.text() }; } catch (y) {} }
  var n = typeof d.badgeCount === 'number' ? d.badgeCount : null;
  if (n === 0 && String(d.tag || '').indexOf('test:') === 0) n = 1;
  var jobs = [self.registration.showNotification(d.title || 'SPARTA PRO', { body: d.body || '', icon: 'icon.png', badge: 'icon.png', tag: d.tag || undefined, data: { url: d.url || '' } })];
  try { if (n !== null && self.navigator) { if (n > 0 && self.navigator.setAppBadge) jobs.push(self.navigator.setAppBadge(n)); else if (n === 0 && self.navigator.clearAppBadge) jobs.push(self.navigator.clearAppBadge()); } } catch (x) {}
  e.waitUntil(Promise.all(jobs.map(function (p) { return Promise.resolve(p).catch(function () {}); })));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var hash = (e.notification.data && e.notification.data.url) || '', base = self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { var c = list[i]; if (c.url.indexOf(base) === 0 && 'focus' in c) { if (hash) c.postMessage({ kapGo: hash }); return c.focus(); } }
    return self.clients.openWindow(base + hash);
  }));
});
self.addEventListener('pushsubscriptionchange', function (e) {
  var o = e.oldSubscription && e.oldSubscription.options;
  if (!o) return;
  e.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: o.applicationServerKey }).catch(function () {}));
});
