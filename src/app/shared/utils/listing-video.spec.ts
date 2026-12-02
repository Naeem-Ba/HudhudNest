import {
  LISTING_VIDEO_MAX_BYTES, ListingVideoError, checkVideoFile, formatVideoDuration, formatVideoSizeMb, uploadVideoToStore, videoErrorCodeOf
} from './listing-video';

const mp4 = (size = 1_000_000, name = 'tour.mp4', type = 'video/mp4') => ({ name, type, size });

describe('checkVideoFile', () => {
  it('accepts an MP4 within the size limit', () => {
    expect(checkVideoFile(mp4())).toBeNull();
  });

  it('accepts exactly 100,000,000 bytes and refuses one byte more', () => {
    expect(checkVideoFile(mp4(LISTING_VIDEO_MAX_BYTES))).toBeNull();
    expect(checkVideoFile(mp4(LISTING_VIDEO_MAX_BYTES + 1))).toBe('VIDEO_TOO_LARGE');
  });

  it('accepts an .mp4 whose type the browser left empty', () => {
    expect(checkVideoFile(mp4(1000, 'a.MP4', ''))).toBeNull();
  });

  it('points iPhone MOV/HEVC files to the camera setting instead of a plain "wrong format"', () => {
    expect(checkVideoFile(mp4(1000, 'IMG_1.MOV', 'video/quicktime'))).toBe('VIDEO_UNSUPPORTED_IPHONE');
    expect(checkVideoFile(mp4(1000, 'IMG_1.mov', ''))).toBe('VIDEO_UNSUPPORTED_IPHONE');
  });

  it('refuses other formats and empty files', () => {
    expect(checkVideoFile(mp4(1000, 'a.webm', 'video/webm'))).toBe('VIDEO_BAD_FORMAT');
    expect(checkVideoFile(mp4(1000, 'a.jpg', 'image/jpeg'))).toBe('VIDEO_BAD_FORMAT');
    expect(checkVideoFile(mp4(0))).toBe('VIDEO_UNREADABLE');
  });
});

describe('videoErrorCodeOf', () => {
  it('reads the stable code from a 422 body', () => {
    expect(videoErrorCodeOf({ status: 422, error: { errorCodes: { Video: ['VIDEO_TOO_LONG'] } } })).toBe('VIDEO_TOO_LONG');
  });

  it('reads the code of a 409', () => {
    expect(videoErrorCodeOf({ status: 409, error: { code: 'VIDEO_UPLOAD_LIMIT_REACHED' } })).toBe('VIDEO_UPLOAD_LIMIT_REACHED');
  });

  it('treats status 0 as a network problem and anything unknown as a failed upload', () => {
    expect(videoErrorCodeOf({ status: 0 })).toBe('VIDEO_NETWORK');
    expect(videoErrorCodeOf({ status: 500, error: { code: 'SOMETHING_ELSE' } })).toBe('VIDEO_UPLOAD_FAILED');
    expect(videoErrorCodeOf(null)).toBe('VIDEO_UPLOAD_FAILED');
  });

  it('passes through the code of an upload error', () => {
    expect(videoErrorCodeOf(new ListingVideoError('VIDEO_NETWORK'))).toBe('VIDEO_NETWORK');
  });
});

describe('formatting', () => {
  it('formats duration and size', () => {
    expect(formatVideoDuration(95)).toBe('1:35');
    expect(formatVideoDuration(180)).toBe('3:00');
    expect(formatVideoDuration(4.4)).toBe('0:04');
    expect(formatVideoSizeMb(27_400_000)).toBe('27.4');
  });
});

describe('uploadVideoToStore', () => {
  class FakeXhr {
    upload: { onprogress?: (e: unknown) => void } = {};
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    ontimeout?: () => void;
    status = 200;
    opened?: { method: string; url: string };
    body?: FormData;
    aborted = false;
    open(method: string, url: string): void { this.opened = { method, url }; }
    send(body: FormData): void { this.body = body; }
    abort(): void { this.aborted = true; this.onabort?.(); }
  }

  const ticket = { uploadUrl: 'https://api.cloudinary.com/v1_1/x/video/upload', apiKey: 'k', timestamp: 123, signature: 's', publicId: 'a/b', allowedFormats: 'mp4' };
  const file = new File(['x'], 'v.mp4', { type: 'video/mp4' });

  it('sends exactly the signed fields plus the file, to the store, and reports progress', async () => {
    const xhr = new FakeXhr();
    const seen: number[] = [];
    const handle = uploadVideoToStore(ticket, file, f => seen.push(f), xhr as unknown as XMLHttpRequest);

    expect(xhr.opened).toEqual({ method: 'POST', url: ticket.uploadUrl });
    expect([...xhr.body!.keys()].sort()).toEqual(['allowed_formats', 'api_key', 'file', 'public_id', 'signature', 'timestamp']);
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 });
    xhr.onload?.();
    await handle.promise;
    expect(seen).toEqual([0.5, 1]);
  });

  it('rejects with a code on a refused upload and on a lost connection', async () => {
    const refused = new FakeXhr();
    const a = uploadVideoToStore(ticket, file, () => undefined, refused as unknown as XMLHttpRequest);
    refused.status = 400;
    refused.onload?.();
    await expectAsync(a.promise).toBeRejectedWith(jasmine.objectContaining({ code: 'VIDEO_UPLOAD_FAILED' }));

    const dropped = new FakeXhr();
    const b = uploadVideoToStore(ticket, file, () => undefined, dropped as unknown as XMLHttpRequest);
    dropped.onerror?.();
    await expectAsync(b.promise).toBeRejectedWith(jasmine.objectContaining({ code: 'VIDEO_NETWORK' }));
  });

  it('can be cancelled', async () => {
    const xhr = new FakeXhr();
    const handle = uploadVideoToStore(ticket, file, () => undefined, xhr as unknown as XMLHttpRequest);
    handle.abort();
    expect(xhr.aborted).toBeTrue();
    await expectAsync(handle.promise).toBeRejectedWith(jasmine.objectContaining({ code: 'ABORTED' }));
  });
});
