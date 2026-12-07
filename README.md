# COSMOS — Space Dashboard

تاسك الـ APIs: التصميم زي ما هو، والثلاث سكاشن شغالة على الـ APIs الحقيقية.

- **Today in Space** → NASA APOD
- **Launches** → SpaceDevs Launch Library 2
- **Planets** → Solar System OpenData (عن طريق الـ proxy اللي في الـ docs)

الكود كله JavaScript عادي، مفيش Bootstrap ولا jQuery ولا React، ومفيش build ولا npm.

---

## التشغيل

افتحي `index.html` بدبل كليك. محتاجة إنترنت (الـ APIs والخطوط والأيقونات).

شغّلت الصفحة على `file://` (دبل كليك) واتأكدت إن الـ CSS بيتحمّل والثلاث سكاشن بتشتغل.
لو المتصفح عندك مش بيسمح بالطلبات من ملف محلي، شغّليها بسيرفر بسيط من فولدر المشروع:

```bash
python3 -m http.server 8000
# وبعدين افتحي http://localhost:8000
```

---

## الـ API key بتاع NASA (اقري دي الأول)

الكود شغال على `DEMO_KEY` — مفتاح تجريبي من NASA، بيشتغل من غير تسجيل،
بس حدوده **30 طلب في الساعة و50 في اليوم**.

لو حبيتي مفتاحك الخاص:

1. ادخلي https://api.nasa.gov/ واملأ الفورم (اسم + إيميل) → المفتاح بيوصل على الإيميل.
2. افتحي `assets/js/index.js` وغيّري السطر 28:

```js
NASA_API_KEY: 'مفتاحك هنا',
```

أو من غير ما تلمسي الكود، افتحي الصفحة كده:
`index.html?apikey=مفتاحك`

**ملاحظة مهمة:** وقت ما كنت بختبر، `api.nasa.gov/planetary/apod` نفسه كان بيرجّع
`503 upstream connect error` من شبكتين مختلفتين (بينما باقي الـ API زي `/neo` شغال).
يعني السيرفر بتاع NASA كان واقع ساعتها، مش مشكلة في الكود. عشان كده السكشن بيعرض
رسالة واضحة وزرار **Retry** بدل ما يفضل معلّق. جرّبي تاني بعد شوية.

---

## الـ Launches: حد الطلبات

SpaceDevs المجاني بيدّي **15 طلب في الساعة**. لو عملتي refresh كتير هتلاقي رسالة
`429` — الكود بيعرضها برسالة مفهومة مع زرار Retry.

الكود بيستخدم `lldev.thespacedevs.com` (سيرفر التطوير، نفس الـ API). لو عايزة نسخة
الإنتاج غيّري السطر 35 لـ:

```js
LAUNCHES_URL: 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/',
```

---

## كل حاجة فين في الكود

كل الكود في ملف واحد: `assets/js/index.js` (1025 سطر).

### 0) الإعدادات والمساعدات — سطر 27 إلى 170

- `CONFIG` (سطر 27): روابط الـ APIs والمفتاح والثوابت.
- `fetchJson(url)` (سطر 117): `fetch` + تحويل لـ JSON + **timeout 20 ثانية** بـ
  `AbortController`، عشان لو API علّق الصفحة ما تعلّقش.
- `showError(...)` (سطر 136): بوكس أحمر فيه زرار Retry، بنفس ستايل التصميم.
- `esc()` (سطر 53): تنظيف أي نص جاي من الـ API قبل ما يدخل `innerHTML`.

### 1) التنقل بين السكاشن — سطر 173 إلى 200

`showSection(id)` بتشيل كلاس `hidden` من السكشن المطلوب وتحطه على الباقي،
وبتلوّن اللينك المفعّل في الـ sidebar، وبتقفل الـ sidebar على الموبايل.
`initNavigation()` بتربط اللينكات (`data-section`) وزرار الـ hamburger
(`sidebar-toggle` + كلاس `sidebar-open`).

### 2) Today in Space — سطر 210 إلى 420

| الدالة | بتعمل إيه |
| --- | --- |
| `initApod()` (394) | بتظبط الـ date input (max = النهاردة، min = 1995-06-16) وتربط أزرار Load و Today |
| `loadApod(date)` (363) | بتبني الـ URL وبتنادي الـ API |
| `renderApod(data)` (327) | بتكتب العنوان والشرح والحقوق والتاريخ في العناصر |
| `renderApodMedia(data)` (301) | لو `media_type === 'video'` بتحط `<iframe>` (وبتحوّل يوتيوب لصيغة `/embed/`)، غير كده بتحط الصورة في `#apod-image` |

الطلب:

```
GET https://api.nasa.gov/planetary/apod?api_key=KEY&thumbs=true[&date=YYYY-MM-DD]
```

من غير `date` بيرجع أحدث صورة. الحقول اللي بنستخدمها:
`date, title, explanation, url, hdurl, media_type, copyright`.

- زرار **Load**: بيبعت `date` من الـ input.
- زرار **Today**: بيبعت الطلب من غير `date` (يعني أحدث صورة) ويرجّع الـ input للنهاردة.
- زرار **View Full Resolution**: بيفتح `hdurl`.

