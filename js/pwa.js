/* pwa.js — تسجيل Service Worker (يعمل على HTTPS أو localhost). أضف ?nosw=1 لتعطيله أثناء التطوير. */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  const p = new URLSearchParams(location.search);
  if (p.get('nosw') === '1') {
    // تنظيف كامل: إلغاء التسجيل وحذف الكاش
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    if (window.caches) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k)));
    return;
  }
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW registration failed:', e));
  });
})();
