import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { SiteSocialLinksService } from './site-social-links.service';

describe('SiteSocialLinksService', () => {
  let service: SiteSocialLinksService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(SiteSocialLinksService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('asks the API once per page load and shares the answer', () => {
    const seen: unknown[] = [];
    service.getPublic().subscribe(l => seen.push(l));
    service.getPublic().subscribe(l => seen.push(l));
    http.expectOne(r => r.url.endsWith('/site/social-links')).flush([{ platform: 'Facebook', url: 'https://www.facebook.com/x' }]);
    expect(seen.length).toBe(2);
  });

  it('drops entries without an address', () => {
    let result: unknown;
    service.getPublic().subscribe(l => (result = l));
    http.expectOne(r => r.url.endsWith('/site/social-links')).flush([{ platform: 'Facebook', url: '' }, { platform: 'YouTube', url: 'https://youtube.com/@x' }]);
    expect(result).toEqual([{ platform: 'YouTube', url: 'https://youtube.com/@x' }]);
  });

  it('shows no links, and no error, when the API fails', () => {
    let result: unknown = 'unset';
    service.getPublic().subscribe(l => (result = l));
    http.expectOne(r => r.url.endsWith('/site/social-links')).flush('x', { status: 503, statusText: 'Unavailable' });
    expect(result).toEqual([]);
  });

  it('saves one platform with PUT and forgets the cached public list', () => {
    service.save('TikTok', { url: 'https://www.tiktok.com/@x', isActive: true, sortOrder: 2 }).subscribe();
    const req = http.expectOne(r => r.url.endsWith('/admin/site/social-links/TikTok'));
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ url: 'https://www.tiktok.com/@x', isActive: true, sortOrder: 2 });
    req.flush({ platform: 'TikTok', url: 'https://www.tiktok.com/@x', isActive: true, sortOrder: 2, isConfigured: true });
    service.getPublic().subscribe();
    http.expectOne(r => r.url.endsWith('/site/social-links')).flush([]);
  });
});
