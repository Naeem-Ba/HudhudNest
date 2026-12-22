// =====================================================================
// Sharing a short stay reuses the whole share stack (URL service, UTM service, content builder,
// providers, share sheet). These tests pin the places where a short stay must differ from a
// sale/rent listing: its own /short-stay/:id link (never /properties/...), its own text, its own
// UTM campaign, no property share-event tracking, and the same "not shareable" rules.
// =====================================================================
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';

import { environment } from '../../../environments/environment';
import { provideLocationNamesStub } from '../api/location-names.service.testing';
import { Property } from '../models/property.model';
import { CopyLinkProvider } from './providers/copy-link.provider';
import { NativeShareProvider } from './providers/native-share.provider';
import { PropertyShareContentService } from './property-share-content.service';
import { PropertyShareTrackingService } from './property-share-tracking.service';
import { PropertyShareUrlService } from './property-share-url.service';
import { SharePlatform, ShortStayShareSubject, isShortStaySubject, toShortStayShareSubject } from './share.model';
import { SocialShareService } from './social-share.service';
import { UtmAttributionService } from './utm-attribution.service';

function stay(overrides: Partial<ShortStayShareSubject> = {}): ShortStayShareSubject {
  return {
    kind: 'short-stay', id: 'stay-1', title: 'شاليه على البحر', city: 'طرطوس', governorateId: null,
    fromPricePerNight: 55, currencyCode: 'USD', capacity: 4, bedrooms: 2, mainImageUrl: 'https://img.test/s.jpg',
    isPublished: true, ...overrides
  };
}

