import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SKIP_ERROR_TOAST } from '../interceptors/api-error.interceptor';
import { ListingVideoApiService } from './listing-video-api.service';

describe('ListingVideoApiService', () => {
  let service: ListingVideoApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(ListingVideoApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('asks for an upload session, silencing the generic error toast', () => {
    service.createUploadSession('p1').subscribe();
    const req = http.expectOne(r => r.url.endsWith('/properties/p1/video/upload-session'));
    expect(req.request.method).toBe('POST');
    expect(req.request.context.get(SKIP_ERROR_TOAST)).toBeTrue();
    req.flush({});
  });

  it('confirms with the session id in the body', () => {
    service.confirm('p1', 's1').subscribe();
    const req = http.expectOne(r => r.url.endsWith('/properties/p1/video/confirm'));
    expect(req.request.body).toEqual({ sessionId: 's1' });
    expect(req.request.context.get(SKIP_ERROR_TOAST)).toBeTrue();
    req.flush({ url: 'u' });
  });

  it('deletes the video of the listing', () => {
    service.delete('p1').subscribe();
    const req = http.expectOne(r => r.url.endsWith('/properties/p1/video'));
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
  });
});
