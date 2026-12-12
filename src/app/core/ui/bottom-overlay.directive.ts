import { Directive, ElementRef, OnDestroy, OnInit, inject, input } from '@angular/core';

import { BottomOverlayInsetService } from './bottom-overlay-inset.service';

/** Put on a fixed bar along the bottom edge: it tells the page how much room to keep free (see BottomOverlayInsetService). */
@Directive({ selector: '[appBottomOverlay]', standalone: true })
export class BottomOverlayDirective implements OnInit, OnDestroy {
  /** A unique name per bar, so two bars do not overwrite each other. */
  readonly appBottomOverlay = input.required<string>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly insets = inject(BottomOverlayInsetService);
  private observer?: ResizeObserver;

  ngOnInit(): void {
    const measure = () => {
      const node = this.el.nativeElement;
      // The bar sits 1rem above the edge (plus the device's safe area); keep that gap free as well.
      const gap = parseFloat(getComputedStyle(node).insetBlockEnd) || 16;
      this.insets.report(this.appBottomOverlay(), node.offsetHeight + gap);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(measure);
      this.observer.observe(this.el.nativeElement);
    }
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.insets.clear(this.appBottomOverlay());
  }
}