describe('Short-stay sharing', () => {
  let tracking: jasmine.SpyObj<PropertyShareTrackingService>;

  beforeEach(() => {
    tracking = jasmine.createSpyObj('PropertyShareTrackingService', ['recordSuccess']);
    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [provideLocationNamesStub(), { provide: PropertyShareTrackingService, useValue: tracking }]
    });
    (environment as { siteUrl: string }).siteUrl = 'https://hudhudnest.com';
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true, writable: true });
  });

  afterEach(() => {
    delete (navigator as unknown as { share?: unknown }).share;
  });

  describe('subject', () => {
    it('is recognised by its kind, and a property is not one', () => {
      expect(isShortStaySubject(stay())).toBeTrue();
      expect(isShortStaySubject({ id: 'p1', title: 'x' } as Property)).toBeFalse();
      expect(isShortStaySubject(null)).toBeFalse();
    });

    it('is built from a card summary and from the full detail record (price from the cheapest active room type)', () => {
      const fromCard = toShortStayShareSubject({ id: 's', title: 't', fromPricePerNight: 40, currencyCode: 'USD', mainPhotoUrl: 'a.jpg', capacity: 2, bedrooms: 1 });
      expect(fromCard.fromPricePerNight).toBe(40);
      expect(fromCard.mainImageUrl).toBe('a.jpg');

      const fromDetail = toShortStayShareSubject({
        id: 's', title: 't', currencyCode: 'EUR', photoUrls: ['p0.jpg', 'p1.jpg'],
        roomTypes: [{ basePricePerNight: 90, isActive: true }, { basePricePerNight: 30, isActive: false }, { basePricePerNight: 60, isActive: true }]
      });
      expect(fromDetail.fromPricePerNight).toBe(60);
      expect(fromDetail.mainImageUrl).toBe('p0.jpg');
    });
  });

  describe('URL', () => {
    it('is the short-stay page — never the property page', () => {
      const url = TestBed.inject(PropertyShareUrlService).getPropertyPublicUrl(stay());

      expect(url).toBe('https://hudhudnest.com/short-stay/stay-1');
      expect(url).not.toContain('/properties/');
    });

    it('is not shareable when unpublished, taken down or without an id; a property keeps /properties/', () => {
      const urls = TestBed.inject(PropertyShareUrlService);

      expect(urls.getPropertyPublicUrl(stay({ isPublished: false }))).toBeNull();
      expect(urls.getPropertyPublicUrl(stay({ isTakenDown: true }))).toBeNull();
      expect(urls.getPropertyPublicUrl(stay({ id: '' }))).toBeNull();
      expect(urls.getPropertyPublicUrl({ id: 'p1', title: 't', isPublished: true } as Property)).toBe('https://hudhudnest.com/properties/p1');
    });
  });

  describe('UTM attribution', () => {
    it('uses its own campaign and content, on the short-stay path, with every other parameter intact', () => {
      const utm = TestBed.inject(UtmAttributionService);

      const url = new URL(utm.buildAttributedPropertyUrl({ property: stay(), source: 'whatsapp' })!);

      expect(url.pathname).toBe('/short-stay/stay-1');
      expect(url.searchParams.get('utm_source')).toBe('whatsapp');
      expect(url.searchParams.get('utm_campaign')).toBe('short_stay_share');
      expect(url.searchParams.get('utm_content')).toBe('short_stay_stay-1');
    });
  });

  describe('message', () => {
    it('carries the short-stay link plus the nightly price, guests, bedrooms and place', () => {
      const content = TestBed.inject(PropertyShareContentService).build(stay())!;

      expect(content.title).toBe('شاليه على البحر');
      expect(content.url).toBe('https://hudhudnest.com/short-stay/stay-1');
      expect(content.text).toContain(content.url);
      expect(content.text).toContain('SHARE.MSG.VIEW_ON');
      // The translate pipe is empty in this test module, so the keys themselves show where each fact is placed.
      expect(content.text).toContain('SHARE.MSG.PER_NIGHT');
      expect(content.text).toContain('SHARE.MSG.GUESTS');
      expect(content.text).toContain('SHARE.MSG.BEDROOMS');
    });

    it('falls back to a short-stay title (not the property one) when the title is blank', () => {
      const content = TestBed.inject(PropertyShareContentService).build(stay({ title: '  ', city: null }))!;

      expect(content.title).toBe('SHARE.MSG.FALLBACK_SHORT_STAY');
    });

    it('previews title, nightly price, place and the photo; no owner data exists to leak', () => {
      const preview = TestBed.inject(PropertyShareContentService).buildPreview(stay());

      expect(preview.title).toBe('شاليه على البحر');
      expect(preview.price).toContain('SHARE.MSG.PER_NIGHT');
      expect(preview.location).toBe('طرطوس');
      expect(preview.imageUrl).toBe('https://img.test/s.jpg');
    });
  });

  describe('SocialShareService', () => {
    it('offers the same channels as for a property, and none for an unpublished short stay', () => {
      const service = TestBed.inject(SocialShareService);

      const platforms = service.getAvailableProviders(stay()).map(p => p.platform);
      expect(platforms).toContain(SharePlatform.WhatsApp);
      expect(platforms).toContain(SharePlatform.CopyLink);
      expect(service.getAvailableProviders(stay({ isPublished: false }))).toEqual([]);
      expect(service.canShare(stay({ isTakenDown: true }))).toBeFalse();
    });

    it('copy link field and the copied text are the attributed short-stay URL', async () => {
      const service = TestBed.inject(SocialShareService);
      const writeText = jasmine.createSpy('writeText').and.resolveTo(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

      const shown = service.getCopyLinkUrl(stay())!;
      const result = await service.shareVia(stay(), TestBed.inject(CopyLinkProvider));

      expect(new URL(shown).pathname).toBe('/short-stay/stay-1');
      expect(result.success).toBeTrue();
      expect(new URL(writeText.calls.mostRecent().args[0]).pathname).toBe('/short-stay/stay-1');
    });

    it('falls back to execCommand when the Clipboard API is missing', async () => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      const exec = spyOn(document, 'execCommand').and.returnValue(true);

      const result = await TestBed.inject(SocialShareService).shareVia(stay(), TestBed.inject(CopyLinkProvider));

      expect(result.success).toBeTrue();
      expect(exec).toHaveBeenCalledWith('copy');
    });

    it('hands the native share sheet the short-stay URL (Web Share API)', async () => {
      const shareSpy = jasmine.createSpy('share').and.resolveTo(undefined);
      Object.defineProperty(navigator, 'share', { value: shareSpy, configurable: true, writable: true });

      const result = await TestBed.inject(SocialShareService).shareVia(stay(), TestBed.inject(NativeShareProvider));

      expect(result.success).toBeTrue();
      const sent = shareSpy.calls.mostRecent().args[0] as { url: string; text: string };
      expect(new URL(sent.url).pathname).toBe('/short-stay/stay-1');
      expect(sent.text).toContain('/short-stay/stay-1');
    });

    it('does not post a property share event for a short stay (no such endpoint), but still does for a property', async () => {
      const service = TestBed.inject(SocialShareService);
      const copy = TestBed.inject(CopyLinkProvider);
      spyOn(copy, 'share').and.resolveTo({ success: true, platform: SharePlatform.CopyLink });

      await service.shareVia(stay(), copy);
      expect(tracking.recordSuccess).not.toHaveBeenCalled();

      await service.shareVia({ id: 'p1', title: 't', isPublished: true } as Property, copy);
      expect(tracking.recordSuccess).toHaveBeenCalledTimes(1);
    });

    it('refuses an unshareable short stay without calling the provider', async () => {
      const copy = TestBed.inject(CopyLinkProvider);
      const shareSpy = spyOn(copy, 'share');

      const result = await TestBed.inject(SocialShareService).shareVia(stay({ isPublished: false }), copy);

      expect(result.errorCode).toBe('NOT_SHAREABLE');
      expect(shareSpy).not.toHaveBeenCalled();
    });
  });
});
