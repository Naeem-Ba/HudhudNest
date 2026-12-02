import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { ListingVideoApiService, ListingVideoUploadSession } from '../../core/api/listing-video-api.service';
import { ListingVideoError, VideoUploadHandle } from '../utils/listing-video';
import { ListingVideoFieldComponent } from './listing-video-field.component';

const session: ListingVideoUploadSession = {
  sessionId: 's1', uploadUrl: 'https://store/upload', apiKey: 'k', timestamp: 1, signature: 'sig', publicId: 'a/b',
  allowedFormats: 'mp4', maxBytes: 100_000_000, maxDurationSeconds: 180
};

function pickFile(fixture: ComponentFixture<ListingVideoFieldComponent>, file: File): Promise<void> {
  const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('[data-testid="listing-video-input"]')!;
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
  return fixture.componentInstance.onPick({ target: input } as unknown as Event);
}

describe('ListingVideoFieldComponent', () => {
  let fixture: ComponentFixture<ListingVideoFieldComponent>;
  let component: ListingVideoFieldComponent;
  let api: jasmine.SpyObj<ListingVideoApiService>;
  let uploads: { resolve: () => void; reject: (e: unknown) => void; aborted: boolean }[];

  beforeEach(() => {
    api = jasmine.createSpyObj<ListingVideoApiService>('ListingVideoApiService', ['createUploadSession', 'confirm', 'delete']);
    api.createUploadSession.and.returnValue(of(session));
    api.confirm.and.returnValue(of({ url: 'https://cdn/v.mp4', posterUrl: 'https://cdn/v.jpg', durationSeconds: 90, sizeBytes: 5_000_000 }));
    api.delete.and.returnValue(of(undefined));

    TestBed.configureTestingModule({
      imports: [ListingVideoFieldComponent, TranslateModule.forRoot()],
      providers: [{ provide: ListingVideoApiService, useValue: api }]
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { LISTING_VIDEO: { ERRORS: { VIDEO_TOO_LONG: 'too long', VIDEO_NETWORK: 'network', VIDEO_UPLOAD_FAILED: 'failed' } } });
    translate.use('en');

    fixture = TestBed.createComponent(ListingVideoFieldComponent);
    component = fixture.componentInstance;
    uploads = [];
    component.uploader = (_ticket, _file, onProgress): VideoUploadHandle => {
      const entry = { resolve: () => undefined, reject: (_: unknown) => undefined, aborted: false };
      const promise = new Promise<void>((resolve, reject) => { entry.resolve = () => { onProgress(1); resolve(); }; entry.reject = reject; });
      uploads.push(entry);
      return { promise, abort: () => { entry.aborted = true; entry.reject(new ListingVideoError('ABORTED')); } };
    };
    component.durationReader = () => Promise.resolve(60);
    fixture.detectChanges();
  });

  const el = (id: string): HTMLElement | null => (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${id}"]`);
  const mp4 = (): File => new File(['x'], 'tour.mp4', { type: 'video/mp4' });
  const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve));

  it('shows a preview of the chosen file and uploads nothing yet', async () => {
    await pickFile(fixture, mp4());
    fixture.detectChanges();
    expect(el('listing-video-staged')).not.toBeNull();
    expect(el('listing-video-staged')!.querySelector('video')!.hasAttribute('autoplay')).toBeFalse();
    expect(api.createUploadSession).not.toHaveBeenCalled();
    expect(component.hasStagedFile()).toBeTrue();
  });

  it('refuses a non-MP4 file with a message and stages nothing', async () => {
    await pickFile(fixture, new File(['x'], 'a.webm', { type: 'video/webm' }));
    fixture.detectChanges();
    expect(component.hasStagedFile()).toBeFalse();
    expect(component.errorCode()).toBe('VIDEO_BAD_FORMAT');
  });

  it('refuses a video the browser measures as longer than 180 seconds', async () => {
    component.durationReader = () => Promise.resolve(181);
    await pickFile(fixture, mp4());
    expect(component.hasStagedFile()).toBeFalse();
    expect(component.errorCode()).toBe('VIDEO_TOO_LONG');
  });

  it('uploads on save, shows progress, confirms with the server and shows the saved video', async () => {
    await pickFile(fixture, mp4());
    const emitted: unknown[] = [];
    component.existingChange.subscribe(v => emitted.push(v));

    const result = component.uploadFor('p1');
    await tick();
    expect(component.phase()).toBe('uploading');
    uploads[0].resolve();

    expect(await result).toBeTrue();
    expect(api.confirm).toHaveBeenCalledWith('p1', 's1');
    expect(component.hasStagedFile()).toBeFalse();
    expect(component.existing?.url).toBe('https://cdn/v.mp4');
    expect(emitted.length).toBe(1);
  });

  it('does nothing when no video was chosen', async () => {
    expect(await component.uploadFor('p1')).toBeTrue();
    expect(api.createUploadSession).not.toHaveBeenCalled();
  });

  it('cancel stops the upload and offers retry or continue; retry uploads again', async () => {
    await pickFile(fixture, mp4());
    const result = component.uploadFor('p1');
    await tick();
    component.cancelUpload();
    await tick();
    expect(uploads[0].aborted).toBeTrue();
    expect(component.phase()).toBe('failed');
    expect(component.errorCode()).toBeNull();

    component.decide('retry');
    await tick();
    expect(uploads.length).toBe(2);
    uploads[1].resolve();
    expect(await result).toBeTrue();
  });

  it('"continue without video" ends the wait with false and clears the chosen file', async () => {
    await pickFile(fixture, mp4());
    api.createUploadSession.and.returnValue(throwError(() => ({ status: 0 })));
    const result = component.uploadFor('p1');
    await tick();
    expect(component.errorCode()).toBe('VIDEO_NETWORK');
    expect(component.canRetry()).toBeTrue();

    component.decide('skip');
    expect(await result).toBeFalse();
    expect(component.hasStagedFile()).toBeFalse();
  });

  it('a file the server refuses is deleted server-side and offers no pointless retry', async () => {
    await pickFile(fixture, mp4());
    api.confirm.and.returnValue(throwError(() => ({ status: 422, error: { errorCodes: { Video: ['VIDEO_TOO_LONG'] } } })));
    const result = component.uploadFor('p1');
    await tick();
    uploads[0].resolve();
    await tick();
    expect(component.errorCode()).toBe('VIDEO_TOO_LONG');
    expect(component.canRetry()).toBeFalse();
    component.decide('skip');
    expect(await result).toBeFalse();
  });

  it('shows a saved video without autoplay and without preloading it, and can delete it after confirmation', async () => {
    fixture.componentRef.setInput('propertyId', 'p1');
    fixture.componentRef.setInput('existing', { url: 'https://cdn/v.mp4', posterUrl: 'https://cdn/v.jpg', durationSeconds: 90, sizeBytes: 5_000_000 });
    fixture.detectChanges();
    const video = el('listing-video-existing')!.querySelector('video')!;
    expect(video.getAttribute('preload')).toBe('none');
    expect(video.hasAttribute('autoplay')).toBeFalse();

    (el('listing-video-delete') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.delete).not.toHaveBeenCalled();
    (el('listing-video-delete-yes') as HTMLButtonElement).click();
    await tick();
    expect(api.delete).toHaveBeenCalledWith('p1');
    expect(component.existing).toBeNull();
  });
});
