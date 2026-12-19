# UniMap-SaaS

منصة خرائط وتوجيه ذكية للجامعات، تعمل عبر الويب وQR Codes. مصمّمة لدعم عدة جامعات (Multi-Tenant) بحيث تملك كل جامعة ملف بيانات مستقلاً، مع نظام اشتراكات مرن (Freemium / Feature Flags) وتوجيه هجين للطوابق الداخلية.

> الحالة: المرحلة 1 (التأسيس) مكتملة، والمرحلة 2 (MVP) منفّذة، والمرحلة 3 (الجزء الأول): Multi-Tenant عبر `?tenant=`، روابط QR كاملة `?start=&to=`، وPWA. مخطط البيانات في الإصدار 4. راجع [PROGRESS.md](PROGRESS.md) لخطة العمل.

## هيكل المشروع

```
UniMap-SaaS/
├── assets/
│   ├── images/        صور واجهات البنايات والقاعات
│   └── icons/         الأيقونات والشعارات
├── css/               ملفات التصميم
├── js/                منطق الخريطة، البحث، وخوارزمية أقصر مسار
├── data/
│   └── tenants/       ملف JSON لكل جامعة (مثال: uok-demo.json)
├── PROGRESS.md        خطة المشروع وتتبّع التقدم
└── README.md
```

## هيكل ملف بيانات الجامعة (الإصدار 5)

كل جامعة = ملف واحد في `data/tenants/<tenant-id>.json`:

| القسم | الوصف |
|---|---|
| `info` | هوية الجامعة وخطة الاشتراك العامة. |
| `bounds` | مركز الخريطة، التقريب الافتراضي، وحدود الحرم (`southwest`/`northeast`)، و`polygon` اختياري: `[[lat,lng],...]` يحدد شكل فتحة الإضاءة حول الحرم بدل المستطيل. |
| `buildings` | البنايات/الكليات مع الاشتراك والميزات والطوابق. |
| `graph_nodes` | عقد رسم المسارات الخارجية. |
| `graph_edges` | الحواف بين العقد (الوزن بالأمتار). |
| `footprints` | اختياري (v5): بصمات البنايات لمجسّمات 3D: `[{id, bid?, h?, min?, approx?, ring:[[lat,lng],...]}]`. `bid` = بناية الجامعة المرتبطة، `h` الارتفاع بالمتر (وإلا 10م)، `approx` مستطيل تقريبي لبناية غير مرسومة في OSM. يُولَّد بـ `node tools/osm-buildings.js <id>`. |

> البيانات الحالية في `uok-demo.json` **وهمية للتجربة** (`info.mock_data: true`) وإحداثياتها تقريبية، وليست مواقع حقيقية دقيقة.

### `info`

```jsonc
{
  "id": "uok-demo",                       // = اسم الملف
  "name": { "ar": "...", "en": "..." },
  "logo": null,
  "accent_color": "#1a73e8",              // يصبح --accent في CSS (الاسم القديم primary_color ما زال مقروءاً)
  "default_language": "ar",
  "university_plan": "per_college",       // "campus_wide" | "per_college"
  "version": 4,
  "tile_provider": "osm_dark",           // اختياري: osm_dark (الافتراضي) | carto
  "mock_data": true                       // احذفه/اجعله false للبيانات الحقيقية
}
```

### الاشتراكات والميزات (Freemium / Feature Flags)

لكل عنصر في `buildings`:

| الحقل | القيم | المعنى |
|---|---|---|
| `subscription_status` | `"active"` / `"free"` / `"locked"` | مشترك / مجاني (التوجيه فقط) / الميزات الإضافية مقفلة (التوجيه يبقى متاحاً) |
| `expires_at` | `"YYYY-MM-DD"` أو `null` | تاريخ انتهاء الاشتراك، `null` = بلا انتهاء |
| `features` | كائن flags | `routing`, `indoor_floors`, `announcements`, `links`, `staff_directory`, `events` (قيم `true/false`) |

