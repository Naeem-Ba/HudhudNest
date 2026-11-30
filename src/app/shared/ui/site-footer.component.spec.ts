import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { SiteFooterComponent } from './site-footer.component';

describe('SiteFooterComponent', () => {
  let fixture: ComponentFixture<SiteFooterComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SiteFooterComponent, TranslateModule.forRoot()],
      providers: [provideRouter([])]
    }).compileComponents();
    fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.detectChanges();
  });

  const hrefs = () =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('[data-testid="footer-legal"] a'))
      .map(a => a.getAttribute('href'));

  it('shows privacy, terms and imprint links in their own legal group, with no sign-in condition', () => {
    expect(hrefs()).toEqual(['/privacy-policy', '/terms-of-service', '/impressum', '/account-deletion']);
  });

  it('every footer link is a real route link (no placeholders)', () => {
    const all = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a')).map(a => a.getAttribute('href'));
    expect(all.every(h => !!h && h.startsWith('/'))).toBeTrue();
  });
});
