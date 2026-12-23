// What a search engine gets from the public valuation form (/valuation), next to the rule for the personal result pages
// (/valuation/:id, valuation-result.page.spec.ts): the form is indexable, with a canonical of its own, the description from
// SEO.VALUATION, no robots meta, and a visible "how does this tool work" section that is there before anything is submitted.
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService, TranslationObject } from '@ngx-translate/core';
import { of } from 'rxjs';

import { ValuationRequestPage } from './valuation-request.page';
import { ValuationApiService } from '../../core/api/valuation-api.service';
import { LookupsApiService } from '../../core/api/lookups-api.service';
import { AuthService } from '../../core/auth/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { PreferencesService } from '../../core/services/preferences.service';
import { ToastService } from '../../shared/services/toast.service';
import en from '../../../../public/i18n/en.json';

describe('ValuationRequestPage — what a search engine sees', () => {
  function render() {
    const lookups = jasmine.createSpyObj('LookupsApiService', ['getGovernorates', 'getDistricts', 'getNeighborhoods', 'getPropertyTypeCatalog']);
    lookups.getGovernorates.and.returnValue(of([]));
    lookups.getDistricts.and.returnValue(of([]));
    lookups.getNeighborhoods.and.returnValue(of([]));
    lookups.getPropertyTypeCatalog.and.returnValue(of([]));

    TestBed.configureTestingModule({
      imports: [ValuationRequestPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ValuationApiService, useValue: jasmine.createSpyObj('ValuationApiService', ['create', 'getStatus']) },
        { provide: LookupsApiService, useValue: lookups },
        { provide: LanguageService, useValue: { getCurrent: () => 'en', currentLang$: of('en') } },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['show']) },
        { provide: PreferencesService, useValue: { currency: null } },
        { provide: AuthService, useValue: { isLoggedIn$: of(false) } }
      ]
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', en as unknown as TranslationObject);
    translate.use('en');

    const fixture = TestBed.createComponent(ValuationRequestPage);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => {
    document.querySelector('link[rel="canonical"]')?.remove();
    document.head.querySelector('meta[name="robots"]')?.remove();
  });

  it('sets its own canonical, title and description and no noindex', () => {
    render();

    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    expect(canonical?.getAttribute('href')).toMatch(/\/valuation$/);
    expect(document.title).toContain(en.SEO.VALUATION.TITLE);
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(en.SEO.VALUATION.DESCRIPTION);
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content') ?? '').not.toContain('noindex');
  });

  it('shows how the tool works and where it stops before anything is submitted', () => {
    const fixture = render();
    const section = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="valuation-how"]');

    expect(section).not.toBeNull();
    const items = Array.from(section!.querySelectorAll('li')).map(li => li.textContent?.trim());
    expect(items).toEqual([en.VALUATION.HOW.WHAT, en.VALUATION.HOW.STEPS, en.VALUATION.HOW.DATA, en.VALUATION.HOW.LIMITS]);
    expect(section!.querySelector('h2')?.textContent?.trim()).toBe(en.VALUATION.HOW.TITLE);
  });

  it('does not promise an expert, an instant valuation or a contact', () => {
    const visibleText = (render().nativeElement as HTMLElement).textContent ?? '';

    expect(visibleText).not.toMatch(/expert|instant|immediately|we will contact|guarantee/i);
  });
});
