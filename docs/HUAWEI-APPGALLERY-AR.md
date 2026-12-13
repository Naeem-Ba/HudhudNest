# رفع الإصدار إلى Huawei AppGallery من CI

آخر تحديث: 2026-12-13. التطبيق منشور: <https://appgallery.huawei.com/app/C120205567>.

## ما يحدث عند دفع وسم `vX.Y.Z`
1. وظيفة `android-release` ترفع الـ AAB إلى Play Internal testing، وتنشر الـ APK للتنزيل المباشر (كما قبل).
2. ثم ترفع **الـ APK نفسه** إلى Huawei (`tools/huawei-publish.mjs`)، وتنتظر حتى تعالجه Huawei.
3. إن كان المتغير `HUAWEI_SUBMIT` يساوي `true` ترسله للمراجعة، وتنشره Huawei للعامة فور الموافقة. وإلا يبقى في المسودة وترسله أنت من AppGallery Connect.

Play هنا مسار اختبار داخلي، أما Huawei فنشر عام. لذلك `HUAWEI_SUBMIT` قرارك، ولا يُفعَّل وحده.

## إعداد لمرة واحدة (صاحب الحساب)
1. AppGallery Connect ← **Users and permissions** ← **API key** ← **Connect API** ← تبويب API client ← **Create**.
   - Name: مثلًا `github-ci`.
   - **Project: اتركه `N/A`** (غير ذلك يرجع 403).
   - Role: **App administrator** (يلزم للإرسال).
2. انسخ Client ID والمفتاح إلى GitHub ← `Naeem-Ba/HudhudNest` ← Settings ← Secrets and variables ← Actions:
   - سر `AGC_CLIENT_ID`
   - سر `AGC_CLIENT_SECRET`
3. للإرسال التلقائي: في تبويب **Variables** أضف `HUAWEI_SUBMIT` بقيمة `true`.

لا تضع المفتاح في المستودع ولا في المحادثة. لإيقاف الرفع احذف السرّين أو أبطل العميل من Huawei.

## إن فشلت الخطوة
الفشل لا يمنع Play ولا التنزيل المباشر (تأتي الخطوة آخرًا). رسالة الخطأ في سجل المهمة تحمل رقم Huawei ونصه. يمكنك رفع الملف يدويًا من AppGallery Connect.

## ما لا تغطيه
- **ملاحظات «ما الجديد»** لا يغيّرها CI؛ حدّثها من AppGallery Connect إن أردت.
- **Palm Store وUptodown:** الرفع فيهما يدوي. بحث سريع لم يجد واجهة رفع آلية لـ Palm Store، ولم أبحث لـ Uptodown.
- لم تُجرَّب الخطوة على Huawei الحقيقية بعد؛ أول تشغيل بعد إضافة السرّين هو الاختبار. اختبارات `tools/lib/huawei-publish.test.mjs` تحاكي الواجهة حسب الدليل الرسمي.
