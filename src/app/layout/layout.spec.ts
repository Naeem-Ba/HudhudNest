import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { NavbarComponent } from '../navbar/navbar.component';
import { PendingDeletionBannerComponent } from '../shared/ui/pending-deletion-banner.component';
import { SiteFooterComponent } from '../shared/ui/site-footer.component';
import { LAYOUT_WIDTH_FULL, LayoutComponent } from './layout';

@Component({ selector: 'app-navbar', standalone: true, template: '' })
class StubNavbar {}
@Component({ selector: 'app-site-footer', standalone: true, template: '' })
class StubFooter {}
@Component({ selector: 'app-pending-deletion-banner', standalone: true, template: '' })
class StubBanner {}
@Component({ standalone: true, template: '<p>page</p>' })
class PlainPage {}

describe('LayoutComponent: the shell gutter and full-width pages', () => {
  async function setup() {
    TestBed.configureTestingModule({
      imports: [LayoutComponent],
      providers: [
        provideRouter([
          {
            path: '',
            component: LayoutComponent,
            children: [
              { path: 'plain', component: PlainPage },
              { path: 'wide', component: PlainPage, data: { layoutWidth: LAYOUT_WIDTH_FULL } },
              { path: 'other-data', component: PlainPage, data: { title: 'x' } }
            ]
          }
        ])
      ]
    });
    TestBed.overrideComponent(LayoutComponent, {
      remove: { imports: [NavbarComponent, SiteFooterComponent, PendingDeletionBannerComponent] },
      add: { imports: [StubNavbar, StubFooter, StubBanner] }
    });
    const harness = await RouterTestingHarness.create();
    return harness;
  }

  const container = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="page-container"]')!;

  it('keeps the 20px gutter on an ordinary page (every page except the ones that opt out)', async () => {
    const harness = await setup();
    await harness.navigateByUrl('/plain');
    const el = container(harness.fixture.nativeElement);
    expect(el.classList).not.toContain('page-container--full');
    document.body.appendChild(harness.fixture.nativeElement);
    expect(getComputedStyle(el).paddingInlineStart).toBe('20px');
    harness.fixture.nativeElement.remove();
  });

  it('removes the gutter only for a page that sets layoutWidth: full, so its bands reach both screen edges', async () => {
    const harness = await setup();
    await harness.navigateByUrl('/wide');
    const el = container(harness.fixture.nativeElement);
    expect(el.classList).toContain('page-container--full');
    document.body.appendChild(harness.fixture.nativeElement);
    expect(getComputedStyle(el).paddingInlineStart).toBe('0px');
    harness.fixture.nativeElement.remove();
  });

  it('other route data does not switch the gutter off', async () => {
    const harness = await setup();
    await harness.navigateByUrl('/other-data');
    expect(container(harness.fixture.nativeElement).classList).not.toContain('page-container--full');
  });

  it('follows navigation in both directions (wide -> plain -> wide)', async () => {
    const harness = await setup();
    const el = () => container(harness.fixture.nativeElement);
    await harness.navigateByUrl('/wide');
    expect(el().classList).toContain('page-container--full');
    await harness.navigateByUrl('/plain');
    expect(el().classList).not.toContain('page-container--full');
    await harness.navigateByUrl('/wide');
    expect(el().classList).toContain('page-container--full');
  });

  it('the layout host is a block as tall as the page (the sticky header needs that containing block)', async () => {
    const harness = await setup();
    await harness.navigateByUrl('/plain');
    const host = harness.fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    expect(getComputedStyle(host).display).toBe('block');
    host.remove();
  });
});

describe('route table: only the home opts out of the gutter', () => {
  it('home has layoutWidth: full', async () => {
    const { routes } = await import('../app.routes');
    const walk = (rs: typeof routes): typeof routes => rs.flatMap(r => [r, ...(r.children ? walk(r.children) : [])]);
    const withFlag = walk(routes).filter(r => r.data?.['layoutWidth'] === LAYOUT_WIDTH_FULL).map(r => r.path);
    expect(withFlag).toEqual(['home']);
  });
});
