// 서비스 워커: 오프라인 캐시 + 푸시 알림 표시
const CACHE = 'cycle-app-v1';
const SHELL = ['./', './index.html', './app.js', './cycle.js', './config.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './vendor/supabase.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// 같은 사이트 파일만: 네트워크 우선, 실패하면 캐시 (업데이트가 바로 반영되도록)
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // 브라우저 저장본(최대 10분) 대신 매번 서버에 새 버전이 있는지 확인
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});

self.addEventListener('push', e => {
  let msg = { title: '주기 달력', body: '오늘 기록을 확인해 보세요.' };
  try { if (e.data) msg = Object.assign(msg, e.data.json()); } catch (err) {}
  e.waitUntil(self.registration.showNotification(msg.title, {
    body: msg.body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: msg.kind || 'cycle'
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
