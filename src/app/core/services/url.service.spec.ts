import { TestBed } from '@angular/core/testing';
import { UrlService } from './url.service';
import { environment } from '../../../environments/environment';

describe('UrlService', () => {
  let service: UrlService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(UrlService);
  });

  it('keeps the bundled placeholder on the web origin instead of prefixing the API origin', () => {
    // Regression: with a split web/API deployment the placeholder resolved to <api>/images/no-image.svg,
    // which 404s, and ImageFallbackDirective cannot recover because that src already ends with its fallback.
    expect(service.build('/images/no-image.svg')).toBe('/images/no-image.svg');
    expect(service.buildResponsiveUrl('/images/no-image.svg', 640)).toBe('/images/no-image.svg');
  });

  it('still resolves other relative paths against the backend origin', () => {
    const base = environment.baseUrl.replace(/\/$/, '');

    expect(service.build('/uploads/a.jpg')).toBe(`${base}/uploads/a.jpg`);
    expect(service.build('uploads/a.jpg')).toBe(`${base}/uploads/a.jpg`);
  });

  it('returns absolute URLs untouched', () => {
    expect(service.build('https://res.cloudinary.com/x/image/upload/a.jpg')).toBe(
      'https://res.cloudinary.com/x/image/upload/a.jpg'
    );
  });

  describe('watermarked listing photos delivered by the API (signed, authenticated)', () => {
    const signed = (w: number, sig = 'My1MBfjq') =>
      `https://res.cloudinary.com/demo/image/authenticated/s--${sig}--/t_wm_v1_w${w}/f_auto,q_auto/v1766000000/a/b.jpg`;
    const reference = 'https://res.cloudinary.com/demo/image/authenticated/v1766000000/a/b.jpg';

    it('uses a signed delivery URL exactly as received, whatever width the caller asks for', () => {
      expect(service.buildResponsiveUrl(signed(800), 480)).toBe(signed(800));
      expect(service.buildResponsiveUrl(signed(1280), 1920)).toBe(signed(1280));
    });

    it('never builds, edits or signs anything for an authenticated photo: no transformation is inserted', () => {
      const out = service.buildResponsiveUrl(signed(800), 320) ?? '';
      expect(out).not.toContain('c_limit');
      expect(out).not.toContain('w_320');
    });

    it('shows the placeholder (null) for an unsigned authenticated reference, which cannot open', () => {
      expect(service.buildResponsiveUrl(reference, 800)).toBeNull();
    });

    it('does not mistake another host or a query string for a signed URL', () => {
      expect(service.buildResponsiveUrl('https://evil.example/image/authenticated/s--AAAAAAAA--/x.jpg', 800))
        .toBe('https://evil.example/image/authenticated/s--AAAAAAAA--/x.jpg'); // not Cloudinary: passed through as any foreign URL
      expect(service.buildResponsiveUrl('https://res.cloudinary.com/demo/image/authenticated/v1766000000/a.jpg?x=/s--AAAAAAAA--/', 800)).toBeNull();
    });

    it('takes the API srcset when every candidate is a signed delivery URL', () => {
      const srcSet = `${signed(480)} 480w, ${signed(800)} 800w`;
      expect(service.buildResponsiveSrcSet(signed(800), [320, 640], srcSet)).toBe(srcSet);
    });

    it('rejects an API srcset that contains anything else (a plain or unsigned URL)', () => {
      expect(service.buildResponsiveSrcSet(signed(800), [320], `${signed(480)} 480w, ${reference} 800w`)).toBeNull();
      expect(service.buildResponsiveSrcSet(signed(800), [320], 'https://evil.example/a.jpg 480w')).toBeNull();
    });

    it('still builds the legacy srcset for a public upload when the API sent none', () => {
      const legacy = 'https://res.cloudinary.com/demo/image/upload/v1/photo.jpg';
      expect(service.buildResponsiveSrcSet(legacy, [320, 640], null)).toContain('w_320,c_limit');
    });

    it('identifies one photo across sizes by its provider id', () => {
      expect(service.photoKey(signed(800))).toBe(service.photoKey(signed(1280, 'ZZZZZZZZ')));
      expect(service.photoKey(signed(800))).not.toBe(service.photoKey(signed(800).replace('a/b', 'a/c')));
    });
  });
});