**قاعدة حساب الميزات الفعلية** (`js/features.js`):

> **التوجيه الخارجي (`routing`) مجاني ومتاح لكل البنايات في كل الحالات** (حتى `free` أو المنتهي أو `locked`) كي يصل الطالب لأي مكان في الجامعة. الاشتراك يتحكم فقط في الميزات المتقدمة: `indoor_floors`, `announcements`, `links`, `staff_directory`, `events`.

1. إذا `info.university_plan == "campus_wide"` ← **كل الميزات مفعّلة لكل البنايات** تلقائياً، وتُتجاهل الحقول الفردية.
2. وإلا (`per_college`):
   - `active` وغير منتهٍ (`expires_at` فارغ أو بعد تاريخ اليوم) ← تُستخدم `features` للميزات المتقدمة، و`routing` مفعّل دائماً.
   - `active` لكن `expires_at` مضى ← يُعامل كـ `free`.
   - `free` ← الميزات الأساسية فقط (`routing`).
   - `locked` ← كل الميزات المتقدمة مقفلة والتوجيه متاح (حالة إدارية، مثل إيقاف الميزات الإضافية).

في البيانات التجريبية ثلاث حالات للاختبار: كلية الحاسوب `active` سارية، والمكتبة `active` منتهية (2026-06-30)، والبوابة والهندسة والكافتيريا `free`. (لا توجد بناية `locked` في البيانات التجريبية حالياً.)

### الطوابق الداخلية (Hybrid Indoor Routing)

التوجيه الخارجي يوصل المستخدم لمدخل البناية عبر الرسم البياني، وبعدها يُعرض داخل البناية وصف نصي للقاعة (لا خريطة داخلية). لكل بناية `floors`:

```jsonc
"floors": [
  {
    "level": 2,
    "name": { "ar": "الطابق الثاني", "en": "Second Floor" },
    "rooms": [
      {
        "id": "cs-201",
        "name": { "ar": "قاعة 201", "en": "Hall 201" },
        "number": "201",
        "directions": {                     // الجناح/الاتجاه النصي
          "ar": "اصعد الدرج على اليمين للطابق الثاني، القاعة أول باب على اليسار",
          "en": "Take the stairs on the right..."
        },
        "image": null                       // مسار صورة اختياري داخل assets/images/
      }
    ]
  }
]
```

عرض الطوابق مرتبط بالميزة `features.indoor_floors`.

### الخريطة والمسارات

```jsonc
// buildings[] (الحقول الأساسية)
{ "id": "b-cs", "slug": "cs_college", "name": {...}, "category": "college", "image": null,
  "location": { "lat": 0, "lng": 0 }, "entrance_node": "n-cs", "tags": [] }

// graph_nodes[]  —  type: "junction" | "entrance" | "poi"
{ "id": "n-cs", "lat": 0, "lng": 0, "type": "entrance", "label": "..." }

// graph_edges[]  —  weight بالأمتار (محسوب بمعادلة Haversine)
{ "id": "e-03", "from": "n-j2", "to": "n-cs", "weight": 74.9, "bidirectional": true, "accessible": true }
```

كل بناية ترتبط بالرسم عبر `entrance_node`. الحقل `slug` اسم قصير ثابت يُستخدم في روابط QR (مثل `?start=main_gate`).

## تشغيل المشروع محلياً

الصفحة تقرأ ملف JSON عبر `fetch` فلا تعمل بفتح `index.html` مباشرة؛ شغّل خادماً محلياً:

```powershell
cd C:\UniMap-SaaS
node serve.js          # ثم افتح http://localhost:8080/
```

(بديل: `python -m http.server 8080`). يحتاج الاتصال بالإنترنت لتحميل MapLibre GL JS والخط وبلاط الخريطة.

### معاملات الرابط (URL params)

