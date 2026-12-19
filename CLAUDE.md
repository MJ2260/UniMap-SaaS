# CLAUDE.md — دليل العمل على UniMap-SaaS

## قاعدة العمل الإلزامية

1. **في بداية كل جلسة**: اقرأ [PROGRESS.md](PROGRESS.md) و[DECISIONS_LOG.md](DECISIONS_LOG.md) بالكامل **قبل أي تعديل**.
2. **بعد إنهاء أي خطوة**:
   - حدّث `PROGRESS.md` (علّم المهام المنجزة).
   - أضف مدخلاً جديداً في `DECISIONS_LOG.md` بنفس القالب (الرقم والتاريخ، What، How، Why، الملفات والصيانة).
3. لا تنتقل لخطوة جديدة قبل أن يطلب المستخدم ذلك صراحةً؛ نفّذ المطلوب فقط.
4. لا تنفّذ commit إلا عند طلب المستخدم، ويُستخدم الاسم الذي يحدده.

## وصف المشروع

**UniMap-SaaS**: منصة خرائط وتوجيه هجين للجامعات تعمل عبر الويب وQR Codes، بنموذج SaaS متعدد الجامعات (Multi-Tenant) ونظام اشتراكات مرن (Freemium / Feature Flags):

- **توجيه خارجي**: أقصر مسار على رسم بياني (عقد وحواف) من موقع المستخدم أو البوابة إلى مدخل البناية.
- **توجيه داخلي نصي**: بعد الوصول للبناية تُعرض الطوابق والقاعات مع وصف اتجاهات نصي (بدون خريطة داخلية).
- **اشتراكات**: لكل بناية/كلية حالة اشتراك وميزات، وخطة الجامعة `campus_wide` تفتح كل الميزات للجميع.
- **QR Codes**: روابط مباشرة لوجهة أو نقطة بداية.
- الواجهة عربية أولاً (RTL) مع دعم الإنجليزية، وموبايل أولاً.

## هيكل المجلدات

| المسار | الدور |
|---|---|
| `assets/images/` | صور واجهات البنايات والقاعات (مجلد فرعي لكل جامعة: `<tenant-id>/`) |
| `assets/icons/` | الأيقونات والشعارات (مجلد فرعي لكل جامعة) |
| `css/` | ملفات التصميم |
| `js/` | `features.js` (الميزات)، `router.js` (Dijkstra)، `i18n.js` (AR/EN)، `map.js` (MapLibre GL JS)، `app.js` (الواجهة) — بدون أدوات بناء |
| `data/tenants/` | ملف JSON لكل جامعة؛ `uok-demo.json` بيانات وهمية للتجربة |
| `index.html`, `serve.js` | صفحة التطبيق وخادم التطوير المحلي (`node serve.js`) |
| `admin.html`, `css/admin.css`, `js/admin.js` | لوحة الإدارة ومولّد QR (أداة محلية بلا تسجيل دخول؛ تصدّر JSON ولا تحفظ على خادم) |
| `manifest.json`, `sw.js`, `js/pwa.js` | PWA/الكاش (ارفع `VERSION` في `sw.js` عند كسر التوافق) |
| `tools/` | `tenant-tools.js` (validate/weights) و`osm-graph.js` (بناء الرسم من OSM) و`graph-editor.html` (محرّر الممرات المرئي) و`make-icons.js` — شغّل `validate` بعد أي تعديل على ملف جامعة |
| `PROGRESS.md` | خطة المشروع كقائمة مهام وحالة التقدم |
| `DECISIONS_LOG.md` | سجل القرارات والخطوات (ماذا/كيف/لماذا/صيانة) |
| `README.md` | شرح الهيكل ومخطط البيانات وإضافة جامعة جديدة |

> ملفات `.gitkeep` في المجلدات الفارغة تُحذف تلقائياً عند وضع ملفات حقيقية فيها (اختياري).

## ملخص مخطط البيانات (الإصدار 5)

تفاصيله الكاملة في `README.md`. أقسام الملف: `info`, `bounds`, `buildings`, `graph_nodes`, `graph_edges`, و`footprints` (اختياري، بصمات للمجسّمات ثلاثية الأبعاد؛ تُولَّد بـ `tools/osm-buildings.js`).

- `info.university_plan`: `campus_wide` | `per_college`.
- لكل بناية: `subscription_status` (`active`/`free`/`locked`)، `expires_at`، `features` (routing, indoor_floors, announcements, links, staff_directory, events)، `floors[].rooms[]`، `entrance_node`.
- `buildings[].slug`: اسم قصير لروابط QR (`?start=main_gate&to=cs_college`).
- `data/tenants/index.json`: سجل الجامعات (id + name) تقرؤه لوحة الإدارة؛ **سجّل فيه كل جامعة جديدة**.
- `info.accent_color`: لون الهوية (كان `primary_color`)، والجامعة تُختار بـ `?tenant=`.
- أوزان `graph_edges` بالأمتار (Haversine).
- قاعدة الميزات الفعلية: `campus_wide` ← الكل مفعّل؛ `active` سارٍ ← `features`؛ `active` منتهٍ ← يُعامل كـ `free`؛ `free` ← `routing` فقط؛ `locked` ← الميزات المتقدمة مقفلة. **`routing` (التوجيه الخارجي) مجاني ومتاح دائماً في كل الحالات**، والاشتراك للميزات المتقدمة فقط.

## اصطلاحات

- التوثيق والتعليقات بالعربية؛ معرّفات الكود والملفات بالإنجليزية.
- معرّف الجامعة (tenant id): أحرف إنجليزية صغيرة وشرطات، ويطابق اسم الملف و`info.id`.
- أي تغيير في مخطط البيانات يرفع `info.version` ويُحدَّث في `README.md` و`DECISIONS_LOG.md`.
- بيانات `uok-demo.json` وهمية (`mock_data: true`) وإحداثياتها تقريبية.
