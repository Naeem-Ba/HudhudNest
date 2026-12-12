// =============================================================
// Pure helpers of the home-cards dashboard (kept apart from the component so each rule can be tested exactly).
// The server is the authority for every rule here (publish needs Arabic, complete text, a link for a button ...);
// the client copy only lets the editor see the problems while typing instead of after pressing "publish".
// =============================================================

import {
  HOME_CARD_LANGUAGES, HomeCardAudience, HomeCardBadge, HomeCardEffectiveStatus, HomeCardIntent, HomeCardLanguage,
  HomeCardTranslation, HomeCardUpsert, HomeSlide
} from '../../../core/models/home-cards.model';

export const TITLE_MAX = 80;
export const DESCRIPTION_MAX = 240;
export const CTA_MAX = 30;
export const IMAGE_MAX_BYTES = 3_000_000;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const LANGUAGE_LABELS: Record<HomeCardLanguage, string> = { ar: 'العربية', en: 'English', de: 'Deutsch', tr: 'Türkçe' };

export const STATUS_LABELS: Record<HomeCardEffectiveStatus, string> = {
  Draft: 'مسودة', Scheduled: 'مجدولة', Published: 'منشورة', Paused: 'موقوفة', Expired: 'منتهية', Archived: 'مؤرشفة'
};

export const AUDIENCE_LABELS: Record<HomeCardAudience, string> = {
  Everyone: 'كل الزوار', SignedIn: 'المسجّلون فقط', Guests: 'الزوار غير المسجّلين فقط',
  Offices: 'المكاتب العقارية فقط', Agents: 'الوكلاء فقط'
};

export const INTENT_LABELS: Record<HomeCardIntent, string> = { Sale: 'باحث عن شراء', Rent: 'باحث عن إيجار', ShortStay: 'باحث عن إقامة قصيرة' };

export const BADGE_LABELS: Record<HomeCardBadge, string> = {
  None: 'بدون شارة', New: 'جديد', Service: 'خدمة', Feature: 'ميزة', Campaign: 'حملة', Offer: 'عرض', Invitation: 'دعوة'
};

export const TIME_ZONES: readonly { id: string; label: string }[] = [
  { id: 'Asia/Damascus', label: 'دمشق' },
  { id: 'Europe/Berlin', label: 'برلين' },
  { id: 'Europe/Istanbul', label: 'إسطنبول' },
  { id: 'Asia/Dubai', label: 'دبي' },
  { id: 'UTC', label: 'UTC' }
];

/** Arabic explanation of a server problem code (`LANGUAGE_INCOMPLETE:en` -> language-aware). */
export function problemMessage(code: string): string {
  const [name, lang] = code.split(':');
  const language = LANGUAGE_LABELS[lang as HomeCardLanguage] ?? lang ?? '';
  switch (name) {
    case 'ARABIC_REQUIRED': return 'النص العربي مطلوب قبل النشر.';
    case 'LANGUAGE_INCOMPLETE': return `نص ${language} غير مكتمل: العنوان والوصف مطلوبان.`;
    case 'CTA_LABEL_MISSING': return `نص الزر ناقص في ${language}.`;
    case 'CTA_REQUIRES_LINK': return 'الزر يحتاج رابطًا.';
    case 'SCHEDULE_END_BEFORE_START': return 'نهاية العرض يجب أن تكون بعد بدايته.';
    case 'SCHEDULE_ALREADY_ENDED': return 'تاريخ النهاية في الماضي.';
    case 'LINK_NOT_ALLOWED': return 'الرابط غير مسموح: مسار داخلي من الموقع (يبدأ بـ /) أو https لموقع مسموح فقط.';
    case 'PRIORITY_INVALID': return 'الأولوية بين 0 و100.';
    case 'AUDIENCE_INVALID': return 'الجمهور غير صالح.';
    case 'BADGE_INVALID': return 'الشارة غير صالحة.';
    case 'INTENT_INVALID': return 'نوع الباحث غير صالح.';
    case 'GOVERNORATES_INVALID': return 'المحافظات المستهدفة غير صالحة.';
    case 'TIMEZONE_INVALID': return 'المنطقة الزمنية غير صالحة.';
    case 'LANGUAGE_INVALID': return 'لغة غير معروفة أو مكررة.';
    case 'TEXT_TOO_LONG': return 'نص أطول من الحد المسموح.';
    case 'LANGUAGE_NOT_ENABLED': return 'هذه اللغة غير مفعّلة في البطاقة.';
    case 'TRANSLATION_NEEDS_ARABIC': return 'الترجمة التلقائية تحتاج نصًا عربيًا مكتملًا (العنوان والوصف).';
    case 'TRANSLATION_UNAVAILABLE': return `الترجمة التلقائية غير مفعّلة على الخادم (${language}): اكتب النص يدويًا أو فعّل مزوّد الترجمة.`;
    case 'TRANSLATION_FAILED': return `تعذّرت الترجمة التلقائية إلى ${language}: أعد المحاولة أو اكتب النص يدويًا.`;
    case 'TRANSLATION_QUOTA': return `استُنفدت حصة الترجمة التلقائية لهذا الشهر (${language}): لم يُرسل شيء للترجمة. اكتب هذه اللغة يدويًا أو أعد المحاولة مع بداية الشهر القادم (بتوقيت UTC).`;
    case 'TRANSLATION_TOO_LONG': return `الترجمة إلى ${language} أطول من المسموح: اختصر النص العربي أو اكتب هذه اللغة يدويًا.`;
    case 'CARD_MUST_BE_ARCHIVED': return 'لا يُحذف إلا ما كان مؤرشفًا: أرشف البطاقة أولًا.';
    default: return 'تعذّر تنفيذ الطلب: راجع الحقول.';
  }
}

