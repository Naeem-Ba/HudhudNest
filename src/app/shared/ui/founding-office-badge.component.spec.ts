import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';

import { FoundingOfficeBadgeComponent } from './founding-office-badge.component';

describe('FoundingOfficeBadgeComponent', () => {
  function render(compact = false) {
    TestBed.configureTestingModule({ imports: [FoundingOfficeBadgeComponent, TranslateModule.forRoot()] });
    const fixture = TestBed.createComponent(FoundingOfficeBadgeComponent);
    fixture.componentRef.setInput('compact', compact);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the translated label, an icon and a hint that it is not a rating', () => {
    const el = render();
    const badge = el.querySelector('[data-testid="founding-badge"]') as HTMLElement;
    expect(badge).toBeTruthy();
    expect(badge.querySelector('svg')).toBeTruthy();
    expect(badge.textContent).toContain('FOUNDING.BADGE');
    expect(badge.getAttribute('title')).toBe('FOUNDING.HINT');
  });

  it('compact keeps the text only for screen readers', () => {
    const el = render(true);
    expect(el.querySelector('.founding-badge--compact')).toBeTruthy();
    expect(el.querySelector('.founding-badge__text')?.classList.contains('sr-only')).toBeTrue();
  });
});
