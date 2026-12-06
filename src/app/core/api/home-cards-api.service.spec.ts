import { HttpContext } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { SKIP_ERROR_TOAST } from '../interceptors/api-error.interceptor';
import { VisitorIdService } from '../listing-views/visitor-id.service';
import { BackendApiService } from './backend-api.service';
import { HomeCardsApiService } from './home-cards-api.service';

describe('HomeCardsApiService', () => {
  let backend: jasmine.SpyObj<BackendApiService>;
  let service: HomeCardsApiService;

  beforeEach(() => {
    backend = jasmine.createSpyObj('BackendApiService', ['get', 'post']);
    backend.get.and.returnValue(of({ slides: [], rotationSeconds: 7, interestSource: 'None', generatedAtUtc: '' }));
    backend.post.and.returnValue(of({ counted: true }));
    TestBed.configureTestingModule({
      providers: [
        { provide: BackendApiService, useValue: backend },
        { provide: VisitorIdService, useValue: { get: () => 'visitor-1' } }
      ]
    });
    service = TestBed.inject(HomeCardsApiService);
  });

  it('asks /home-cards with only what is known, never a toast on failure', () => {
    service.get({ language: 'de', device: 'tablet', governorateId: 3, listingType: 2, latitude: 33.51, longitude: 36.28 }).subscribe();
    const [path, query, options] = backend.get.calls.mostRecent().args;
    expect(path).toBe('/home-cards');
    expect(query).toEqual(jasmine.objectContaining({ language: 'de', device: 'tablet', governorateId: 3, listingType: 2, latitude: 33.51, longitude: 36.28 }));
    expect(query!['propertyTypeId']).toBeUndefined();
    expect(query!['maxPrice']).toBeUndefined();
    expect((options!.context as HttpContext).get(SKIP_ERROR_TOAST)).toBeTrue();
  });

  it('turns null filters into "not sent"', () => {
    service.get({ language: 'ar', device: 'mobile', governorateId: null, propertyTypeId: null, latitude: null, longitude: null }).subscribe();
    const query = backend.get.calls.mostRecent().args[1]!;
    for (const key of ['governorateId', 'propertyTypeId', 'listingType', 'maxPrice', 'lastGovernorateId', 'latitude', 'longitude']) {
      expect(query[key]).withContext(key).toBeUndefined();
    }
  });

  it('counts an impression and a click with the anonymous visitor id and the context, silently', () => {
    service.track('impression', 'card/1', { language: 'ar', device: 'mobile', governorateId: 2 }).subscribe();
    let [path, body, options] = backend.post.calls.mostRecent().args;
    expect(path).toBe('/home-cards/card%2F1/impression');
    expect(body).toEqual({ language: 'ar', device: 'mobile', governorateId: 2 });
    expect((options!.headers as Record<string, string>)['X-Visitor-Id']).toBe('visitor-1');
    expect((options!.context as HttpContext).get(SKIP_ERROR_TOAST)).toBeTrue();

    service.track('click', 'c2', { language: 'en', device: 'desktop' }).subscribe();
    [path, body] = backend.post.calls.mostRecent().args;
    expect(path).toBe('/home-cards/c2/click');
    expect(body).toEqual({ language: 'en', device: 'desktop', governorateId: null });
  });
});
