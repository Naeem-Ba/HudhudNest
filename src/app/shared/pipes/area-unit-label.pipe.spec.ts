import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AreaUnitLabelPipe, areaUnitKey } from './area-unit-label.pipe';
import ar from '../../../../public/i18n/ar.json';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import tr from '../../../../public/i18n/tr.json';

describe('areaUnitKey', () => {
  it('maps every backend unit to its own key', () => {
    expect(areaUnitKey('SquareMeter')).toBe('COMMON.AREA_UNITS.SquareMeter');
    expect(areaUnitKey('Qasabah')).toBe('COMMON.AREA_UNITS.Qasabah');
    expect(areaUnitKey('Dunum')).toBe('COMMON.AREA_UNITS.Dunum');
    expect(areaUnitKey('Hectare')).toBe('COMMON.AREA_UNITS.Hectare');
  });

  it('reads a record without a stored unit as square metres', () => {
    expect(areaUnitKey(undefined)).toBe('COMMON.AREA_UNITS.SquareMeter');
    expect(areaUnitKey(null)).toBe('COMMON.AREA_UNITS.SquareMeter');
    expect(areaUnitKey('')).toBe('COMMON.AREA_UNITS.SquareMeter');
  });

  it('does not claim square metres for a unit it does not know', () => {
    expect(areaUnitKey('Acre')).toBeNull();
  });
});

describe('AreaUnitLabelPipe', () => {
  const files: Record<string, unknown> = { ar, de, en, tr };
  let pipe: AreaUnitLabelPipe;
  let translate: TranslateService;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()] });
    translate = TestBed.inject(TranslateService);
    for (const [lang, file] of Object.entries(files)) translate.setTranslation(lang, file as Parameters<TranslateService['setTranslation']>[1]);
    pipe = TestBed.runInInjectionContext(() => new AreaUnitLabelPipe());
  });

  it('shows the chosen unit, not square metres, in all four languages', () => {
    const expected: Record<string, string> = { ar: 'دونم', en: 'dunum', de: 'Dunam', tr: 'dönüm' };
    for (const lang of Object.keys(expected)) {
      translate.use(lang);
      expect(pipe.transform('Dunum')).toBe(expected[lang]);
      expect(pipe.transform('SquareMeter')).toBe(lang === 'ar' ? 'م²' : 'm²');
    }
  });

  it('shows an unknown unit as received', () => {
    translate.use('en');
    expect(pipe.transform('Acre')).toBe('Acre');
  });
});