| المعامل | المثال | الوظيفة |
|---|---|---|
| `start` | `?start=main_gate` | نقطة البداية (QR). تقبل: `slug` أو `id` للبناية أو معرّف عقدة |
| `plan` | `?plan=campus_wide` | يفرض خطة الجامعة عند الفتح |
| `tenant` | `?tenant=uok-demo` | الجامعة (الافتراضي `uok-demo`) |
| `to` | `?start=main_gate&to=cs_college` | الوجهة (QR للفعاليات/الامتحانات): تفتح البطاقة وترسم المسار تلقائياً. تقبل `slug` أو `id` |
| `tiles` | `?tiles=carto` | مزوّد البلاط: `osm_dark` أو `carto` |
| `nosw` | `?nosw=1` | يعطّل Service Worker ويحذف الكاش (للتطوير) |

### روابط تجريبية للجامعتين

- جامعة كربلاء (أزرق): `http://localhost:8080/?tenant=uok-demo&start=main_gate&to=cs_college`
- جامعة النخيل الأهلية (ذهبي): `http://localhost:8080/?tenant=demo-private&start=main_gate&to=business_college`

## Multi-Tenant

الكود واحد لكل الجامعات؛ الجامعة تُحدَّد بـ `?tenant=<id>` (الافتراضي `uok-demo`) فيُحمَّل `data/tenants/<id>.json`. تُطبَّق هويتها تلقائياً: الاسم (عنوان الصفحة ونص البحث)، الشعار `info.logo` (وإلا أول حرف من الاسم)، واللون `info.accent_color` كمتغير `--accent` (وتُشتق منه ألوان المسار والأزرار). معرّف غير موجود يعرض شاشة خطأ برابط للجامعة الافتراضية. التطبيق المثبّت (PWA) يستخدم `manifest.json` الثابت ويفتح على الجامعة الافتراضية؛ manifest لكل جامعة مؤجل (انظر DECISIONS_LOG الخطوة 10).

## PWA والعمل دون اتصال

`manifest.json` + `sw.js` + `js/pwa.js`. استراتيجيات الكاش:

| المورد | الاستراتيجية |
|---|---|
| ملفات الواجهة | Stale-While-Revalidate (تُخدم من الكاش فوراً وتتحدّث بالخلفية) |
| `data/tenants/*.json` | الشبكة أولاً بمهلة 3 ثوانٍ ثم آخر نسخة محفوظة |
| بلاط الخريطة | الكاش أولاً، حتى 400 بلاطة (الأقدم يُحذف) |
| MapLibre والخطوط | Stale-While-Revalidate |

التنقّل (navigate): الصفحة الرئيسية (`/` و`/index.html`) فقط تُخدم كـ app shell من الكاش؛ أي صفحة أخرى مثل `admin.html` تذهب للشبكة دون تدخل من الـ SW.

يعمل التسجيل على HTTPS أو `localhost`. **عند كسر التوافق بين ملفات الواجهة ارفع `VERSION` في `sw.js`.** أثناء التطوير استخدم `?nosw=1`.

## لوحة الإدارة ومولّد QR

افتح `http://localhost:8080/admin.html?tenant=uok-demo`.

- **الجامعة:** القائمة العلوية تقرأ `data/tenants/index.json`.
- **الخطة:** تبديل `per_college` / `campus_wide`.
- **البنايات:** لكل بناية حالة الاشتراك (`active`/`free`/`locked`) وتاريخ الانتهاء ومفاتيح الميزات الخمس (`indoor_floors`, `announcements`, `links`, `staff_directory`, `events`). التوجيه الخارجي ثابت ومجاني دائماً. الميزات تُطبَّق فقط عند `active`. تظهر الحالة الفعلية (مثل «اشتراك منتهٍ») فوراً بنفس منطق `js/features.js`.
- **التصدير:** «تصدير ملف JSON» ينزّل `<id>.json` جاهزاً؛ استبدل به `data/tenants/<id>.json` ثم شغّل `node tools/tenant-tools.js validate <id>`. التعديلات تُحفظ مسودة في `localStorage` المتصفح حتى تتراجع عنها.
- **الباركود:** اختر نقطة البداية (`start`) ووجهة اختيارية (`to`) وعنوان الموقع الحقيقي، فيظهر ملصق بهوية الجامعة. «تحميل PNG» ينتج صورة 1240×1754 بتصحيح أخطاء H. **اختبر المسح بجوالك قبل الطباعة**، وتجنّب الرابط `localhost` في الملصقات.

