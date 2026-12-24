import type { LangCode } from '../services/language.service';

/**
 * The wording of the measurement banner in each of the four languages, kept in code so the banner can still be shown
 * in full, in the language of the interface, when the language files cannot be loaded (see
 * MeasurementConsentBannerComponent). Each entry must stay identical to the MEASUREMENT.* entries of
 * public/i18n/<lang>.json; measurement-consent-banner.component.spec.ts fails when one drifts.
 */
export interface MeasurementBannerTexts {
  readonly TITLE: string;
  readonly BANNER_TEXT: string;
  readonly LEARN_MORE: string;
  readonly ACCEPT: string;
  readonly DECLINE: string;
}

export const MEASUREMENT_BANNER_FALLBACK_TEXTS: Readonly<Record<LangCode, MeasurementBannerTexts>> = {
  ar: {
    TITLE: 'اختيارك بشأن القياس',
    BANNER_TEXT: 'هل نحفظ على هذا الجهاز معرّف زائر عشوائيًا ومصدر الرابط الذي وصلت منه؟ نستخدمهما فقط لعدّ مشاهدة الإعلان مرة واحدة ومعرفة الروابط التي تجلب الزوار. لا إعلانات ولا يُرسل شيء إلى أطراف ثالثة، والرفض لا يمنع أي ميزة.',
    LEARN_MORE: 'سياسة الخصوصية، البند 9',
    ACCEPT: 'سماح',
    DECLINE: 'رفض'
  },
  en: {
    TITLE: 'Your choice about measurement',
    BANNER_TEXT: 'May we keep a random visitor ID and the source of the link you came from on this device? We use them only to count listing views once and to see which links bring visitors. No advertising, nothing goes to third parties. Declining blocks nothing.',
    LEARN_MORE: 'Privacy Policy, section 9',
    ACCEPT: 'Allow',
    DECLINE: 'Decline'
  },
  de: {
    TITLE: 'Ihre Wahl zur Reichweitenmessung',
    BANNER_TEXT: 'Dürfen wir auf diesem Gerät eine zufällige Besucherkennung und die Herkunft des Links speichern, über den Sie gekommen sind? Wir nutzen sie nur, um Inseratsaufrufe einmal zu zählen und zu sehen, welche Links Besucher bringen. Keine Werbung, keine Weitergabe an Dritte. Eine Ablehnung schränkt nichts ein.',
    LEARN_MORE: 'Datenschutzerklärung, Abschnitt 9',
    ACCEPT: 'Erlauben',
    DECLINE: 'Ablehnen'
  },
  tr: {
    TITLE: 'Ölçüm konusundaki tercihiniz',
    BANNER_TEXT: 'Bu cihazda rastgele bir ziyaretçi kimliği ve geldiğiniz bağlantının kaynağını saklayabilir miyiz? Bunları yalnızca ilan görüntülemelerini bir kez saymak ve hangi bağlantıların ziyaretçi getirdiğini görmek için kullanırız. Reklam yok, üçüncü taraflara hiçbir şey gitmez. Reddetmek hiçbir özelliği engellemez.',
    LEARN_MORE: 'Gizlilik Politikası, bölüm 9',
    ACCEPT: 'İzin ver',
    DECLINE: 'Reddet'
  }
};
