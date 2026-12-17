# UniMap-SaaS

منصة خرائط وتوجيه ذكية للجامعات، تعمل عبر الويب وQR Codes. مصمّمة لدعم عدة جامعات (Multi-Tenant) بحيث تملك كل جامعة ملف بيانات مستقلاً، مع نظام اشتراكات مرن (Freemium / Feature Flags) وتوجيه هجين للطوابق الداخلية.

> الحالة: المرحلة 1 (التأسيس) مكتملة، ومخطط البيانات في الإصدار 2. راجع [PROGRESS.md](PROGRESS.md) لخطة العمل.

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

## هيكل ملف بيانات الجامعة (الإصدار 2)

كل جامعة = ملف واحد في `data/tenants/<tenant-id>.json`:

| القسم | الوصف |
|---|---|
| `info` | هوية الجامعة وخطة الاشتراك العامة. |
| `bounds` | مركز الخريطة، التقريب الافتراضي، وحدود الحرم. |
| `buildings` | البنايات/الكليات مع الاشتراك والميزات والطوابق. |
| `graph_nodes` | عقد رسم المسارات الخارجية. |
| `graph_edges` | الحواف بين العقد (الوزن بالأمتار). |

> البيانات الحالية في `uok-demo.json` **وهمية للتجربة** (`info.mock_data: true`) وإحداثياتها تقريبية، وليست مواقع حقيقية دقيقة.

### `info`

```jsonc
{
  "id": "uok-demo",                       // = اسم الملف
  "name": { "ar": "...", "en": "..." },
  "logo": null,
  "primary_color": "#1a73e8",
  "default_language": "ar",
  "university_plan": "per_college",       // "campus_wide" | "per_college"
  "version": 2,
  "mock_data": true                       // احذفه/اجعله false للبيانات الحقيقية
}
```

### الاشتراكات والميزات (Freemium / Feature Flags)

لكل عنصر في `buildings`:

| الحقل | القيم | المعنى |
|---|---|---|
| `subscription_status` | `"active"` / `"free"` / `"locked"` | مشترك / مجاني (ميزات أساسية) / مقفل |
| `expires_at` | `"YYYY-MM-DD"` أو `null` | تاريخ انتهاء الاشتراك، `null` = بلا انتهاء |
| `features` | كائن flags | `routing`, `indoor_floors`, `announcements`, `links`, `staff_directory`, `events` (قيم `true/false`) |

**قاعدة حساب الميزات الفعلية** (تُنفَّذ في الواجهة لاحقاً):

1. إذا `info.university_plan == "campus_wide"` ← **كل الميزات مفعّلة لكل البنايات** تلقائياً، وتُتجاهل الحقول الفردية.
2. وإلا (`per_college`):
   - `active` وغير منتهٍ (`expires_at` فارغ أو بعد تاريخ اليوم) ← تُستخدم `features` كما هي.
   - `active` لكن `expires_at` مضى ← يُعامل كـ `free`.
   - `free` ← الميزات الأساسية فقط (`routing`).
   - `locked` ← لا ميزات؛ تظهر البناية مقفلة.

في البيانات التجريبية ثلاث حالات للاختبار: كلية الحاسوب `active` سارية، والمكتبة `active` منتهية (2026-06-30)، والكافتيريا `locked`، والبوابة والهندسة `free`.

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
{ "id": "b-cs", "name": {...}, "category": "college", "image": null,
  "location": { "lat": 0, "lng": 0 }, "entrance_node": "n-cs", "tags": [] }

// graph_nodes[]  —  type: "junction" | "entrance" | "poi"
{ "id": "n-cs", "lat": 0, "lng": 0, "type": "entrance", "label": "..." }

// graph_edges[]  —  weight بالأمتار (محسوب بمعادلة Haversine)
{ "id": "e-03", "from": "n-j2", "to": "n-cs", "weight": 74.9, "bidirectional": true, "accessible": true }
```

كل بناية ترتبط بالرسم عبر `entrance_node`.

## إضافة جامعة جديدة

1. انسخ `data/tenants/uok-demo.json` إلى `data/tenants/<tenant-id>.json` (أحرف إنجليزية صغيرة وشرطات).
2. عدّل `info` (المعرّف، الاسم، الشعار، اللون، `university_plan`) واحذف `mock_data`.
3. حدّد `bounds` (مركز الحرم وحدوده).
4. أضف البنايات إلى `buildings` مع `subscription_status` و`expires_at` و`features`، وضع صورها في `assets/images/<tenant-id>/`.
5. أضف الطوابق والقاعات ووصف الاتجاهات داخل `floors` لكل بناية.
6. ارسم الممرات: العقد في `graph_nodes` والحواف في `graph_edges`، واربط كل بناية بعقدة مدخل.
7. تحقق أن كل `from`/`to` يشير لعقدة موجودة، وأن الرسم متصل، وأن كل `entrance_node` موجود.
