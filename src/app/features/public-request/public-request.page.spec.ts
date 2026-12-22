import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService, TranslationObject } from '@ngx-translate/core';
import { Observable, Subject, of, throwError } from 'rxjs';

import { LookupsApiService } from '../../core/api/lookups-api.service';
import { PropertyApiService } from '../../core/api/property-api.service';
import { PublicLeadsService } from '../../core/api/public-leads.service';
import { PublicLeadResult, SubmitPublicLeadBody } from '../../core/models/public-lead.model';
import { PageMetaService } from '../../core/services/page-meta.service';
import { PRIVACY_POLICY_VERSION } from '../../core/models/consent-versions';
import { PublicRequestPage } from './public-request.page';
import de from '../../../../public/i18n/de.json';
import tr from '../../../../public/i18n/tr.json';

const PROPERTY_ID = '0b1f3a7e-5c1d-4b0a-9a55-7f3d5c2a1e10';

describe('PublicRequestPage (buy/rent request without an account)', () => {
  let submit: jasmine.Spy<(b: SubmitPublicLeadBody) => Observable<PublicLeadResult>>;

  async function create(query: Record<string, string> = {}, property: Record<string, unknown> = {}): Promise<ComponentFixture<PublicRequestPage>> {
    await TestBed.configureTestingModule({
      imports: [PublicRequestPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        { provide: PublicLeadsService, useValue: { submit } },
        {
          provide: LookupsApiService,
          useValue: {
            getGovernorates: () => of([{ id: 1, nameAr: 'دمشق', nameEn: 'Damascus' }, { id: 2, nameAr: 'حلب', nameEn: 'Aleppo' }]),
            getDistricts: () => of([{ id: 11, nameAr: 'المزة', nameEn: 'Mezzeh', parentId: 1 }]),
            getPropertyTypeCatalog: () => of([{ id: 5, code: 'apartment', nameAr: 'شقة', nameEn: 'Apartment', category: 'residential' }]),
            getCurrencies: () => of([{ code: 'SYP', nameAr: '', nameEn: '', symbol: '', decimalPlaces: 0, exchangeRateToUsd: 1, rateUpdatedAt: '', isBase: false }, { code: 'USD', nameAr: '', nameEn: '', symbol: '$', decimalPlaces: 2, exchangeRateToUsd: 1, rateUpdatedAt: '', isBase: true }])
          }
        },
        { provide: PropertyApiService, useValue: { getProperty: () => of({ id: PROPERTY_ID, title: 'Sunny flat', ...property }) } },
        { provide: PageMetaService, useValue: { noindex: () => undefined } }
      ]
    }).compileComponents();
    const fixture = TestBed.createComponent(PublicRequestPage);
    fixture.detectChanges();
    return fixture;
  }

  const q = <T extends HTMLElement>(f: ComponentFixture<unknown>, sel: string) => (f.nativeElement as HTMLElement).querySelector<T>(sel);

  function fillValid(page: PublicRequestPage): void {
    page.form.patchValue({ fullName: 'Rana Test', phone: '0944 123 456', governorateId: 1, privacyConsent: true });
  }

  beforeEach(() => {
    submit = jasmine.createSpy('submit').and.returnValue(of({ referenceCode: 'HN-ABCD2345', duplicate: false }));
  });

  it('renders for an anonymous visitor with a buy request selected by default', async () => {
    const f = await create();
    expect(q(f, '[data-testid="public-request-page"]')).not.toBeNull();
    expect(f.componentInstance.kind()).toBe('Buy');
    expect(q(f, '[data-testid="request-form"]')).not.toBeNull();
  });

  it('opens as a rent request for ?kind=rent and then asks for people and months', async () => {
    const f = await create({ kind: 'rent' });
    expect(f.componentInstance.kind()).toBe('Rent');
    expect(q(f, '#lead-persons')).not.toBeNull();
    expect(q(f, '#lead-months')).not.toBeNull();
  });

  it('does not ask for people and months when buying', async () => {
    const f = await create();
    expect(q(f, '#lead-persons')).toBeNull();
  });

  it('does not send an incomplete form and says what is missing', async () => {
    const f = await create();
    f.componentInstance.submit();
    f.detectChanges();
    expect(submit).not.toHaveBeenCalled();
    expect(f.nativeElement.textContent).toContain('PUBLIC_REQUEST.ERR.NAME');
    expect(f.nativeElement.textContent).toContain('PUBLIC_REQUEST.ERR.PHONE');
    expect(f.nativeElement.textContent).toContain('PUBLIC_REQUEST.ERR.CONSENT');
  });

  it('requires the privacy consent but never the marketing consent', async () => {
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.form.patchValue({ privacyConsent: false });
    f.componentInstance.submit();
    expect(submit).not.toHaveBeenCalled();
    f.componentInstance.form.patchValue({ privacyConsent: true, marketingConsent: false });
    f.componentInstance.submit();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.calls.mostRecent().args[0].marketingConsent).toBeFalse();
  });

  it('rejects a phone number that is not a number and a budget range that is backwards', async () => {
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.form.patchValue({ phone: 'abc' });
    f.componentInstance.submit();
    expect(submit).not.toHaveBeenCalled();
    f.componentInstance.form.patchValue({ phone: '944123456', budgetMin: 900, budgetMax: 100, currencyCode: 'USD' });
    f.componentInstance.submit();
    expect(submit).not.toHaveBeenCalled();
  });

  it('asks for a currency when a budget is given', async () => {
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.form.patchValue({ budgetMax: 50000, currencyCode: '' });
    f.componentInstance.submit();
    expect(submit).not.toHaveBeenCalled();
  });

  it('builds the body the API expects: digits as typed, country code apart, honeypot and fill time included', async () => {
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.form.patchValue({ email: ' a@b.co ', details: ' two rooms ', preferredContact: 'WhatsApp', contactTime: 'Evening' });
    f.componentInstance.submit();
    const body = submit.calls.mostRecent().args[0];
    expect(body).toEqual(jasmine.objectContaining({
      kind: 'Buy', fullName: 'Rana Test', phoneCountryCode: '+963', phone: '0944 123 456', preferredContact: 'WhatsApp', email: 'a@b.co',
      contactTime: 'Evening', governorateId: 1, details: 'two rooms', privacyConsent: true, website: ''
    }));
    // The version of the privacy policy on screen travels with the request as consent evidence.
    expect(body.policyVersion).toBe(PRIVACY_POLICY_VERSION);
    expect(body.idempotencyKey.length).toBeGreaterThanOrEqual(16);
    expect(body.fillMilliseconds).toBeGreaterThanOrEqual(0);
    expect(body.personsCount).toBeUndefined();
  });

  it('sends people and months only for a rent request', async () => {
    const f = await create({ kind: 'rent' });
    fillValid(f.componentInstance);
    f.componentInstance.form.patchValue({ personsCount: 3, rentMonths: 12 });
    f.componentInstance.submit();
    expect(submit.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ kind: 'Rent', personsCount: 3, rentMonths: 12 }));
  });

  it('shows the reference number after success', async () => {
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    f.detectChanges();
    expect(q(f, '[data-testid="request-reference"]')?.textContent).toContain('HN-ABCD2345');
    expect(q(f, '[data-testid="request-form"]')).toBeNull();
  });

  it('cannot create a second request by double click while the first is in flight', async () => {
    const pending = new Subject<PublicLeadResult>();
    submit.and.returnValue(pending);
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    f.componentInstance.submit();
    f.detectChanges();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(q<HTMLButtonElement>(f, '[data-testid="request-submit"]')?.disabled).toBeTrue();
    pending.next({ referenceCode: 'HN-ZZZZ2222', duplicate: false });
    pending.complete();
    f.componentInstance.submit();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed and reuses the same idempotency key when the send fails and is retried', async () => {
    submit.and.returnValues(
      throwError(() => new HttpErrorResponse({ status: 503 })),
      of({ referenceCode: 'HN-RETRY222', duplicate: false })
    );
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    f.detectChanges();
    expect(f.componentInstance.submitted()).toBeFalse();
    expect(f.componentInstance.form.controls.fullName.value).toBe('Rana Test');
    expect(q(f, '[data-testid="request-error"]')).not.toBeNull();
    f.componentInstance.submit();
    const [first, second] = submit.calls.allArgs().map(a => a[0].idempotencyKey);
    expect(first).toBe(second);
    expect(f.componentInstance.reference()).toBe('HN-RETRY222');
  });

  it('shows a duplicate answer as already registered', async () => {
    submit.and.returnValue(of({ referenceCode: 'HN-ABCD2345', duplicate: true }));
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('PUBLIC_REQUEST.SUCCESS_DUPLICATE');
  });

  it('shows the one-time tracking code with a warning, and never writes it to storage or the URL', async () => {
    submit.and.returnValue(of({ referenceCode: 'HN-ABCD2345', duplicate: false, trackingCode: 'ABCD-EFGH-JKLM-NPQR' }));
    const f = await create();
    fillValid(f.componentInstance);
    const before = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    f.componentInstance.submit();
    f.detectChanges();
    expect(q(f, '[data-testid="request-tracking-code"]')?.textContent).toContain('ABCD-EFGH-JKLM-NPQR');
    expect(q(f, '[data-testid="request-tracking-warning"]')).not.toBeNull();
    expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).toBe(before);
    // The link to the tracking page carries the reference only.
    const link = q<HTMLAnchorElement>(f, '[data-testid="request-track-link"]')!;
    expect(link.getAttribute('href')).toContain('ref=HN-ABCD2345');
    expect(link.getAttribute('href')).not.toContain('ABCD-EFGH');
    // It explains what the reference and the code are for.
    expect(q(f, '[data-testid="request-ref-help"]')).not.toBeNull();
    expect(q(f, '[data-testid="request-code-help"]')).not.toBeNull();
  });

  it('when no code was issued, says so plainly and offers no tracking link that would ask for a code the visitor never had', async () => {
    submit.and.returnValue(of({ referenceCode: 'HN-ABCD2345', duplicate: false, trackingCode: null }));
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    f.detectChanges();
    expect(q(f, '[data-testid="request-reference"]')?.textContent).toContain('HN-ABCD2345');
    expect(q(f, '[data-testid="request-no-code"]')).not.toBeNull();
    expect(q(f, '[data-testid="request-track-link"]')).toBeNull();
  });

  it('says the code cannot be shown again for a repeated form, and shows no code when the server issued none', async () => {
    submit.and.returnValue(of({ referenceCode: 'HN-ABCD2345', duplicate: true, trackingCode: null }));
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    f.detectChanges();
    expect(q(f, '[data-testid="request-tracking-dup"]')).not.toBeNull();
    expect(q(f, '[data-testid="request-tracking-code"]')).toBeNull();
  });

  it('offers to e-mail the code only once a valid address is typed, and sends the flag only then', async () => {
    const f = await create();
    fillValid(f.componentInstance);
    f.detectChanges();
    expect(q(f, '[data-testid="email-code-option"]')).toBeNull();
    f.componentInstance.form.patchValue({ email: 'rana@example.com', emailTrackingCode: true });
    f.detectChanges();
    expect(q(f, '[data-testid="email-code-option"]')).not.toBeNull();
    f.componentInstance.submit();
    expect(submit.calls.mostRecent().args[0].emailTrackingCode).toBeTrue();
  });

  it('does not send the e-mail flag when the address was cleared again', async () => {
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.form.patchValue({ email: '', emailTrackingCode: true });
    f.componentInstance.submit();
    expect(submit.calls.mostRecent().args[0].emailTrackingCode).toBeUndefined();
  });

  it('turns server field codes into the list of fields to fix', async () => {
    submit.and.returnValue(throwError(() => new HttpErrorResponse({ status: 422, error: { errorCodes: ['EMAIL_INVALID', 'BUDGET_RANGE'] } })));
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    f.detectChanges();
    expect(f.componentInstance.serverFieldKeys()).toEqual(['EMAIL', 'BUDGET_RANGE']);
    expect(f.nativeElement.textContent).toContain('PUBLIC_REQUEST.ERR.BUDGET_RANGE');
  });

  it('takes place and type from the listing when the request is about one', async () => {
    const f = await create({ kind: 'buy', property: PROPERTY_ID });
    f.detectChanges();
    expect(q(f, '#lead-gov')).toBeNull();
    expect(q(f, '[data-testid="request-property"]')).not.toBeNull();
    f.componentInstance.form.patchValue({ fullName: 'Rana Test', phone: '944123456', privacyConsent: true });
    f.componentInstance.submit();
    const body = submit.calls.mostRecent().args[0];
    expect(body.propertyId).toBe(PROPERTY_ID);
    expect(body.governorateId).toBeUndefined();
  });

  it('tells the visitor where a request about a private owner’s listing goes, and shows nothing of it for an office listing', async () => {
    const priv = await create({ kind: 'buy', property: PROPERTY_ID });
    priv.detectChanges();
    expect(q(priv, '[data-testid="request-private-owner"]')).not.toBeNull();
    TestBed.resetTestingModule();
    const office = await create({ kind: 'buy', property: PROPERTY_ID }, { agencyId: 'a1' });
    office.detectChanges();
    expect(q(office, '[data-testid="request-property"]')).not.toBeNull();
    expect(q(office, '[data-testid="request-private-owner"]')).toBeNull();
  });

  it('ignores a property parameter that is not an id', async () => {
    const f = await create({ property: '../../etc/passwd' });
    expect(f.componentInstance.propertyId()).toBeNull();
    expect(q(f, '#lead-gov')).not.toBeNull();
  });

  it('asks for the human check when the API demands one, and keeps the form', async () => {
    submit.and.returnValue(throwError(() => new HttpErrorResponse({ status: 428, error: { code: 'LEAD_CHALLENGE_REQUIRED', siteKey: 'sk-test' } })));
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    await Promise.resolve();
    f.detectChanges();
    expect(f.componentInstance.failure()?.kind).toBe('challenge');
    expect(f.componentInstance.challengeSiteKey()).toBe('sk-test');
    expect(f.componentInstance.form.controls.fullName.value).toBe('Rana Test');
  });

  it('starts a clean second request with a new key after success', async () => {
    const f = await create();
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    const firstKey = submit.calls.mostRecent().args[0].idempotencyKey;
    f.componentInstance.another();
    expect(f.componentInstance.submitted()).toBeFalse();
    expect(f.componentInstance.form.controls.fullName.value).toBe('');
    fillValid(f.componentInstance);
    f.componentInstance.submit();
    expect(submit.calls.mostRecent().args[0].idempotencyKey).not.toBe(firstKey);
  });

  it('builds the international number like the server does (no trunk zero)', async () => {
    const f = await create();
    f.componentInstance.form.patchValue({ phoneCountryCode: '+49', phone: '0171 2345678' });
    expect(f.componentInstance.phoneE164()).toBe('+491712345678');
  });

  // The property-type <select> must show the name in the page language, not the API's English one
  // (audit G-01). Real German/Turkish files are loaded, so this fails if the template goes back to
  // printing the API name directly.
  it('shows the property types in German and Turkish, not the English name the API sends', async () => {
    const f = await create();
    const translate = TestBed.inject(TranslateService);
    const typeOptions = () => Array.from((f.nativeElement as HTMLElement).querySelectorAll('#lead-type option')).map(o => o.textContent?.trim());

    translate.setTranslation('de', de as TranslationObject);
    translate.use('de');
    f.detectChanges();
    expect(typeOptions()).toContain('Wohnung');
    expect(typeOptions()).not.toContain('Apartment');

    translate.setTranslation('tr', tr as TranslationObject);
    translate.use('tr');
    f.detectChanges();
    expect(typeOptions()).toContain('Daire');
    expect(typeOptions()).not.toContain('Apartment');
  });
});
