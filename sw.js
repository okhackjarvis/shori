// オフライン対応：通信できるときは最新を取得してキャッシュを更新し、
// 通信できないときはキャッシュから返す
const CACHE = 'will-v57';
const ASSETS = [
  './', 'index.html', 'style.css', 'js/app.js', 'js/science.js',
  'photo.html', 'photo.css', 'photo.js', 'manifest.webmanifest',
  'js/icons.js', 'js/illustrations.js', 'js/tips.js', 'js/cloud.js', 'js/merge.js', 'js/backup.js', 'js/qr.js', 'js/config.js', 'js/native.js', 'privacy.html', 'vendor/supabase-2.45.4.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png', 'icons/favicon-96.png', 'icons/logo-256.webp',
];
// Google Fonts はオフラインでも表示できるよう、一度読んだらキャッシュから使う
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (FONT_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(request, copy));
      return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return;
  // ブラウザの HTTP キャッシュ（GitHub Pages は最大10分）を使わず、毎回サーバーに新しいかを確かめる。
  // 更新直後に新しい HTML と古い JS が混ざるのを防ぐ（変わっていなければ 304 で軽く済む）
  e.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })),
  );
});

// 休憩終了の通知（サーバーから届く）
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* 中身がなくても知らせは出す */ }
  e.waitUntil(self.registration.showNotification(d.title || '休憩終了', {
    body: d.body || '次のセットへ', icon: 'icons/icon-192.png', tag: 'rest', renotify: true, vibrate: [300, 150, 300, 150, 500],
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => (all[0] ? all[0].focus() : self.clients.openWindow('./'))));
});
