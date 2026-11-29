import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StarRatingInputComponent } from './star-rating-input.component';

describe('StarRatingInputComponent', () => {
  let fixture: ComponentFixture<StarRatingInputComponent>;
  let cmp: StarRatingInputComponent;
  const stars = () => Array.from(fixture.nativeElement.querySelectorAll('[data-testid="star-rating-star"]')) as HTMLButtonElement[];

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [StarRatingInputComponent] });
    fixture = TestBed.createComponent(StarRatingInputComponent);
    cmp = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders five unselected outline stars when empty', () => {
    expect(stars().length).toBe(5);
    expect(stars().every(s => s.textContent!.trim() === '☆')).toBeTrue();
    expect(stars().every(s => !s.classList.contains('sri__star--on'))).toBeTrue();
  });

  it('click selects n stars (filled glyph + class), emits, and shows "n / 5"', () => {
    const emitted: number[] = [];
    cmp.valueChange.subscribe((v: number) => emitted.push(v));
    stars()[2].click();
    fixture.detectChanges();
    expect(emitted).toEqual([3]);
    expect(stars().filter(s => s.classList.contains('sri__star--on')).length).toBe(3);
    expect(stars().map(s => s.textContent!.trim()).join('')).toBe('★★★☆☆');
    expect(stars()[2].getAttribute('aria-checked')).toBe('true');
    expect(fixture.nativeElement.querySelector('[data-testid="star-rating-value"]').textContent.trim()).toBe('3 / 5');
  });

  it('changing 3 → 5 updates the display (and a value set from outside is shown)', () => {
    stars()[2].click(); fixture.detectChanges();
    stars()[4].click(); fixture.detectChanges();
    expect(stars().every(s => s.classList.contains('sri__star--on'))).toBeTrue();
    fixture.componentRef.setInput('value', 2); fixture.detectChanges();
    expect(stars().filter(s => s.classList.contains('sri__star--on')).length).toBe(2);
  });

  it('hover previews without changing the value', () => {
    fixture.componentRef.setInput('value', 2); fixture.detectChanges();
    stars()[3].dispatchEvent(new Event('mouseenter')); fixture.detectChanges();
    expect(stars().filter(s => s.classList.contains('sri__star--on')).length).toBe(4);
    stars()[3].dispatchEvent(new Event('mouseleave')); fixture.detectChanges();
    expect(stars().filter(s => s.classList.contains('sri__star--on')).length).toBe(2);
    expect(cmp.value).toBe(2);
  });

  it('arrow keys, Home and End move the selection within 1..5', () => {
    cmp.value = 3;
    stars()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); expect(cmp.value).toBe(4);
    stars()[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'End' })); expect(cmp.value).toBe(5);
    stars()[4].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); expect(cmp.value).toBe(5);
    stars()[4].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' })); expect(cmp.value).toBe(1);
    stars()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })); expect(cmp.value).toBe(1);
  });

  it('only the selected star (or the first) is in the tab order', () => {
    fixture.detectChanges();
    expect(stars().map(s => s.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    fixture.componentRef.setInput('value', 4); fixture.detectChanges();
    expect(stars().map(s => s.tabIndex)).toEqual([-1, -1, -1, 0, -1]);
  });

  it('does nothing when disabled', () => {
    fixture.componentRef.setInput('disabled', true); fixture.detectChanges();
    stars()[1].click(); expect(cmp.value).toBe(0);
  });
});
