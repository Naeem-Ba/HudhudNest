import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { AdminHomeCardsService } from './admin-home-cards.service';
import { HomeCardUpsert } from '../models/home-cards.model';

describe('AdminHomeCardsService', () => {
  let service: AdminHomeCardsService;
  let http: HttpTestingController;
  const body: HomeCardUpsert = {
    priority: 5, startsAtUtc: null, endsAtUtc: null, timeZoneId: 'UTC', accountAudience: 'Everyone', intents: [], targetGovernorateIds: [],
    badge: 'Offer', linkUrl: null, showCta: false, translations: [{ language: 'ar', title: 't', description: 'd', ctaLabel: null }]
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AdminHomeCardsService);
    http = TestBed.inject(HttpTestingController);
    void TestBed.inject(HttpClient);
  });

  afterEach(() => http.verify());

  const expectOne = (method: string, endsWith: string) =>
    http.expectOne(r => r.method === method && r.url.split('?')[0].endsWith(endsWith));

  it('lists with the archived switch', () => {
    service.list(true).subscribe();
    const req = http.expectOne(r => r.url.includes('/admin/home-cards') && r.method === 'GET');
    expect(req.request.params.get('includeArchived')).toBe('true');
    req.flush([]);
  });

  it('creates and updates with the body as is', () => {
    service.create(body).subscribe();
    const create = expectOne('POST', '/admin/home-cards');
    expect(create.request.body).toEqual(body);
    create.flush({});
    service.update('abc', body).subscribe();
    const update = expectOne('PUT', '/admin/home-cards/abc');
    expect(update.request.body).toEqual(body);
    update.flush({});
  });

  it('changes status only through the dedicated action routes', () => {
    for (const action of ['publish', 'pause', 'archive', 'unarchive'] as const) {
      service.transition('abc', action).subscribe();
      expectOne('POST', `/admin/home-cards/abc/${action}`).flush({});
    }
  });

  it('deletes, reads stats for a period, uploads and removes the image', () => {
    service.delete('abc').subscribe();
    expectOne('DELETE', '/admin/home-cards/abc').flush(null);

    service.stats('abc', 7).subscribe();
    const stats = http.expectOne(r => r.url.includes('/admin/home-cards/abc/stats'));
    expect(stats.request.params.get('days')).toBe('7');
    stats.flush({});

    const file = new File(['x'], 'a.png', { type: 'image/png' });
    service.uploadImage('abc', file).subscribe();
    const upload = expectOne('POST', '/admin/home-cards/abc/image');
    expect(upload.request.body instanceof FormData).toBeTrue();
    expect((upload.request.body as FormData).get('file')).toBeTruthy();
    upload.flush({});

    service.removeImage('abc').subscribe();
    expectOne('DELETE', '/admin/home-cards/abc/image').flush({});
  });
});
