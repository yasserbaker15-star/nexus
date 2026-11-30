/* Service Worker - نيكسوس
   غيّر رقم VERSION عند كل تحديث للموقع عشان يتحدّث عند المستخدمين. */
const VERSION = 'v3';
const CORE_CACHE = 'nexus-core-' + VERSION;
const RUNTIME_CACHE = 'nexus-runtime-' + VERSION;

const CORE_ASSETS = [
  './',
  'manifest.webmanifest',
  'favicon.ico',
  'icon-192.png',
  'icon-512.png',
  'maskable-192.png',
  'maskable-512.png',
  'apple-touch-icon.png'
];

// مكتبات خارجية يحتاجها الموقع: تنحفظ عند أول تشغيل عشان التطبيق يفتح أسرع وبدون نت
const CACHEABLE_HOSTS = [
  'cdn.tailwindcss.com',
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CORE_CACHE).then((c) => Promise.allSettled(CORE_ASSETS.map((a) => c.add(a)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CORE_CACHE && k !== RUNTIME_CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function networkFirst(request, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const fallback = () => caches.match(request, { ignoreSearch: true }).then((r) => r || caches.match('./'));
    const timer = setTimeout(() => {
      fallback().then((r) => { if (r && !settled) { settled = true; resolve(r); } });
    }, timeoutMs);
    fetch(request).then((resp) => {
      clearTimeout(timer);
      if (resp && resp.ok) {
        const copy = resp.clone();
        caches.open(CORE_CACHE).then((c) => c.put(request.mode === 'navigate' ? './' : request, copy));
      }
      if (!settled) { settled = true; resolve(resp); }
    }).catch(() => {
      clearTimeout(timer);
      if (settled) return;
      fallback().then((r) => { settled = true; resolve(r || Response.error()); });
    });
  });
}

function staleWhileRevalidate(request) {
  return caches.open(RUNTIME_CACHE).then((cache) =>
    cache.match(request).then((cached) => {
      const network = fetch(request).then((resp) => {
        // opaque = ملفات CDN بدون CORS، نقبلها
        if (resp && (resp.ok || resp.type === 'opaque')) cache.put(request, resp.clone());
        return resp;
      }).catch(() => cached);
      return cached || network;
    })
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // صفحة التطبيق: الشبكة أولاً (عشان التحديثات توصل) وإذا بطيئة/مقطوعة نستخدم النسخة المحفوظة
  if (req.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(networkFirst(req, 3000));
    return;
  }

  // ملفات الموقع نفسه
  if (url.origin === self.location.origin) {
    if (url.pathname.endsWith('/sw.js')) return;
    event.respondWith(staleWhileRevalidate(req));
    return;
  }

  // Pyodide (تشغيل بايثون): ملفات كبيرة ومعقدة، نتركها تمر مباشرة بدون تدخل
  if (url.pathname.includes('/pyodide/')) return;

  // مكتبات CDN
  if (CACHEABLE_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(req));
    return;
  }
  // أي شيء ثاني (واجهات الذكاء الاصطناعي، البحث...) يمر مباشرة بدون تدخل
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