/** Every error code in a 422 body (`errorCodes` is a field -> codes map; a plain list is accepted too). */
export function extractErrorCodes(error: unknown): string[] {
  const body = (error as { error?: { errorCodes?: unknown } } | null)?.error;
  const codes = body?.errorCodes;
  const flat = Array.isArray(codes) ? codes : codes && typeof codes === 'object' ? Object.values(codes as Record<string, unknown>).flat() : [];
  return [...new Set(flat.filter((c): c is string => typeof c === 'string' && c !== ''))];
}

/** The same publish rules as the server (HomeCard.PublishProblems), computed from what is in the editor. */
export function completenessProblems(input: {
  translations: readonly HomeCardTranslation[];
  showCta: boolean;
  linkUrl: string | null | undefined;
  startsAtUtc: string | null;
  endsAtUtc: string | null;
  now?: Date;
}): string[] {
  const problems: string[] = [];
  const now = input.now ?? new Date();
  const start = input.startsAtUtc ? Date.parse(input.startsAtUtc) : null;
  const end = input.endsAtUtc ? Date.parse(input.endsAtUtc) : null;

  if (start !== null && end !== null && end <= start) problems.push('SCHEDULE_END_BEFORE_START');
  if (end !== null && end <= now.getTime()) problems.push('SCHEDULE_ALREADY_ENDED');
  if (!input.translations.some(t => t.language === 'ar')) problems.push('ARABIC_REQUIRED');

  for (const t of [...input.translations].sort((a, b) => a.language.localeCompare(b.language))) {
    // A language marked automatic is filled by the server from the Arabic text: the text is not typed here.
    if (t.isAuto && t.language !== 'ar') {
      const arabic = input.translations.find(x => x.language === 'ar');
      if (!arabic || !arabic.title.trim() || !arabic.description.trim()) problems.push('TRANSLATION_NEEDS_ARABIC');
      continue;
    }
    if (!t.title.trim() || !t.description.trim()) problems.push(`LANGUAGE_INCOMPLETE:${t.language}`);
    else if (input.showCta && !(t.ctaLabel ?? '').trim()) problems.push(`CTA_LABEL_MISSING:${t.language}`);
  }

  if (input.showCta && !(input.linkUrl ?? '').trim()) problems.push('CTA_REQUIRES_LINK');
  return problems;
}

/**
 * Client-side copy of HomeCardLink: lets the editor see "not allowed" at once. The server decides (it also knows the
 * allow-listed external hosts, which the client does not), so an https link is reported as "to be checked by the server".
 */
