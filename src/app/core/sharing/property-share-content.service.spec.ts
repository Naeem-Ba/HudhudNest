import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { PropertyShareContentService } from './property-share-content.service';
import { Property } from '../models/property.model';
import { environment } from '../../../environments/environment';
import { provideLocationNamesStub } from '../api/location-names.service.testing';

function makeProperty(overrides: Partial<Property> = {}): Property {
  return {
    id: 'p1',
    title: 'شقة رائعة في المزة',
    city: 'دمشق',
    isPublished: true,
    area: 120,
    rooms: 3,
    purchasePrice: 75000,
    currencyCode: 'USD',
    ...overrides
  } as Property;
}

describe('PropertyShareContentService', () => {
  let service: PropertyShareContentService;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()], providers: [provideLocationNamesStub()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ar', {
      COMMON: { area_unit: 'م²', AREA_UNITS: { SquareMeter: 'م²', Dunum: 'دونم' } },
      SHARE: { MSG: {
        VIEW_ON: 'شاهد الإعلان على هدهد نيست:', ROOMS: '{{count}} غرف',
        MODE_SALE: 'للبيع', MODE_RENT: 'للإيجار', MODE_BOTH: 'للبيع أو الإيجار',
        FALLBACK_TITLE_CITY: 'عقار {{mode}} في {{city}}', FALLBACK_TITLE: 'عقار {{mode}}'
      } }
    });
    translate.setTranslation('de', {
      COMMON: { area_unit: 'm²', AREA_UNITS: { SquareMeter: 'm²', Dunum: 'Dunam' } },
      SHARE: { MSG: {
        VIEW_ON: 'Anzeige auf HudhudNest ansehen:', ROOMS: '{{count}} Zimmer',
        MODE_SALE: 'zu verkaufen', MODE_RENT: 'zu vermieten', MODE_BOTH: 'zu verkaufen oder zu vermieten',
        FALLBACK_TITLE_CITY: 'Immobilie {{mode}} in {{city}}', FALLBACK_TITLE: 'Immobilie {{mode}}'
      } }
    });
    translate.use('ar');
    service = TestBed.inject(PropertyShareContentService);
    (environment as { siteUrl: string }).siteUrl = 'https://hudhudnest.com';
  });

  it('names the place in the visitor language, not in the language the owner typed it in', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [provideLocationNamesStub({ 'دمشق': 'Damaskus', 'المزة': 'Mezzeh' })]
    });
    const localized = TestBed.inject(PropertyShareContentService);
    const preview = localized.buildPreview(makeProperty({ region: 'المزة' }));
    expect(preview.location).toContain('Damaskus');
    expect(preview.location).toContain('Mezzeh');
    expect(preview.location).not.toContain('دمشق');
  });

  it('returns null when the property is not shareable', () => {
    expect(service.build(makeProperty({ isPublished: false }))).toBeNull();
  });

  it('returns null for null/undefined input', () => {
    expect(service.build(null)).toBeNull();
  });

  it('uses the property title verbatim when present', () => {
    const content = service.build(makeProperty())!;
    expect(content.title).toBe('شقة رائعة في المزة');
  });

  it('synthesizes a title when the property title is blank', () => {
    const content = service.build(makeProperty({ title: '  ' }))!;
    expect(content.title.length).toBeGreaterThan(0);
    expect(content.title).toContain('دمشق');
  });

  it('writes the message in the UI language of the sender, not always in Arabic', () => {
    const translate = TestBed.inject(TranslateService);

    expect(service.build(makeProperty())!.text).toContain('شاهد الإعلان على هدهد نيست:');
    expect(service.build(makeProperty())!.text).toContain('3 غرف');

    translate.use('de');
    const german = service.build(makeProperty())!;
    expect(german.text).toContain('Anzeige auf HudhudNest ansehen:');
    expect(german.text).toContain('3 Zimmer');
    expect(german.text).not.toContain('شاهد');
  });

  it('includes the canonical URL in the share text', () => {
    const content = service.build(makeProperty())!;
    expect(content.text).toContain('https://hudhudnest.com/properties/p1');
    expect(content.url).toBe('https://hudhudnest.com/properties/p1');
  });

  it('includes area, rooms, price and city facts in the summary/description', () => {
    const description = service.buildMetaDescription(makeProperty());
    expect(description).toContain('120');
    expect(description).toContain('3');
    expect(description).toContain('دمشق');
  });

  it('names the unit the owner chose instead of square metres', () => {
    const dunum = service.buildMetaDescription(makeProperty({ area: 150, areaUnit: 'Dunum' }));
    expect(dunum).toContain('150 دونم');
    expect(dunum).not.toContain('م²');
    expect(service.buildMetaDescription(makeProperty({ area: 150, areaUnit: 'SquareMeter' }))).toContain('150 م²');
  });

  it('treats a record without a stored unit as square metres (older listings)', () => {
    expect(service.buildMetaDescription(makeProperty({ area: 150, areaUnit: undefined }))).toContain('150 م²');
  });

  it('caps the meta description length instead of producing an unbounded string', () => {
    const longCity = 'مدينة-'.repeat(60);
    const description = service.buildMetaDescription(makeProperty({ city: longCity }));

    expect(description.length).toBeLessThanOrEqual(160);
  });

  it('uses the given urlOverride (UTM-attributed URL) instead of the canonical URL when provided', () => {
    const attributedUrl = 'https://hudhudnest.com/properties/p1?utm_source=facebook&utm_medium=social';
    const content = service.build(makeProperty(), attributedUrl)!;

    expect(content.url).toBe(attributedUrl);
    expect(content.text).toContain(attributedUrl);
  });

  it('falls back to the title as the description when there are no structured facts at all', () => {
    const bare = makeProperty({
      area: undefined,
      rooms: undefined,
      purchasePrice: undefined,
      coldRent: undefined,
      warmRent: undefined,
      city: ''
    });

    const description = service.buildMetaDescription(bare);
    expect(description).toBe(bare.title);
  });
});
