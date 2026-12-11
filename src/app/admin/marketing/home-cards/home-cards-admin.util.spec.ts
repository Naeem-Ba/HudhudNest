import { HomeCardTranslation } from '../../../core/models/home-cards.model';
import {
  AUDIENCE_LABELS, completenessProblems, emptyEditorModel, extractErrorCodes, linkProblem, previewSlide, problemMessage, toUpsert, translationsOf,
  utcIsoToZonedLocal, zonedLocalToUtcIso
} from './home-cards-admin.util';

const ar = (extra: Partial<HomeCardTranslation> = {}): HomeCardTranslation => ({ language: 'ar', title: 'عنوان', description: 'وصف', ctaLabel: null, ...extra });
const NOW = new Date('2026-12-10T00:00:00Z');

describe('home-cards admin util', () => {
  describe('time zones', () => {
    it('converts a Damascus wall-clock time to UTC (permanent UTC+3 since 2022)', () => {
      expect(zonedLocalToUtcIso('2026-12-24T09:00', 'Asia/Damascus')).toBe('2026-12-24T06:00:00.000Z');
      expect(zonedLocalToUtcIso('2026-07-01T09:00', 'Asia/Damascus')).toBe('2026-07-01T06:00:00.000Z');
      expect(zonedLocalToUtcIso('2026-12-24T09:00', 'Europe/Berlin')).toBe('2026-12-24T08:00:00.000Z');
      expect(zonedLocalToUtcIso('2026-07-01T09:00', 'Europe/Berlin')).toBe('2026-07-01T07:00:00.000Z');
    });

    it('handles Berlin across the daylight-saving change', () => {
      expect(zonedLocalToUtcIso('2026-03-28T12:00', 'Europe/Berlin')).toBe('2026-03-28T11:00:00.000Z');
      expect(zonedLocalToUtcIso('2026-03-30T12:00', 'Europe/Berlin')).toBe('2026-03-30T10:00:00.000Z');
    });

    it('round-trips local -> UTC -> local in every offered zone', () => {
      for (const zone of ['Asia/Damascus', 'Europe/Berlin', 'Europe/Istanbul', 'Asia/Dubai', 'UTC']) {
        const iso = zonedLocalToUtcIso('2026-12-24T09:30', zone);
        expect(utcIsoToZonedLocal(iso, zone)).withContext(zone).toBe('2026-12-24T09:30');
      }
    });

    it('returns null / empty for empty or malformed input instead of throwing', () => {
      expect(zonedLocalToUtcIso('', 'UTC')).toBeNull();
      expect(zonedLocalToUtcIso('tomorrow', 'UTC')).toBeNull();
      expect(zonedLocalToUtcIso('2026-12-24T09:00', 'Not/AZone')).toBeNull();
      expect(utcIsoToZonedLocal(null, 'UTC')).toBe('');
      expect(utcIsoToZonedLocal('garbage', 'UTC')).toBe('');
    });

    it('reads a server timestamp without a zone suffix as UTC', () => {
      expect(utcIsoToZonedLocal('2026-12-24T07:00:00', 'Asia/Damascus')).toBe('2026-12-24T10:00');
    });
  });

  describe('completenessProblems (same rules as the server)', () => {
    const base = { showCta: false, linkUrl: null, startsAtUtc: null, endsAtUtc: null, now: NOW };

    it('is clean for a complete Arabic card', () => {
      expect(completenessProblems({ ...base, translations: [ar()] })).toEqual([]);
    });

    it('requires Arabic', () => {
      expect(completenessProblems({ ...base, translations: [ar({ language: 'en' })] })).toContain('ARABIC_REQUIRED');
    });

    it('flags an incomplete language by code', () => {
      const result = completenessProblems({ ...base, translations: [ar(), ar({ language: 'de', description: '  ' })] });
      expect(result).toEqual(['LANGUAGE_INCOMPLETE:de']);
    });

    it('a button needs a link and a label in every enabled language', () => {
      const result = completenessProblems({ ...base, showCta: true, translations: [ar({ ctaLabel: 'افتح' }), ar({ language: 'en' })] });
      expect(result).toContain('CTA_REQUIRES_LINK');
      expect(result).toContain('CTA_LABEL_MISSING:en');
      expect(result).not.toContain('CTA_LABEL_MISSING:ar');
    });

    it('rejects an end before the start and an end in the past', () => {
      expect(completenessProblems({ ...base, translations: [ar()], startsAtUtc: '2026-12-20T00:00:00Z', endsAtUtc: '2026-12-15T00:00:00Z' }))
        .toContain('SCHEDULE_END_BEFORE_START');
      expect(completenessProblems({ ...base, translations: [ar()], endsAtUtc: '2026-12-01T00:00:00Z' })).toContain('SCHEDULE_ALREADY_ENDED');
    });
  });

  describe('linkProblem', () => {
    it('accepts empty and safe internal paths', () => {
      for (const v of ['', null, undefined, '/', '/search?type=rent#top', '/properties/123']) expect(linkProblem(v)).withContext(String(v)).toBe('ok');
    });

    it('flags https links for the server to decide', () => {
      expect(linkProblem('https://example.com/offer')).toBe('external');
    });

    it('rejects every unsafe shape', () => {
      const bad = [
        'javascript:alert(1)', 'data:text/html,x', 'http://example.com', '//evil.com', '/\\evil.com', '/a b', '/../etc',
        '/x/../y', '/api/users', '/admin', '/auth/login', 'https://user@evil.com', 'ftp://x', 'search', `/${'a'.repeat(400)}`
      ];
      for (const v of bad) expect(linkProblem(v)).withContext(v).toBe('invalid');
    });
  });

  describe('server errors', () => {
    it('collects every code from a 422 body and removes duplicates', () => {
      const err = { error: { errorCodes: { publish: ['ARABIC_REQUIRED', 'CTA_REQUIRES_LINK'], translations: ['ARABIC_REQUIRED'] } } };
      expect(extractErrorCodes(err)).toEqual(['ARABIC_REQUIRED', 'CTA_REQUIRES_LINK']);
    });

    it('accepts a plain list and ignores bodies without codes', () => {
      expect(extractErrorCodes({ error: { errorCodes: ['A', 'B'] } })).toEqual(['A', 'B']);
      expect(extractErrorCodes({ error: {} })).toEqual([]);
      expect(extractErrorCodes(null)).toEqual([]);
    });

    it('explains codes in Arabic, language-aware, and never shows a raw code', () => {
      expect(problemMessage('ARABIC_REQUIRED')).toContain('العربي');
      expect(problemMessage('LANGUAGE_INCOMPLETE:de')).toContain('Deutsch');
      expect(problemMessage('CTA_LABEL_MISSING:tr')).toContain('Türkçe');
      expect(problemMessage('SOMETHING_NEW')).not.toContain('SOMETHING_NEW');
    });
  });

  describe('editor model <-> API', () => {
    it('starts with Arabic enabled and nothing else', () => {
      const m = emptyEditorModel();
      expect(translationsOf(m).map(t => t.language)).toEqual(['ar']);
    });

    it('sends only enabled languages, trimmed, with an empty button label as null', () => {
      const m = emptyEditorModel();
      m.languages.ar = { enabled: true, auto: false, title: '  مرحبا ', description: ' نص ', ctaLabel: '  ' };
      m.languages.en = { enabled: true, auto: false, title: 'Hi', description: 'Text', ctaLabel: 'Go' };
      m.languages.de = { enabled: false, auto: false, title: 'ignored', description: 'ignored', ctaLabel: 'ignored' };
      expect(translationsOf(m)).toEqual([
        { language: 'ar', title: 'مرحبا', description: 'نص', ctaLabel: null, isAuto: false },
        { language: 'en', title: 'Hi', description: 'Text', ctaLabel: 'Go', isAuto: false }
      ]);
    });

    it('builds the upsert body: clamps priority, converts the schedule to UTC, trims the link', () => {
      const m = emptyEditorModel();
      m.priority = 250;
      m.timeZoneId = 'Asia/Damascus';
      m.startsAtLocal = '2026-12-24T09:00';
      m.linkUrl = ' /search ';
      const body = toUpsert(m);
      expect(body.priority).toBe(100);
      expect(body.startsAtUtc).toBe('2026-12-24T06:00:00.000Z');
      expect(body.endsAtUtc).toBeNull();
      expect(body.linkUrl).toBe('/search');
      expect(toUpsert({ ...m, priority: -5 }).priority).toBe(0);
    });

    it('previews exactly what a visitor would get, per language, and nothing for a disabled language', () => {
      const m = emptyEditorModel();
      m.languages.ar = { enabled: true, auto: false, title: 'عرض', description: 'وصف', ctaLabel: 'افتح' };
      m.showCta = true;
      m.linkUrl = 'https://example.com';
      const slide = previewSlide(m, 'ar', '/img.png')!;
      expect(slide.kind).toBe('promo');
      expect(slide.promo).toEqual(jasmine.objectContaining({ title: 'عرض', ctaLabel: 'افتح', linkIsExternal: true, imageUrl: '/img.png', language: 'ar' }));
      expect(previewSlide(m, 'de', null)).toBeNull();
      expect(previewSlide({ ...m, showCta: false }, 'ar', null)!.promo!.ctaLabel).toBeNull();
    });
  });

  describe('audiences and automatic translation', () => {
    it('labels the office-only and agent-only audiences', () => {
      expect(AUDIENCE_LABELS.Offices).toContain('المكاتب');
      expect(AUDIENCE_LABELS.Agents).toContain('الوكلاء');
    });

    it('starts other languages as automatic, enabled only when remembered as target languages', () => {
      const none = emptyEditorModel();
      expect(none.languages.en).toEqual(jasmine.objectContaining({ enabled: false, auto: true }));
      expect(none.languages.ar.auto).toBeFalse();
      const remembered = emptyEditorModel(['en', 'tr']);
      expect(translationsOf(remembered).map(t => t.language)).toEqual(['ar', 'en', 'tr']);
      expect(remembered.languages.de.enabled).toBeFalse();
    });

    it('asks the server to translate an automatic language and sends no text for it', () => {
      const m = emptyEditorModel(['en']);
      m.languages.ar = { ...m.languages.ar, title: 'عرض', description: 'وصف' };
      m.languages.en = { ...m.languages.en, title: 'stale', description: 'stale' };
      expect(translationsOf(m)).toEqual([
        { language: 'ar', title: 'عرض', description: 'وصف', ctaLabel: null, isAuto: false },
        { language: 'en', title: '', description: '', ctaLabel: null, isAuto: true }
      ]);
    });

    it('Arabic can never be automatic', () => {
      const m = emptyEditorModel();
      m.languages.ar.auto = true;
      expect(translationsOf(m)[0].isAuto).toBeFalse();
    });

    it('an automatic language only needs complete Arabic, not its own text or button label', () => {
      const ar = { language: 'ar', title: 'عرض', description: 'وصف', ctaLabel: 'افتح' };
      const en = { language: 'en', title: '', description: '', ctaLabel: null, isAuto: true };
      const base: Parameters<typeof completenessProblems>[0] = { translations: [ar, en], showCta: true, linkUrl: '/search', startsAtUtc: null, endsAtUtc: null, now: NOW };
      expect(completenessProblems(base)).toEqual([]);
      const noArabic = { ...base, translations: [{ ...ar, title: '' }, en] };
      expect(completenessProblems(noArabic)).toContain('TRANSLATION_NEEDS_ARABIC');
      const manual = { ...base, translations: [ar, { ...en, isAuto: false }] };
      expect(completenessProblems(manual)).toContain('LANGUAGE_INCOMPLETE:en');
    });

    it('shows nothing to preview for an automatic language until it has been translated', () => {
      const m = emptyEditorModel(['en']);
      m.languages.ar = { ...m.languages.ar, title: 'عرض', description: 'وصف' };
      expect(previewSlide(m, 'en', null)).toBeNull();
      m.languages.en = { ...m.languages.en, title: 'Offer', description: 'Text' };
      expect(previewSlide(m, 'en', null)!.promo!.title).toBe('Offer');
    });

    it('explains the translation errors in Arabic with the language name', () => {
      expect(problemMessage('TRANSLATION_UNAVAILABLE:en')).toContain('English');
      expect(problemMessage('TRANSLATION_FAILED:de')).toContain('Deutsch');
      expect(problemMessage('TRANSLATION_TOO_LONG:tr')).toContain('Türkçe');
      expect(problemMessage('TRANSLATION_NEEDS_ARABIC')).toContain('عربيًا');
    });

    it('explains an exhausted monthly translation budget, naming the language, instead of the generic message', () => {
      const generic = problemMessage('SOMETHING_UNKNOWN');
      const quota = problemMessage('TRANSLATION_QUOTA:de');
      expect(quota).not.toBe(generic);
      expect(quota).toContain('Deutsch');
      expect(quota).toContain('حصة');
    });
  });
});
