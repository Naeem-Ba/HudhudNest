import { TestBed } from '@angular/core/testing';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { Subject } from 'rxjs';

import { SEO_SNAPSHOT_ID, SNAPSHOT_CONTENT_WAIT_MS, SNAPSHOT_MAX_WAIT_MS, SeoSnapshotHandoffService } from './seo-snapshot-handoff.service';

// Captured before jasmine's mock clock replaces it: MutationObserver callbacks are delivered on a real macrotask under zone.js.
const realSetTimeout = window.setTimeout.bind(window);

describe('SeoSnapshotHandoffService', () => {
  let events: Subject<unknown>;
  let host: HTMLElement;
  let originalRaf: typeof window.requestAnimationFrame;

  const layer = (): HTMLElement | null => document.getElementById(SEO_SNAPSHOT_ID);
  const settle = async (): Promise<void> => {
    // Let the observer deliver, then run the two faked animation frames on the jasmine clock.
    await new Promise<void>(resolve => realSetTimeout(resolve, 0));
    jasmine.clock().tick(40);
  };
  const addPageHeading = (): void => {
    const page = document.createElement('app-page');
    const heading = document.createElement('h1');
    heading.textContent = 'عنوان الصفحة';
    page.appendChild(heading);
    host.appendChild(page);
  };
  const end = (url: string): void => events.next(new NavigationEnd(1, url, url));

  beforeEach(() => {
    jasmine.clock().install();
    originalRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => setTimeout(() => cb(0), 16) as unknown as number) as typeof window.requestAnimationFrame;

    events = new Subject();
    TestBed.configureTestingModule({ providers: [{ provide: Router, useValue: { events } }] });

    host = document.createElement('app-root');
    host.appendChild(document.createElement('router-outlet'));
    document.body.appendChild(host);
  });

  afterEach(() => {
    jasmine.clock().uninstall();
    window.requestAnimationFrame = originalRaf;
    layer()?.remove();
    host.remove();
  });

  function addLayer(path = '/properties/abc'): void {
    const el = document.createElement('div');
    el.id = SEO_SNAPSHOT_ID;
    el.setAttribute('data-path', path);
    const main = document.createElement('main');
    const heading = document.createElement('h1');
    heading.textContent = 'اللقطة';
    main.appendChild(heading);
    el.appendChild(main);
    document.body.insertBefore(el, host);
  }

  const start = (): void => TestBed.inject(SeoSnapshotHandoffService).start();

  it('does nothing when the page carries no snapshot (the normal case)', () => {
    start();
    end('/properties/abc');
    expect(layer()).toBeNull();
  });

  it('keeps the layer while the routed page has not drawn its own heading, then lifts it', async () => {
    addLayer();
    start();
    end('/properties/abc');
    await settle();
    expect(layer()).not.toBeNull('no white frame: the layer stays until the page has its <h1>');

    addPageHeading();
    await settle();
    expect(layer()).toBeNull();
  });

  it('does not lift the layer for a heading that existed before the first navigation ended', async () => {
    addLayer();
    addPageHeading();
    start();
    await settle();
    expect(layer()).not.toBeNull();
    end('/properties/abc');
    await settle();
    expect(layer()).toBeNull();
  });

  it('lifts the layer after the content wait when the page never shows a heading', () => {
    addLayer();
    start();
    end('/properties/abc');
    jasmine.clock().tick(SNAPSHOT_CONTENT_WAIT_MS - 1);
    expect(layer()).not.toBeNull();
    jasmine.clock().tick(2);
    expect(layer()).toBeNull();
  });

  it('lifts the layer at the hard cap when no navigation ever ends', () => {
    addLayer();
    start();
    jasmine.clock().tick(SNAPSHOT_MAX_WAIT_MS - 1);
    expect(layer()).not.toBeNull();
    jasmine.clock().tick(2);
    expect(layer()).toBeNull();
  });

  it('lifts the layer at once when the app lands on another page than the one the snapshot is for', () => {
    addLayer('/properties/abc');
    start();
    end('/properties/other');
    expect(layer()).toBeNull();
  });

  it('compares paths without case, trailing slash, query or encoding differences', async () => {
    addLayer('/offices/%D9%85%D9%83%D8%AA%D8%A8');
    start();
    end('/offices/مكتب/?lang=en');
    await settle();
    expect(layer()).not.toBeNull('same page, so the layer waits for the heading');
    addPageHeading();
    await settle();
    expect(layer()).toBeNull();
  });

  it('lifts the layer as soon as the visitor navigates away', () => {
    addLayer();
    start();
    end('/properties/abc');
    expect(layer()).not.toBeNull();
    events.next(new NavigationStart(2, '/properties'));
    expect(layer()).toBeNull();
  });

  it('start() is idempotent and a finished handoff ignores later events', async () => {
    addLayer();
    const service = TestBed.inject(SeoSnapshotHandoffService);
    service.start();
    service.start();
    end('/properties/abc');
    addPageHeading();
    await settle();
    expect(layer()).toBeNull();
    expect(() => {
      end('/properties/abc');
      jasmine.clock().tick(SNAPSHOT_MAX_WAIT_MS);
    }).not.toThrow();
  });
});
