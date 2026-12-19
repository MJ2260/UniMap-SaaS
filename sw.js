/* sw.js — Service Worker لـ UniMap
 * الهدف: عمل الموقع بسرعة ومع ضعف/انقطاع الإنترنت داخل الكليات.
 *
 * الاستراتيجيات:
 *  - ملفات الواجهة (نفس النطاق: html/css/js/أيقونات/manifest): Network-First (مهلة 4ث) ثم الكاش عند انقطاع الإنترنت
 *  - التنقّل (navigate): الصفحة الرئيسية فقط (/ و/index.html): Network-First أيضاً، والكاش احتياط للعمل دون اتصال.
 *    أي صفحة تنقّل أخرى (admin.html وغيرها) لا يعترضها الـ SW إطلاقاً فتذهب للشبكة كما هي.
 *  - بيانات الجامعات data/tenants/*.json: Network-first مع مهلة 3 ثوانٍ ثم الكاش (بيانات أحدث إن أمكن)
 *  - بلاط الخريطة (OSM/Carto): Cache-first مع حد أقصى لعدد البلاطات (يُحذف الأقدم)
 *  - موارد خارجية ثابتة (MapLibre بنسخة مثبّتة، الخطوط): Stale-While-Revalidate (أي Cache-First فعلياً مع تحديث بالخلفية)
 *
 * عند تعديل أي ملف واجهة بشكل يكسر التوافق مع النسخة القديمة: ارفع رقم VERSION.
 */
const VERSION = 'v21'; // v21: وصلات مداخل إضافية لشبكة uok-demo (بيانات الجامعة تتبدّل) ؛ v20: مجسّمات البداية والوجهة فقط عند وجود مسار؛ v19: مجسّمات 3D للبنايات (fill-extrusion) وبصمات OSM في ملف الجامعة؛ v18: placeholder «اختر المكان الذي أنت فيه الآن» + توهّج البحث؛ v17: تجربة البداية (تلميح + بطاقة ترحيب) وقالب طباعة حرارية 80mm؛ v16: Network-First لملفات التطبيق والبيانات (تحديث فوري بأول زيارة) + إعادة تحميل تلقائية عند نسخة جديدة؛ v15: تخفيف العلامات في وضع الملاحة؛ v14: تلميح «وضع بدون GPS»؛ v13: سرعة معاينة المسار 1.4 م/ث وزر المضاعف؛ v12: كاش أكبر للبلاط (عرض منظوري يحمّل بلاطاً أكثر) + كل ملفات الجامعات في الـ shell للعمل دون إنترنت؛ v11: MapLibre GL JS (ملفات جديدة في كاش CDN)؛ v10: شبكة ممرات OSM الحقيقية لـ uok-demo؛ v9: ملاحة GPS حية + إخفاء نصوص الاشتراك عن الطلاب؛ v8: بيانات uok-demo الحقيقية (24 موقعاً) — الكاش القديم يحمل الجامعة التجريبية السابقة؛ v7: زر الطبقات مدمج (أيقونة)؛ v6: طبقة القمر الصناعي (Esri) وزر الطبقات؛ v5: دعم AR/EN (ملف js/i18n.js جديد وتغيّر app/index/style)؛ v4: تنسيق جديد لـ admin.css (كاش SWR كان سيعرض القديم مرة)؛ v3: manifest ثابت بدل Blob؛ v2: إصلاح استبدال admin.html بـ index.html
const SHELL = `unimap-shell-${VERSION}`;
const DATA = `unimap-data-${VERSION}`;
const TILES = `unimap-tiles-${VERSION}`;
const EXTERNAL = `unimap-ext-${VERSION}`;
const KEEP = [SHELL, DATA, TILES, EXTERNAL];
const MAX_TILES = 1500; // العرض المنظوري (pitch) يحمّل بلاطاً أكثر بكثير من المسطّح
const DATA_TIMEOUT_MS = 3000;
const SHELL_TIMEOUT_MS = 4000;