### 3) Launches — سطر 430 إلى 700

| الدالة | بتعمل إيه |
| --- | --- |
| `loadLaunches()` (664) | الطلب + معالجة الأخطاء (429 وغيره) |
| `renderLaunches(launches)` (632) | بتختار الرحلة المميزة وبتبني الكروت |
| `renderFeaturedLaunch(launch)` (486) | الكارت الكبير |
| `renderLaunchCard(launch)` (581) | كارت في الجريد |
| `statusBadge(status)` (451) | بادج ملوّن حسب الحالة (Go / TBC / TBD / Success) |
| `launchCountdown()` (475) | عدد الأيام، ولو الميعاد عدّى بيكتب "Launch window open" |

الطلب:

```
GET https://lldev.thespacedevs.com/2.3.0/launches/upcoming/?limit=10&mode=detailed
```

الرد `{ count, results: [...] }`. الحقول: `name, net, status.abbrev,
launch_service_provider.name, rocket.configuration.full_name, pad.name,
pad.location.country.name, mission.description, image.image_url, info_urls`.

الرحلة المميزة = أول رحلة لسه ما انطلقتش (SpaceDevs بيسيب الرحلة في القايمة شوية
بعد الإطلاق). زرار **View Full Details / Details** بيفتح `info_urls`.

### 4) Planets — سطر 705 إلى 1010

| الدالة | بتعمل إيه |
| --- | --- |
| `loadPlanets()` (997) | الطلب |
| `normalizePlanet(body)` (730) | تحويل بيانات الـ API لشكل موحّد (وحدة القياس، الكتلة، الحجم...) |
| `renderPlanetGrid()` (828) | كروت الكواكب الثمانية |
| `renderPlanetDetail()` (861) | لوحة التفاصيل + الـ Quick Facts |
| `renderComparisonTable()` (931) | جدول المقارنة |
| `selectPlanet(key)` (960) | لما تدوسي على كوكب |

الطلب:

```
GET https://solar-system-opendata-proxy.vercel.app/api/planets
```

الرد `{ bodies: [...] }` — كل كوكب فيه `englishName, semimajorAxis (km),
meanRadius, mass {massValue, massExponent}, vol, density, gravity,
sideralOrbit (أيام), sideralRotation (ساعات), axialTilt, avgTemp (كلفن),
escape, eccentricity, inclination, perihelion, aphelion, moons, discoveredBy,
discoveryDate`.

**ليه proxy؟** الـ API الأصلي `api.le-systeme-solaire.net` بقى بيطلب API key
وبيرجّع `401` من غيره، والـ proxy هو اللي في الـ documentation بتاعت الكورس
(وهو نفسه اللي الموقع المرجعي بيستخدمه). الـ id بتاع الكواكب جاي بالفرنساوي
(`mercure`, `terre`, `saturne`)، عشان كده فيه `PLANETS` (سطر 710) بتربط كل id
بالاسم الإنجليزي ولون الكوكب وصورته في `assets/images`.

الوصف والـ Quick Facts مش جايين من الـ API كنص، فبنكوّنهم من أرقام الـ API نفسها
(`describePlanet` سطر 792 و `planetFacts` سطر 816) — مفيش أي معلومة مكتوبة بإيدنا.

---

## إيه اللي اتغيّر في التصميم؟

التصميم والـ CSS زي ما هما. التغييرات في `index.html` كلها صغيرة:

1. الـ date label: شلت `<span>` الزيادة وحطيت `data-date` (الـ CSS أصلاً بيقرأ منه).
2. إضافة `id` لأزرار كانت موجودة: `apod-fullres`, `featured-details`, `planet-learn-more`.
3. `id` لأرقام الهيدر: `planets-count` و `planets-count-mobile`.
4. شلت `crossorigin` من `<link rel="stylesheet">` — كانت من build بتاع Vite،
   وبسببها المتصفح كان **بيمنع الـ CSS تماماً** لما تفتحي الملف بدبل كليك.

المحتوى الاستاتيك اللي كان في التصميم (Starship Flight 3، Rosette Nebula، إلخ)
بيتمسح أول ما الصفحة تفتح، عشان ما يبانش كأنه داتا حقيقية.

---

## اللي اتأكدت منه فعلاً

اختبرت في Chrome headless على 1440×900 و390×844، من غير أي console error:

- التنقل بين الثلاث سكاشن، واللينك المفعّل، والـ sidebar على الموبايل.
- الكواكب: 8 كروت + 8 صفوف في جدول المقارنة، والداتا من الـ API (زحل 9.54 AU،
  نبتون 30.07 AU، كتلة نبتون 1.02 × 10²⁶ kg)، والضغط على أي كوكب بيغيّر اللوحة.
- الرحلات: 10 رحلات، رحلة مميزة + 9 كروت، والصور والحالات من الـ API.
- APOD: التاريخ المختار بيتبعت في الطلب صح، وزرار Today بيرجّع الطلب من غير تاريخ.
- حالة الخطأ: لما NASA ما يردّش، بيظهر بوكس فيه Retry ورسالة في مكان الصورة.
- `file://` (دبل كليك): الـ CSS بيتحمّل والكواكب والرحلات بيشتغلوا.
