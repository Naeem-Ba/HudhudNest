import { ComponentFixture, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';

import { SiteSocialLinksService } from '../../core/api/site-social-links.service';
import { PublicSocialLink } from '../../core/models/public-lead.model';
import { SiteFooterComponent } from './site-footer.component';

describe('SiteFooterComponent', () => {
  let fixture: ComponentFixture<SiteFooterComponent>;

  async function setup(links: PublicSocialLink[]): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [SiteFooterComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: SiteSocialLinksService, useValue: { getPublic: (): Observable<PublicSocialLink[]> => of(links) } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.detectChanges();
    // The social block is deferred until the browser is idle; render it now.
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    fixture.detectChanges();
  }

  const root = () => fixture.nativeElement as HTMLElement;
  const hrefs = () =>
    Array.from(root().querySelectorAll<HTMLAnchorElement>('[data-testid="footer-legal"] a')).map(a => a.getAttribute('href'));

  describe('without social links', () => {
    beforeEach(() => setup([]));

    it('shows the real logo (same component as the header), linking home, lazy because it is below the fold', () => {
      const logo = root().querySelector('[data-testid="footer-logo"]')!;
      expect(logo.getAttribute('href')).toBe('/home');
      expect(logo.querySelector('app-brand-logo img[src="/images/horizontal-logo-480.webp"]')?.getAttribute('loading')).toBe('lazy');
    });

    it('shows privacy, terms and imprint links in their own legal group, with no sign-in condition', () => {
      expect(hrefs()).toEqual(['/privacy-policy', '/terms-of-service', '/impressum', '/account-deletion']);
    });

    it('every footer link is a real route link (no placeholders)', () => {
      const all = Array.from(root().querySelectorAll('a')).map(a => a.getAttribute('href'));
      expect(all.every(h => !!h && h.startsWith('/'))).toBeTrue();
    });

    it('offers the buy/rent request page without an account', () => {
      expect(root().querySelector('[data-testid="footer-request"]')?.getAttribute('href')).toBe('/request');
    });

    it('renders no social block at all while nothing is configured (no dead icons)', () => {
      expect(root().querySelector('[data-testid="footer-social"]')).toBeNull();
    });
  });

  describe('with social links entered by an administrator', () => {
    beforeEach(() => setup([
      { platform: 'Facebook', url: 'https://www.facebook.com/example' },
      { platform: 'YouTube', url: 'https://www.youtube.com/@example' },
      { platform: 'X', url: 'https://x.com/example' }
    ]));

    it('renders exactly the configured links in the given order', () => {
      const anchors = Array.from(root().querySelectorAll<HTMLAnchorElement>('[data-testid="footer-social"] a'));
      expect(anchors.map(a => a.getAttribute('href'))).toEqual(['https://www.facebook.com/example', 'https://www.youtube.com/@example', 'https://x.com/example']);
    });

    it('opens every external link in a new tab with noopener noreferrer', () => {
      for (const a of Array.from(root().querySelectorAll<HTMLAnchorElement>('[data-testid="footer-social"] a'))) {
        expect(a.getAttribute('target')).toBe('_blank');
        expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      }
    });

    it('gives each icon an accessible name', () => {
      const a = root().querySelector<HTMLAnchorElement>('[data-testid="footer-social-facebook"]');
      expect(a?.getAttribute('aria-label')).toBeTruthy();
    });

    it('draws an icon for X', () => {
      const a = root().querySelector<HTMLAnchorElement>('[data-testid="footer-social-x"]');
      expect(a?.querySelector('svg path')).not.toBeNull();
    });

    it('does not render platforms that were not configured', () => {
      expect(root().querySelector('[data-testid="footer-social-tiktok"]')).toBeNull();
      expect(root().querySelector('[data-testid="footer-social-instagram"]')).toBeNull();
    });
  });
});
