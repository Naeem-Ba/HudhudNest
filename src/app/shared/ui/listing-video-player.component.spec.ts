import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { ListingVideoPlayerComponent } from './listing-video-player.component';

describe('ListingVideoPlayerComponent', () => {
  let fixture: ComponentFixture<ListingVideoPlayerComponent>;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ListingVideoPlayerComponent, TranslateModule.forRoot()] });
    fixture = TestBed.createComponent(ListingVideoPlayerComponent);
    fixture.componentRef.setInput('video', { url: 'https://cdn/v.mp4', posterUrl: 'https://cdn/v.jpg', durationSeconds: 95, sizeBytes: 1000 });
    fixture.detectChanges();
  });

  it('shows only the poster and the duration; no video element exists, so nothing is downloaded', () => {
    expect(root().querySelector('video')).toBeNull();
    expect(root().querySelector('[data-testid="listing-video-play"]')).not.toBeNull();
    expect(root().textContent).toContain('1:35');
    expect(root().querySelector('img')!.getAttribute('loading')).toBe('lazy');
  });

  it('creates the video only after the visitor presses play, with controls and no autoplay attribute', () => {
    (root().querySelector('[data-testid="listing-video-play"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    const video = root().querySelector('video')!;
    expect(video).not.toBeNull();
    expect(video.hasAttribute('controls')).toBeTrue();
    expect(video.hasAttribute('autoplay')).toBeFalse();
    expect(video.getAttribute('src')).toBe('https://cdn/v.mp4');
    expect(root().querySelector('[data-testid="listing-video-play"]')).toBeNull();
  });

  it('says so when the video cannot be played', () => {
    (root().querySelector('[data-testid="listing-video-play"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    root().querySelector('video')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root().querySelector('[role="alert"]')).not.toBeNull();
  });

  it('renders nothing when the listing has no video', () => {
    fixture.componentRef.setInput('video', null);
    fixture.detectChanges();
    expect(root().querySelector('[data-testid="listing-video-player"]')).toBeNull();
  });
});
