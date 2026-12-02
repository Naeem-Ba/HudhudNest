import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ListingDateComponent } from './listing-date.component';

describe('ListingDateComponent', () => {
  let fixture: ComponentFixture<ListingDateComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ListingDateComponent, TranslateModule.forRoot()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
      LISTING_DATE: { RENEWED: 'Renewed {{date}}', PUBLISHED: 'Published {{date}}', ORIGINALLY_PUBLISHED: 'First published {{date}}' }
    });
    translate.use('en');
    fixture = TestBed.createComponent(ListingDateComponent);
  });

  function text(): string {
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ').trim();
  }

  it('shows the renewal date when the listing was renewed', () => {
    fixture.componentRef.setInput('renewedAt', '2026-12-01T10:00:00Z');
    fixture.componentRef.setInput('publishedAt', '2026-10-01T10:00:00Z');
    expect(text()).toMatch(/^Renewed /);
    expect(text()).not.toMatch(/Published/);
  });

  it('shows the publication date when it was never renewed', () => {
    fixture.componentRef.setInput('publishedAt', '2026-10-01T10:00:00Z');
    expect(text()).toMatch(/^Published /);
  });

  it('shows no date at all (and invents none) when the server sent none', () => {
    expect(text()).toBe('');
  });

  it('can also state the original publication of a renewed listing', () => {
    fixture.componentRef.setInput('renewedAt', '2026-12-01T10:00:00Z');
    fixture.componentRef.setInput('publishedAt', '2026-10-01T10:00:00Z');
    fixture.componentRef.setInput('showOriginal', true);
    const t = text();
    expect(t).toMatch(/Renewed /);
    expect(t).toMatch(/First published /);
  });

  it('does not repeat the publication when the listing was not renewed', () => {
    fixture.componentRef.setInput('publishedAt', '2026-10-01T10:00:00Z');
    fixture.componentRef.setInput('showOriginal', true);
    expect(text()).not.toMatch(/First published/);
  });
});
