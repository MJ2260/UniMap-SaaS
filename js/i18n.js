/* i18n.js — دعم اللغتين العربية والإنجليزية لواجهة الخريطة (AR / EN)
 *
 * - اللغة: ?lang=ar|en ← localStorage ('unimap-lang') ← info.default_language للجامعة ← 'ar'.
 * - النصوص الثابتة في index.html تأخذ سمات: data-i18n (نص)، data-i18n-ph (placeholder)،
 *   data-i18n-title (title)، data-i18n-aria (aria-label). والقيمة العربية داخل HTML تبقى احتياطاً.
 * - أسماء البنايات والقاعات تأتي من ملف الجامعة (name.ar / name.en)؛ إن لم يوجد الإنجليزي يُعرض العربي.
 * - لإضافة لغة نص جديد: أضف المفتاح في ar وen أدناه واستعمل I18n.t('key', {param}).
 */
(function (global) {
  'use strict';

  const STORE_KEY = 'unimap-lang';
  const LANGS = ['ar', 'en'];

  const DICT = {
    ar: {
      aria_map: 'خريطة الحرم الجامعي', aria_search: 'بحث', aria_clear: 'مسح', aria_close: 'إغلاق',
      aria_grip: 'اسحب للأسفل لتصغير البطاقة', start_chip_title: 'نقطة البداية الحالية',
      demo_group: 'تبديل تجريبي لخطة الجامعة', demo_tag: 'تجريبي', plan_per: 'حسب الكلية', plan_all: 'كل الحرم',
      lang_title: 'English', lang_btn: 'EN',
      layer_to_satellite: 'التبديل إلى صور القمر الصناعي', layer_to_dark: 'التبديل إلى الوضع الداكن',
      search_default: 'ابحث عن بناية أو قاعة… (مثل: مختبر، علوم الحاسوب)', search_in: 'ابحث في {name}…',
      start_prefix: 'البداية: {place}',
      boundary: 'هذا حد الحرم الجامعي',
      fatal_bad_id: 'معرّف الجامعة في الرابط غير صالح.', fatal_404: 'الجامعة «{id}» غير موجودة.',
      fatal_load: 'تعذّر تحميل بيانات الجامعة. تحقق من الاتصال، أو شغّل المشروع عبر خادم محلي (راجع README).',
      fatal_open: 'فتح الجامعة الافتراضية',
      dest_unknown: 'لم يتم التعرف على الوجهة في الرابط', start_unknown: 'لم يتم التعرف على نقطة البداية في الرابط، سنبدأ من البوابة الرئيسية',
      near_you: 'أنت الآن قرب: {place}', dest_is: 'الوجهة: {name}',
      no_path_toast: 'لا يوجد مسار مشي متاح إلى هذه الوجهة', already_here: 'أنت عند هذه البناية بالفعل',
      mini_no_path: 'لا يوجد مسار متاح', arrived: 'وصلت إلى الوجهة 👋', details: 'التفاصيل', cancel_route: 'إلغاء المسار', route_cancelled: 'تم إلغاء المسار',
      note_nopath: 'لا يوجد مسار مشي متاح إلى هذه الوجهة.', note_here: 'أنت عند هذه البناية الآن 👋',
      dist_from: 'المسافة من: {place}', walking: 'مشياً ({speed} م/ث)',
      locked_note: '🔒 الميزات الإضافية لهذه البناية غير مفعّلة حالياً. التوجيه إليها متاح دائماً.',
      expired_note: '⏳ انتهى اشتراك هذه البناية بتاريخ {date}، لذلك تعمل حالياً بالميزات الأساسية (التوجيه فقط).',
      floors_info: 'ℹ️ تفاصيل الطوابق والقاعات وإرشادات الوصول متاحة للبنايات المشتركة.',
      floors_h: 'الطوابق والقاعات', show_route: 'عرض المسار', hide_route: 'إخفاء المسار',
      gps_on: '● إيقاف التتبع الحي', gps_off: 'تتبع موقعي الحي (GPS)', set_start: '📍 اجعل هذه البناية نقطة البداية',
      type_building: 'بناية', room_sub: '{floor} · {building} · رقم {n}', no_results: 'لا توجد نتائج مطابقة',
      gps_unsupported: 'المتصفح لا يدعم تحديد الموقع', gps_locating: 'جارٍ تحديد موقعك…', gps_stopped: 'تم إيقاف التتبع الحي',
      gps_outside: 'أنت خارج حدود الحرم الجامعي حالياً، سيبقى التوجيه من نقطة البداية الحالية',
      live_near: 'موقعك الحي (قرب {place})', gps_denied: 'تم رفض إذن الموقع. فعّله من إعدادات المتصفح.', gps_fail: 'تعذّر تحديد موقعك حالياً.',
      plan_campus_toast: 'خطة الحرم الكامل: كل الميزات مفعّلة للجميع ✨', plan_college_toast: 'خطة حسب الكلية: الميزات حسب اشتراك كل بناية',
      start_set: 'تم تحديد نقطة البداية: {name}', offline: 'أنت غير متصل — تعمل الخريطة من الذاكرة المحفوظة', online: 'عاد الاتصال بالإنترنت'
    },
    en: {
      aria_map: 'Campus map', aria_search: 'Search', aria_clear: 'Clear', aria_close: 'Close',
      aria_grip: 'Drag down to minimize the card', start_chip_title: 'Current starting point',
      demo_group: 'Demo switch for the university plan', demo_tag: 'Demo', plan_per: 'By college', plan_all: 'Campus',
      lang_title: 'العربية', lang_btn: 'ع',
      layer_to_satellite: 'Switch to satellite view', layer_to_dark: 'Switch to dark mode',
      search_default: 'Search for a building or room… (e.g. lab, computer science)', search_in: 'Search {name}…',
      start_prefix: 'Start: {place}',
      boundary: 'This is the campus boundary',
      fatal_bad_id: 'The university ID in the link is not valid.', fatal_404: 'University "{id}" was not found.',
      fatal_load: 'Could not load the university data. Check your connection, or run the project through a local server (see README).',
      fatal_open: 'Open the default university',
      dest_unknown: 'The destination in the link was not recognized', start_unknown: 'The starting point in the link was not recognized; starting from the main gate',
      near_you: 'You are now near: {place}', dest_is: 'Destination: {name}',
      no_path_toast: 'No walking route is available to this destination', already_here: 'You are already at this building',
      mini_no_path: 'No route available', arrived: 'You have arrived 👋', details: 'Details', cancel_route: 'Cancel route', route_cancelled: 'Route cancelled',
      note_nopath: 'No walking route is available to this destination.', note_here: 'You are at this building now 👋',
      dist_from: 'Distance from: {place}', walking: 'walking ({speed} m/s)',
      locked_note: '🔒 Extra features for this building are currently off. Routing to it is always available.',
      expired_note: "⏳ This building's subscription expired on {date}, so it currently has basic features only (routing).",
      floors_info: 'ℹ️ Floor, room and access details are available for subscribed buildings.',
      floors_h: 'Floors & rooms', show_route: 'Show route', hide_route: 'Hide route',
      gps_on: '● Stop live tracking', gps_off: 'Track my live location (GPS)', set_start: '📍 Make this building the starting point',
      type_building: 'Building', room_sub: '{floor} · {building} · Room {n}', no_results: 'No matching results',
      gps_unsupported: 'Your browser does not support location', gps_locating: 'Locating you…', gps_stopped: 'Live tracking stopped',
      gps_outside: 'You are currently outside the campus; routing will stay from the current starting point',
      live_near: 'Your live location (near {place})', gps_denied: 'Location permission was denied. Enable it in your browser settings.', gps_fail: 'Could not determine your location right now.',
      plan_campus_toast: 'Whole-campus plan: all features are on for everyone ✨', plan_college_toast: "Per-college plan: features follow each building's subscription",
      start_set: 'Starting point set: {name}', offline: 'You are offline — the map is running from saved data', online: 'Back online'
    }
  };

  /** نصوص حالة الاشتراك (تُستعمل مع Features.resolve ← status) */
  const STATUS = {
    ar: { campus: 'مفعّلة (خطة الحرم الكامل)', locked: 'الميزات الإضافية غير مفعّلة', expired: 'اشتراك منتهٍ (مجاني)', active: 'مشتركة', free: 'مجانية' },
    en: { campus: 'Active (whole-campus plan)', locked: 'Extra features off', expired: 'Subscription expired (free)', active: 'Subscribed', free: 'Free' }
  };

  let lang = 'ar';

  const safeGet = () => { try { return localStorage.getItem(STORE_KEY); } catch (e) { return null; } };
  const safeSet = (v) => { try { localStorage.setItem(STORE_KEY, v); } catch (e) { /* وضع خاص/تخزين محظور */ } };
  const valid = (l) => (LANGS.includes(l) ? l : null);

  /** يحدد اللغة الابتدائية: ?lang= ← المحفوظة ← الافتراضية للجامعة ← ar */
  function detect(defaultLang) {
    const q = valid(new URLSearchParams(location.search).get('lang'));
    lang = q || valid(safeGet()) || valid(defaultLang) || 'ar';
    return lang;
  }

  function set(l, persist) {
    lang = valid(l) || 'ar';
    if (persist) safeSet(lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    return lang;
  }

  function t(key, params) {
    let s = (DICT[lang] && DICT[lang][key]) || DICT.ar[key] || key;
    if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined ? params[k] : m));
    return s;
  }

  /** يطبّق النصوص الثابتة على عناصر data-i18n* داخل root */
  function apply(root) {
    const r = root || document;
    r.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    r.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
    r.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
    r.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
  }

  /** نص كائن ثنائي اللغة {ar,en}: يرجع الإنجليزي إن وُجد وإلا العربي (بديل آمن) */
  const pick = (o) => (o && (o[lang] || o.ar)) || '';
  /** اللغة الأخرى لعرض الاسم الثانوي */
  const other = () => (lang === 'ar' ? 'en' : 'ar');

  function distance(m) {
    if (lang === 'ar') return m < 1000 ? Math.round(m) + ' م' : (m / 1000).toFixed(2) + ' كم';
    return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2) + ' km';
  }

  function duration(sec) {
    const min = Math.max(1, Math.round(sec / 60));
    if (lang === 'en') return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min';
    if (min === 1) return 'دقيقة واحدة';
    if (min === 2) return 'دقيقتان';
    if (min <= 10) return min + ' دقائق';
    if (min < 60) return min + ' دقيقة';
    return Math.floor(min / 60) + ' س ' + (min % 60) + ' د';
  }

  function rooms(n) {
    if (lang === 'en') return n + (n === 1 ? ' room' : ' rooms');
    if (n === 1) return 'قاعة واحدة';
    if (n === 2) return 'قاعتان';
    return n + (n <= 10 ? ' قاعات' : ' قاعة');
  }

  global.I18n = {
    LANGS, detect, set, t, apply, pick, other, distance, duration, rooms,
    status: (s) => (STATUS[lang] && STATUS[lang][s]) || STATUS.ar[s] || s,
    get lang() { return lang; },
    get dir() { return lang === 'ar' ? 'rtl' : 'ltr'; }
  };
})(window);
