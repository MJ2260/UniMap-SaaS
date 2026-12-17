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

  /** الحد الأدنى المجاني للجميع: التوجيه الخارجي فقط (دائماً متاح) */
  function baseFlags() {
    const o = flags(false);
    o.routing = true;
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
   * قاعدة ثابتة: features.routing = true في كل الحالات (التوجيه الخارجي مجاني دائماً)،
   * والاشتراك يتحكم فقط في الميزات المتقدمة.
   */
  function resolve(building, plan, now) {
    // 1) خطة الحرم الكامل: كل شيء مفعّل للجميع
    if (plan === 'campus_wide') {
      return { status: 'campus', label: 'مفعّلة (خطة الحرم الكامل)', tone: 'ok', expired: false, locked: false, features: flags(true) };
    }
    // 2) per_college
    const st = building.subscription_status;
    if (st === 'locked') {
      return { status: 'locked', label: 'الميزات الإضافية غير مفعّلة', tone: 'locked', expired: false, locked: true, features: baseFlags() };
    }
    if (st === 'active') {
      if (isExpired(building, now)) {
        const f = baseFlags();
        return { status: 'expired', label: 'اشتراك منتهٍ (مجاني)', tone: 'warn', expired: true, locked: false, features: f };
      }
      return { status: 'active', label: 'مشتركة', tone: 'ok', expired: false, locked: false, features: Object.assign(baseFlags(), building.features || {}, { routing: true }) };
    }
    // free (وأي قيمة غير معروفة تُعامل كمجانية)
    const f = baseFlags();
    return { status: 'free', label: 'مجانية', tone: 'free', expired: false, locked: false, features: f };
  }

  global.Features = { FEATURE_KEYS, isExpired, resolve };
})(window);
