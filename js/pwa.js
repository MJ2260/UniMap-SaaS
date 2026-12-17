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
  // كان هناك SW مسيطر قبل تحميل الصفحة؟ (إن لم يكن فهذه أول زيارة: لا داعي لإعادة التحميل عند أول claim)
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return; // مرة واحدة فقط لمنع التكرار اللانهائي
    reloaded = true;
    location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // الصفحات المفتوحة طويلاً: افحص وجود نسخة جديدة عند العودة للتبويب
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch((e) => console.warn('SW registration failed:', e));
  });
})();
