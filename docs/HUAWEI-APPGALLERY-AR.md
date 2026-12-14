# رفع الإصدار إلى Huawei AppGallery من CI

آخر تحديث: 2026-12-14. التطبيق منشور: <https://appgallery.huawei.com/app/C120205567>.

## ما يحدث عند دفع وسم `vX.Y.Z`
1. وظيفة `android-release` ترفع الـ AAB إلى Play Internal testing، وتنشر الـ APK للتنزيل المباشر (كما قبل).
2. ثم ترفع **الـ APK نفسه** إلى Huawei (`tools/huawei-publish.mjs`)، وتنتظر حتى تعالجه Huawei.
3. إن كان المتغير `HUAWEI_SUBMIT` يساوي `true` ترسله للمراجعة، وتنشره Huawei للعامة فور الموافقة. وإلا يبقى في المسودة وترسله أنت من AppGallery Connect.

Play هنا مسار اختبار داخلي، أما Huawei فنشر عام. لذلك `HUAWEI_SUBMIT` قرارك، ولا يُفعَّل وحده.

## إعداد لمرة واحدة (صاحب الحساب)
المصادقة بـ **Service Account**، وهو ما تنصح به Huawei بدل API client.

1. AppGallery Connect ← **Users and permissions** ← **API key** ← **Connect API** ← تبويب **Service Account** ← **Create**.
   - Name: مثلًا `github-ci`.
   - **Type: اختر Developer-level** (واجهة النشر تتطلبه).
   - Roles: **App administrator** (يلزم للإرسال).
2. يُنزَّل تلقائيًا ملف مفتاح ينتهي اسمه بـ `private.json`. هو سرّك: Huawei لا تحتفظ بالمفتاح الخاص.
3. GitHub ← `Naeem-Ba/HudhudNest` ← Settings ← Secrets and variables ← Actions ← **New repository secret**:
   - Name: `AGC_SERVICE_ACCOUNT_JSON`
   - Secret: محتوى الملف **كاملًا** (من `{` إلى `}`).
4. للإرسال التلقائي: في تبويب **Variables** أضف `HUAWEI_SUBMIT` بقيمة `true`.
5. بعد إضافة السر احذف الملف من مجلد التنزيلات، أو احفظه في مكان آمن خارج المستودع.

لا تضع الملف في المستودع ولا في المحادثة. لإيقاف الرفع احذف السر، أو عطّل الحساب (**Disable**) من Huawei.

## إن فشلت الخطوة
الفشل لا يمنع Play ولا التنزيل المباشر (تأتي الخطوة آخرًا). رسالة الخطأ في سجل المهمة تحمل رقم Huawei ونصه. يمكنك رفع الملف يدويًا من AppGallery Connect.

## ما لا تغطيه
- **ملاحظات «ما الجديد»** لا يغيّرها CI؛ حدّثها من AppGallery Connect إن أردت.
- **Palm Store وUptodown:** الرفع فيهما يدوي. بحث سريع لم يجد واجهة رفع آلية لـ Palm Store، ولم أبحث لـ Uptodown.
- لم تُجرَّب الخطوة على Huawei الحقيقية بعد؛ أول تشغيل بعد إضافة السر هو الاختبار. اختبارات `tools/lib/huawei-publish.test.mjs` تحاكي الواجهة حسب الدليل الرسمي. صفحات واجهة النشر لم تُحدَّث بعد لذكر Service Account، فالأداة ترسل الرمز في `Authorization` وحده دون `client_id`.
