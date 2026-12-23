# إيقاف النطاق القديم `realestateworld.world` (قرار المالك 2026-12-23)

**القرار:** النطاق `realestateworld.world` **لن يُجدَّد** (ينتهي 2026-12-30). لا يجوز أن يعتمد المشروع على هذا النطاق في أي أمر أمني أو وظيفي بعد انتهائه. الروابط القديمة التي شاركها المستخدمون بهذا النطاق **قد تتوقف عن العمل**، وهذا مقبول.

## ما تغيّر داخل المستودع
- `public/_redirects`: حُذفت قواعد 301 الأربع الخاصة بالنطاق القديم. لا قاعدة جديدة تعتمد عليه.
- `netlify/edge-functions/lib/social-crawler.mjs`: حُذف النطاق من `PRODUCTION_ALIAS_HOSTNAMES` (بقي `hudhudnest.com` و`www` و`hudhudnest.netlify.app`).
- إعدادات Caddy/Compose الجديدة في `deploy/web/` لا تذكر النطاق القديم إطلاقًا.
- الاختبارات التجريبية استبدلت النطاق القديم بنطاق الإنتاج، واختبار `tools/lib/old-domain.test.mjs` يمنع إعادته إلى الملفات الحية.
- بقي ذكر النطاق في وثائق تاريخية فقط (`docs/development/domain-migration-hudhudnest.md` وغيرها)، ولم تُحذف لأنها سجل تدقيق.

## ما لم يتغيّر لأنه خارج المستودع (يحتاج موافقتك قبل أي تنفيذ)
لم يُنفَّذ أي شيء منها. القيم الحالية **غير متحقَّق منها** (لا وصول من هذه البيئة)؛ المصدر هو وثيقة 2026-09-23 فقط.

| # | أين | القيمة المتوقعة حاليًا | المطلوب قبل 2026-12-30 |
|---|-----|------------------------|--------------------------|
| 1 | Google Cloud Console ← OAuth client (Web) ← Authorized JavaScript origins | تحتوي `https://realestateworld.world` (حسب وثيقة 2026-09-23) | حذف هذا الأصل (يبقى `https://hudhudnest.com` وأصل Staging عند الحاجة) |
| 2 | API الإنتاج (VPS، ملف `api.env`) — المفتاح `Cors__AllowedOrigins__1` | `https://realestateworld.world` | حذف القيمة (أو استبدالها) ثم إعادة تشغيل حاوية الـ API بقرار منك. إن بقيت بعد انتهاء النطاق وسجّله شخص آخر صار يستطيع استدعاء API بكوكيز المستخدمين من صفحته (CORS مع credentials) |
| 3 | Staging API (Render، خدمة `hudhudnest-staging-api`) — `Cors__AllowedOrigins__*` | قد تحتوي نطاق Netlify قديمًا `staging--bizorealestateworld.netlify.app` أو النطاق القديم | مراجعة القائمة وإضافة `https://staging.hudhudnest.com` (عند بدء Staging على VPS) وحذف القديم |
| 4 | Netlify ← Domain management | `realestateworld.world` alias على نفس الموقع | إزالة الـ alias **قبل** نشر أي بناء من هذا التغيير على Netlify، وإلا قدّم النطاق القديم التطبيق كاملًا بصفحات تعلن نفسها canonical حتى الانتهاء |
| 5 | Resend ← Domains | قد يوجد نطاق مُتحقَّق منه `realestateworld.world` | حذفه بعد التأكد أن `Email__From` يستخدم `hudhudnest.com` (وثيقة 2026-09-23 تقول إنه نُقل) |
| 6 | البريد (ImprovMX أو غيره) | عناوين على النطاق القديم إن وُجدت | التأكد أنه لا يُرسَل/يُستقبل بها شيء مهم |
| 7 | أي إعداد آخر يثق بالنطاق (Firebase/FCM authorized domains، Search Console، Cloudflare/DNS) | غير معروف | فحص يدوي؛ لم يُعثر على اعتماد في كود المستودعين |

ترتيب مقترح: (4) ثم (2) و(3) و(1) في نافذة واحدة ثم (5)/(6)، وكلها قبل 2026-12-30.

## ما لا يحتاج عملًا
- مجلد الوسائط القديم في Cloudinary يحمل الاسم `realestateworld/` كمسار فقط؛ ليس نطاقًا ولا اعتمادًا أمنيًا.