export function linkProblem(raw: string | null | undefined): 'ok' | 'external' | 'invalid' {
  const value = (raw ?? '').trim();
  if (!value) return 'ok';
  // eslint-disable-next-line no-control-regex
  if (value.length > 300 || /[\u0000-\u001f\u007f\\ ]/.test(value)) return 'invalid';
  if (value.startsWith('/')) {
    if (value.startsWith('//') || !/^\/[A-Za-z0-9\-._~%/?=&#+@:,;]*$/.test(value)) return 'invalid';
    const path = value.split(/[?#]/)[0] ?? '';
    if (path.includes('/../') || path.endsWith('/..')) return 'invalid';
    return /^\/(api|admin|auth|assets)(\/|$)/i.test(path) ? 'invalid' : 'ok';
  }
  // The host must end at a path, query, fragment or the end: "https://user@evil.com" (userinfo) is refused.
  return /^https:\/\/[^/@\s?#]+([/?#]|$)/i.test(value) ? 'external' : 'invalid';
}

// ── Time zones: the editor types a wall-clock time in the card's zone; the server stores UTC ──────────────

function zoneOffsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

/** "2026-12-24T09:00" typed in `timeZone` -> the UTC instant as ISO. Empty/invalid input gives null. */
export function zonedLocalToUtcIso(local: string | null | undefined, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec((local ?? '').trim());
  if (!match) return null;
  const [y = 0, mo = 1, d = 1, h = 0, mi = 0] = match.slice(1).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  try {
    // Two passes settle the offset across a daylight-saving change.
    let guess = wall - zoneOffsetMinutes(wall, timeZone) * 60000;
    guess = wall - zoneOffsetMinutes(guess, timeZone) * 60000;
    return new Date(guess).toISOString();
  } catch {
    return null;
  }
}

/** The inverse: a stored UTC instant as "YYYY-MM-DDTHH:mm" wall-clock time in `timeZone` (for the datetime-local input). */
export function utcIsoToZonedLocal(iso: string | null | undefined, timeZone: string): string {
  const ms = iso ? Date.parse(iso.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`) : NaN;
  if (Number.isNaN(ms)) return '';
  try {
    const wall = new Date(ms + zoneOffsetMinutes(ms, timeZone) * 60000);
    return wall.toISOString().slice(0, 16);
  } catch {
    return '';
  }
}

// ── Editor model <-> API ────────────────────────────────────────────────────────────

/** `auto` = the server translates this language from the Arabic text on save (the typed fields are then ignored and shown read-only). */
export interface EditorLanguage { enabled: boolean; auto: boolean; title: string; description: string; ctaLabel: string }

export interface EditorModel {
  priority: number;
  accountAudience: HomeCardAudience;
  badge: HomeCardBadge;
  intents: HomeCardIntent[];
  targetGovernorateIds: number[];
  linkUrl: string;
  showCta: boolean;
  timeZoneId: string;
  startsAtLocal: string;
  endsAtLocal: string;
  languages: Record<HomeCardLanguage, EditorLanguage>;
}

/** Languages other than Arabic start as automatic: the common case is "write Arabic once, translate the rest". */
export function emptyEditorModel(targetLanguages: readonly HomeCardLanguage[] = []): EditorModel {
  const empty = (enabled: boolean, auto: boolean): EditorLanguage => ({ enabled, auto, title: '', description: '', ctaLabel: '' });
  const target = (lang: HomeCardLanguage) => targetLanguages.includes(lang);
  return {
    priority: 50, accountAudience: 'Everyone', badge: 'Offer', intents: [], targetGovernorateIds: [], linkUrl: '', showCta: false,
    timeZoneId: 'Asia/Damascus', startsAtLocal: '', endsAtLocal: '',
    languages: { ar: empty(true, false), en: empty(target('en'), true), de: empty(target('de'), true), tr: empty(target('tr'), true) }
  };
}

export function translationsOf(model: EditorModel): HomeCardTranslation[] {
  return HOME_CARD_LANGUAGES
    .filter(lang => model.languages[lang].enabled)
    .map(lang => {
      const l = model.languages[lang];
      if (lang !== 'ar' && l.auto) return { language: lang, title: '', description: '', ctaLabel: null, isAuto: true };
      return { language: lang, title: l.title.trim(), description: l.description.trim(), ctaLabel: l.ctaLabel.trim() || null, isAuto: false };
    });
}

export function toUpsert(model: EditorModel): HomeCardUpsert {
  return {
    priority: Math.min(100, Math.max(0, Math.round(Number(model.priority) || 0))),
    startsAtUtc: zonedLocalToUtcIso(model.startsAtLocal, model.timeZoneId),
    endsAtUtc: zonedLocalToUtcIso(model.endsAtLocal, model.timeZoneId),
    timeZoneId: model.timeZoneId,
    accountAudience: model.accountAudience,
    intents: [...model.intents],
    targetGovernorateIds: [...model.targetGovernorateIds],
    badge: model.badge,
    linkUrl: model.linkUrl.trim() || null,
    showCta: model.showCta,
    translations: translationsOf(model)
  };
}

/** The card as a visitor would receive it in `language`, built from the editor (so unsaved edits preview live). */
export function previewSlide(model: EditorModel, language: HomeCardLanguage, imageUrl: string | null): HomeSlide | null {
  const l = model.languages[language];
  if (!l?.enabled) return null;
  // An automatic language has no text until the server has translated it (the first save): nothing to preview before that.
  if (language !== 'ar' && l.auto && !l.title.trim()) return null;
  const link = model.linkUrl.trim();
  return {
    kind: 'promo', id: 'preview', reason: 'campaign', property: null,
    promo: {
      id: 'preview', badge: model.badge, imageUrl,
      title: l.title.trim(), description: l.description.trim(),
      ctaLabel: model.showCta ? (l.ctaLabel.trim() || null) : null,
      linkUrl: link || null, linkIsExternal: link.toLowerCase().startsWith('https://'), language
    }
  };
}
