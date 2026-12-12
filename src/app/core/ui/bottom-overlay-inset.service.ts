import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

/**
 * Space that fixed bars along the bottom edge (cookie / consent cards) take away from the page. Each bar reports its own
 * height; the page reserves the largest one as bottom padding (the CSS variable below), so the last buttons of a page can
 * still be scrolled above the bar instead of staying hidden behind it. Bars that stack on the same spot are not summed:
 * they overlap, so the biggest one is what is covered.
 */
@Injectable({ providedIn: 'root' })
export class BottomOverlayInsetService {
  static readonly CssVariable = '--bottom-overlay-inset';

  private readonly doc = inject(DOCUMENT);
  private readonly heights = new Map<string, number>();

  report(key: string, height: number): void {
    if (height > 0) this.heights.set(key, Math.ceil(height));
    else this.heights.delete(key);
    this.apply();
  }

  clear(key: string): void {
    this.heights.delete(key);
    this.apply();
  }

  /** The reserved space in pixels (0 when no bar is showing). */
  get inset(): number {
    return this.heights.size === 0 ? 0 : Math.max(...this.heights.values());
  }

  private apply(): void {
    this.doc.documentElement?.style.setProperty(BottomOverlayInsetService.CssVariable, `${this.inset}px`);
  }
}
