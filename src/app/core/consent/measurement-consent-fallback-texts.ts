/**
 * The Arabic wording of the measurement banner, kept in code so the banner can still be shown in full when the
 * language files cannot be loaded (see MeasurementConsentBannerComponent). It must stay identical to the
 * MEASUREMENT.* entries of public/i18n/ar.json; measurement-consent-banner.component.spec.ts fails when they drift.
 */
export const MEASUREMENT_BANNER_FALLBACK_TEXTS = {
  TITLE: 'اختيارك بشأن القياس',
  BANNER_TEXT:
    'هل نحفظ على هذا الجهاز معرّف زائر عشوائيًا ومصدر الرابط الذي وصلت منه؟ نستخدمهما فقط لعدّ مشاهدة الإعلان مرة واحدة ومعرفة الروابط التي تجلب الزوار. لا إعلانات ولا يُرسل شيء إلى أطراف ثالثة، والرفض لا يمنع أي ميزة.',
  LEARN_MORE: 'سياسة الخصوصية، البند 9',
  ACCEPT: 'سماح',
  DECLINE: 'رفض'
} as const;