const SHELL_FILES = [
  './', 'index.html', 'manifest.json', 'css/style.css',
  'js/features.js', 'js/router.js', 'js/i18n.js', 'js/map.js', 'js/app.js', 'js/pwa.js',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png',
  'data/tenants/uok-demo.json', 'data/tenants/demo-private.json', 'data/tenants/index.json'
];
const CDN_FILES = [
  'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css',
  'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    // cache:'reload' يتجاوز كاش HTTP للمتصفح (GitHub Pages يضع max-age=10د) لنضمن تخزين أحدث نسخة
    await shell.addAll(SHELL_FILES.map((f) => new Request(f, { cache: 'reload' })));
    // موارد CDN غير قابلة للقراءة (opaque) فتُخزَّن واحداً واحداً دون إفشال التثبيت إن تعذّر أحدها
    const ext = await caches.open(EXTERNAL);
    await Promise.all(CDN_FILES.map((u) => fetch(u, { mode: 'no-cors' }).then((r) => ext.put(u, r)).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('unimap-') && !KEEP.includes(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

/** هل هذا طلب تنقّل إلى الصفحة الرئيسية للتطبيق (جذر النطاق/المسار أو index.html)؟ */
function isAppPage(url) {
  const base = new URL(self.registration.scope).pathname;
  return url.pathname === base || url.pathname === base + 'index.html';
}

const isTile = (u) => /(^|\.)tile\.openstreetmap\.org$|basemaps\.cartocdn\.com$|(^|\.)server\.arcgisonline\.com$/.test(u.hostname);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (isTile(url)) return event.respondWith(tileStrategy(req));
  if (url.origin === location.origin) {
    if (url.pathname.includes('/data/tenants/')) return event.respondWith(dataStrategy(req));
    if (req.mode === 'navigate') {
      // لا نعترض إلا صفحة التطبيق الرئيسية؛ غير ذلك (admin.html …) يُترك للشبكة
      if (!isAppPage(url)) return;
      return event.respondWith(networkFirst(req, SHELL, true));
    }
    return event.respondWith(networkFirst(req, SHELL, false));
  }
  if (url.hostname === 'unpkg.com' || url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    return event.respondWith(swr(req, EXTERNAL, false));
  }
});

/** Network-First بمهلة: أحدث نسخة من الشبكة (متجاوزين كاش HTTP)، وإن فشلت أو تأخرت فآخر نسخة محفوظة */
async function networkFirst(req, cacheName, isNav) {
  const cache = await caches.open(cacheName);
  const key = isNav ? new Request(new URL('index.html', self.registration.scope).href) : req;
  try {
    const res = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout')), SHELL_TIMEOUT_MS);
      fetch(req, { cache: 'no-cache' }).then((r) => { clearTimeout(t); resolve(r); }, (e) => { clearTimeout(t); reject(e); });
    });
    if (res && res.ok) cache.put(key, res.clone());
    return res;
  } catch (e) {
    const cached = (await cache.match(key, { ignoreSearch: true })) || (await caches.match(key, { ignoreSearch: true }));
    return cached || Response.error();
  }
}

/** Stale-While-Revalidate (للموارد الخارجية المثبّتة بنسخة فقط). للتنقّل نتجاهل الـ query (?tenant=...&to=...) ونخدم index.html المخزَّنة */
async function swr(req, cacheName, isNav) {
  const cache = await caches.open(cacheName);
  const key = isNav ? new Request(new URL('index.html', self.registration.scope).href) : req;
  const cached = await cache.match(key, { ignoreSearch: isNav });
  const network = fetch(req).then((res) => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(key, res.clone());
    return res;
  }).catch(() => null);
  if (cached) { network.catch(() => {}); return cached; }
  return (await network) || (isNav ? (await cache.match(key, { ignoreSearch: true })) : null) || Response.error();
}

/** بيانات الجامعات: الشبكة أولاً بمهلة، وإلا آخر نسخة محفوظة */
async function dataStrategy(req) {
  const cache = await caches.open(DATA);
  const fromNet = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), DATA_TIMEOUT_MS);
    fetch(req, { cache: 'no-cache' }).then((res) => { clearTimeout(t); resolve(res); }, (e) => { clearTimeout(t); reject(e); });
  });
  try {
    const res = await fromNet;
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const cached = (await cache.match(req)) || (await caches.match(req));
    return cached || Response.error();
  }
}

/** البلاط: الكاش أولاً، وإلا الشبكة مع حفظ وتقليم */
async function tileStrategy(req) {
  const cache = await caches.open(TILES);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) {
      await cache.put(req, res.clone());
      trimCache(cache, MAX_TILES);
    }
    return res;
  } catch (e) {
    return Response.error();
  }
}

async function trimCache(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]); // الأقدم إدراجاً أولاً
}
