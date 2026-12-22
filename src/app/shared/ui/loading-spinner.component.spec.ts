import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService, TranslationObject } from '@ngx-translate/core';

import { LoadingSpinnerComponent } from './loading-spinner.component';
import ar from '../../../../public/i18n/ar.json';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import tr from '../../../../public/i18n/tr.json';

const files: Record<string, TranslationObject> = { ar, en, de, tr };

describe('LoadingSpinnerComponent (T-02)', () => {
  function render(lang: string, label?: string): HTMLElement {
    TestBed.configureTestingModule({ imports: [LoadingSpinnerComponent, TranslateModule.forRoot()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation(lang, files[lang]);
    translate.use(lang);
    const fixture = TestBed.createComponent(LoadingSpinnerComponent);
    if (label !== undefined) fixture.componentRef.setInput('label', label);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  const text = (el: HTMLElement) => el.querySelector('.loading-state span:not(.spinner)')?.textContent?.trim();

  const expected: Record<string, string> = { ar: 'جارٍ التحميل...', en: 'Loading...', de: 'Wird geladen...', tr: 'Yükleniyor...' };

  for (const lang of ['ar', 'en', 'de', 'tr']) {
    it(`shows the loading text of the UI language without a label (${lang})`, () => {
      expect(text(render(lang))).toBe(expected[lang]);
    });
  }

  it('keeps Arabic exactly as it was when the UI is Arabic', () => {
    expect(text(render('ar'))).toBe('جارٍ التحميل...');
  });

  it('still shows a label that the caller passes, in any language', () => {
    expect(text(render('de', 'Angebote werden geladen'))).toBe('Angebote werden geladen');
  });

  it('has no hard-coded Arabic default', () => {
    expect(new LoadingSpinnerComponent().label).toBe('');
  });
});
