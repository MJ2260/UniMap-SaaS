/* features.js — قاعدة الميزات الفعلية (Feature Flags)
 * المرجع: README.md ← "قاعدة حساب الميزات الفعلية".
 */
(function (global) {
  'use strict';

  const FEATURE_KEYS = ['routing', 'indoor_floors', 'announcements', 'links', 'staff_directory', 'events'];

  function flags(value) {
    const o = {};
    FEATURE_KEYS.forEach((k) => (o[k] = value));
    return o;
  }

  /** هل انتهى الاشتراك؟ (ينتهي في آخر لحظة من يوم expires_at) */
  function isExpired(building, now) {
    if (!building.expires_at) return false;
    const end = new Date(building.expires_at + 'T23:59:59');
    return end < (now || new Date());
  }

  /**
   * يحسب الحالة والميزات الفعلية لبناية.
   * @returns {{status:string, label:string, tone:string, expired:boolean, locked:boolean, features:Object}}
   * status: campus | active | free | expired | locked
   */
  function resolve(building, plan, now) {
    // 1) خطة الحرم الكامل: كل شيء مفعّل للجميع
    if (plan === 'campus_wide') {
      return { status: 'campus', label: 'مفعّلة (خطة الحرم الكامل)', tone: 'ok', expired: false, locked: false, features: flags(true) };
    }
    // 2) per_college
    const st = building.subscription_status;
    if (st === 'locked') {
      return { status: 'locked', label: 'غير مفعّلة', tone: 'locked', expired: false, locked: true, features: flags(false) };
    }
    if (st === 'active') {
      if (isExpired(building, now)) {
        const f = flags(false);
        f.routing = true;
        return { status: 'expired', label: 'اشتراك منتهٍ (مجاني)', tone: 'warn', expired: true, locked: false, features: f };
      }
      return { status: 'active', label: 'مشتركة', tone: 'ok', expired: false, locked: false, features: Object.assign(flags(false), building.features || {}) };
    }
    // free (وأي قيمة غير معروفة تُعامل كمجانية)
    const f = flags(false);
    f.routing = true;
    return { status: 'free', label: 'مجانية', tone: 'free', expired: false, locked: false, features: f };
  }

  global.Features = { FEATURE_KEYS, isExpired, resolve };
})(window);
