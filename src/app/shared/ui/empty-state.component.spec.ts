import { TestBed } from '@angular/core/testing';

import { EmptyStateComponent } from './empty-state.component';

describe('EmptyStateComponent (T-02)', () => {
  function render(inputs: Record<string, string>): HTMLElement {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [EmptyStateComponent] });
    const fixture = TestBed.createComponent(EmptyStateComponent);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('has no hard-coded default heading in any language', () => {
    expect(new EmptyStateComponent().title).toBe('');
    expect(render({ message: 'Keine Treffer' }).querySelector('h2')).toBeNull();
  });

  it('shows the heading and message the caller passes, whatever the language', () => {
    for (const [title, message] of [['لا توجد نتائج', 'جرّب بحثاً آخر'], ['No results', 'Try another search'], ['Keine Ergebnisse', 'Anderen Suchbegriff versuchen'], ['Sonuç yok', 'Başka bir arama deneyin']]) {
      const el = render({ title, message });
      expect(el.querySelector('h2')?.textContent).toBe(title);
      expect(el.querySelector('p')?.textContent).toBe(message);
    }
  });

  it('renders the action button only when it has a label', () => {
    expect(render({ title: 'x' }).querySelector('button')).toBeNull();
    expect(render({ title: 'x', actionLabel: 'Neu laden' }).querySelector('button')?.textContent).toBe('Neu laden');
  });
});