> تنبيه أمني: اللوحة بلا مصادقة (لا يوجد خادم بعد). لا تنشرها للعموم؛ ما تفعله فقط تنزيل ملف، لكن عند ظهور الخادم لاحقاً يجب حمايتها بتسجيل دخول.

## أدوات الصيانة

\`\`\`powershell
node tools/tenant-tools.js validate <tenant-id>   # فحص سلامة ملف الجامعة
node tools/tenant-tools.js weights  <tenant-id>   # إعادة حساب أوزان الحواف (Haversine)
node tools/osm-graph.js <tenant-id> [--osm ملف.json] [--dry]   # بناء رسم الممرات من OpenStreetMap (Overpass) وربط المداخل
# محرّر الممرات المرئي (مع node serve.js): http://localhost:8080/tools/graph-editor.html?tenant=<tenant-id>
node tools/make-icons.js                          # توليد أيقونات PWA
\`\`\`

> ملاحظة البلاط: بلاط CartoDB Dark Matter يعرض حالياً علامة "API KEY REQUIRED" بدون مفتاح، لذلك الافتراضي بلاط OpenStreetMap بفلتر داكن (للتجربة فقط، وللإنتاج يلزم مزوّد مرخّص).

## ملفات الواجهة

| الملف | الدور |
|---|---|
| `index.html` / `css/style.css` | الصفحة والتصميم |
| `js/features.js` | حساب الميزات الفعلية للبناية |
| `js/i18n.js` | الترجمة AR/EN لواجهة الخريطة (قاموس النصوص، تنسيق المسافة والوقت، اختيار اللغة). اللغة: `?lang=ar\|en` ← المحفوظة في المتصفح ← `info.default_language` ← `ar`. أسماء البنايات والقاعات من `name.ar`/`name.en` في ملف الجامعة، والعربي بديل إن غاب الإنجليزي. لإضافة نص: أضف مفتاحه في `ar` و`en` ثم `I18n.t('key')` أو `data-i18n` في HTML |
| `js/router.js` | الرسم البياني، Dijkstra، المسافة والوقت |
| `js/map.js` | MapLibre GL JS: الخريطة (raster)، العلامات، المسار، الموقع الحي، وضع الملاحة المنظوري (pitch/bearing) |
| `js/app.js` | البحث، البطاقة السفلية، GPS، التبديل التجريبي |
| `serve.js` | خادم محلي بلا اعتماديات |
| `manifest.json`, `sw.js`, `js/pwa.js` | PWA والعمل دون اتصال |
| `tools/` | فحص ملفات الجامعات وإعادة حساب الأوزان وتوليد الأيقونات |

## إضافة جامعة جديدة

1. انسخ `data/tenants/uok-demo.json` إلى `data/tenants/<tenant-id>.json` (أحرف إنجليزية صغيرة وشرطات).
2. عدّل `info` (المعرّف، الاسم، الشعار، اللون، `university_plan`) واحذف `mock_data`.
3. حدّد `bounds` (مركز الحرم وحدوده) وسجّل الجامعة في `data/tenants/index.json`.
4. أضف البنايات إلى `buildings` مع `subscription_status` و`expires_at` و`features`، وضع صورها في `assets/images/<tenant-id>/`.
5. أضف الطوابق والقاعات ووصف الاتجاهات داخل `floors` لكل بناية.
6. ارسم الممرات: العقد في `graph_nodes` والحواف في `graph_edges`، واربط كل بناية بعقدة مدخل.
7. تحقق أن كل `from`/`to` يشير لعقدة موجودة، وأن الرسم متصل، وأن كل `entrance_node` موجود.
