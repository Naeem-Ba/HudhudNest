import { TestBed } from '@angular/core/testing';
import { TranslateLoader } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { HomeCardLabelsService, flattenLabels, formatLabel } from './home-card-labels.service';

describe('home card labels', () => {
  it('flattens nested objects and keeps only strings', () => {
    expect(flattenLabels({ A: { B: 'x', C: { D: 'y' } }, E: 'z', F: 1, G: null })).toEqual({ 'A.B': 'x', 'A.C.D': 'y', E: 'z' });
    expect(flattenLabels(null)).toEqual({});
  });

  it('fills placeholders and never shows a raw key', () => {
    const labels = { ROOMS: '{{n}} rooms', X: '{{ n }} / {{total}}' };
    expect(formatLabel(labels, 'ROOMS', { n: 3 })).toBe('3 rooms');
    expect(formatLabel(labels, 'X', { n: 1, total: 4 })).toBe('1 / 4');
    expect(formatLabel(labels, 'MISSING')).toBe('');
    expect(formatLabel(labels, 'ROOMS')).toBe(' rooms');
  });

  describe('service', () => {
    function setup(getTranslation: jasmine.Spy) {
      TestBed.configureTestingModule({ providers: [{ provide: TranslateLoader, useValue: { getTranslation } }] });
      return TestBed.inject(HomeCardLabelsService);
    }

    it('reads HOME.cards of the requested language only, once per language', () => {
      const spy = jasmine.createSpy('getTranslation').and.callFake((lang: string) => of({ HOME: { cards: { NEXT: `next-${lang}` } }, OTHER: { X: 'no' } }));
      const service = setup(spy);
      let result: Record<string, string> = {};
      service.labels('de').subscribe(v => (result = v));
      service.labels('de-DE').subscribe();
      service.labels('tr').subscribe();
      expect(result).toEqual({ NEXT: 'next-de' });
      expect(spy.calls.count()).toBe(2);
    });

    it('falls back to an empty map when the file cannot be loaded', () => {
      const service = setup(jasmine.createSpy().and.returnValue(throwError(() => new Error('offline'))));
      let result: Record<string, string> | null = null;
      service.labels('en').subscribe(v => (result = v));
      expect(result).toEqual({});
    });
  });
});
