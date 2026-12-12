import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { BottomOverlayDirective } from './bottom-overlay.directive';
import { BottomOverlayInsetService } from './bottom-overlay-inset.service';

@Component({
  standalone: true,
  imports: [BottomOverlayDirective],
  template: `@if (show) { <div appBottomOverlay="bar-a" style="position:fixed;bottom:16px;height:120px;width:200px"></div> }`
})
class HostComponent { show = true; }

describe('bottom overlay inset', () => {
  const read = () => document.documentElement.style.getPropertyValue(BottomOverlayInsetService.CssVariable);

  afterEach(() => document.documentElement.style.removeProperty(BottomOverlayInsetService.CssVariable));

  it('reserves the largest bar (height plus its gap), not the sum, and releases it when the bar goes', () => {
    const svc = TestBed.inject(BottomOverlayInsetService);
    expect(svc.inset).toBe(0);
    svc.report('a', 100);
    svc.report('b', 140);
    expect(svc.inset).toBe(140);
    expect(read()).toBe('140px');
    svc.clear('b');
    expect(read()).toBe('100px');
    svc.clear('a');
    expect(read()).toBe('0px');
  });

  it('a fixed bar tells the page its own height while it is on screen, and nothing once it is gone', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const inset = TestBed.inject(BottomOverlayInsetService).inset;
    expect(inset).toBeGreaterThanOrEqual(120);          // the bar itself, plus its gap above the edge
    expect(read()).toBe(inset + 'px');

    fixture.componentInstance.show = false;
    fixture.detectChanges();
    expect(TestBed.inject(BottomOverlayInsetService).inset).toBe(0);
  });
});
