/* StudyFlow Service Worker (v2)
   - Trang & mã nguồn (html/js/css/data): ưu tiên MẠNG, mất mạng thì dùng bản đã lưu.
   - Icon / ảnh tĩnh: ưu tiên bản đã lưu.
   - Không đụng tới Supabase, CDN thư viện (luôn đi thẳng ra mạng).
   Mỗi lần thêm file mới / muốn ép app trên điện thoại lấy bản mới: tăng VERSION. */
const VERSION = 'studyflow-v2';
const CORE = ['./', './index.html', './style.css', './ios-safe.css', './app.js', './sync.js', './speech.js', './activity.js',
              './pwa.js', './pull-refresh.js', './config.js', './data/data.js',
              './manifest.json', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.allSettled(CORE.map(u => c.add(new Request(u, { cache: 'reload' }))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (/\.(png|svg|jpg|jpeg|webp|ico|woff2?)$/i.test(url.pathname)) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => { put(req, res.clone()); return res })));
    return;
  }
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) put(req, res.clone()); return res })
    .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
function put(req, res) { caches.open(VERSION).then(c => c.put(req, res)).catch(() => {}) }
