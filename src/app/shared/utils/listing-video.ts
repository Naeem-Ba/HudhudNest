/**
 * Listing video helpers (2026-12-02). The browser checks only what it can know cheaply, to save the user a long
 * upload that is bound to fail; the SERVER reads the stored file again and has the last word, so nothing here is a
 * security control. Limits mirror the API's PropertyVideoPolicy: one video, at most 180 seconds, at most
 * 100,000,000 bytes, MP4 (H.264 + AAC).
 */
export const LISTING_VIDEO_MAX_BYTES = 100_000_000;
export const LISTING_VIDEO_MAX_SECONDS = 180;

/** Error codes shared with the API (errorCodes.Video / code). Each has a translation under LISTING_VIDEO.ERRORS. */
export type ListingVideoErrorCode =
  | 'VIDEO_BAD_FORMAT'
  | 'VIDEO_BAD_CODEC'
  | 'VIDEO_TOO_LARGE'
  | 'VIDEO_TOO_LONG'
  | 'VIDEO_UNREADABLE'
  | 'VIDEO_NOT_UPLOADED'
  | 'VIDEO_UPLOAD_LIMIT_REACHED'
  | 'VIDEO_UPLOAD_FAILED'
  | 'VIDEO_NETWORK'
  | 'VIDEO_UNSUPPORTED_IPHONE';

const KNOWN_CODES: ReadonlySet<string> = new Set([
  'VIDEO_BAD_FORMAT', 'VIDEO_BAD_CODEC', 'VIDEO_TOO_LARGE', 'VIDEO_TOO_LONG', 'VIDEO_UNREADABLE',
  'VIDEO_NOT_UPLOADED', 'VIDEO_UPLOAD_LIMIT_REACHED', 'VIDEO_UPLOAD_FAILED', 'VIDEO_NETWORK', 'VIDEO_UNSUPPORTED_IPHONE'
]);

export class ListingVideoError extends Error {
  constructor(readonly code: ListingVideoErrorCode | 'ABORTED') {
    super(code);
  }
}

/** The first checks on a chosen file, by what the browser already knows. Null means "worth uploading". */
export function checkVideoFile(file: Pick<File, 'name' | 'type' | 'size'>): ListingVideoErrorCode | null {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();

  // iPhones record H.265 in a .mov by default: say so, because "wrong format" would leave the user stuck.
  if (type === 'video/quicktime' || name.endsWith('.mov')) return 'VIDEO_UNSUPPORTED_IPHONE';

  const isMp4 = type === 'video/mp4' || (type === '' && name.endsWith('.mp4'));
  if (!isMp4) return 'VIDEO_BAD_FORMAT';

  if (file.size > LISTING_VIDEO_MAX_BYTES) return 'VIDEO_TOO_LARGE';
  if (file.size <= 0) return 'VIDEO_UNREADABLE';
  return null;
}

/** Duration in seconds read by the browser from the file itself, or null when this browser cannot read it. */
export function readVideoDuration(objectUrl: string, timeoutMs = 8000): Promise<number | null> {
  return new Promise(resolve => {
    const probe = document.createElement('video');
    let settled = false;
    const finish = (value: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      probe.removeAttribute('src');
      probe.load();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    probe.preload = 'metadata';
    probe.muted = true;
    probe.onloadedmetadata = () => finish(Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : null);
    probe.onerror = () => finish(null);
    probe.src = objectUrl;
  });
}

/** Turns what the API (or the store) answered into one code the field can translate. */
export function videoErrorCodeOf(error: unknown): ListingVideoErrorCode {
  if (error instanceof ListingVideoError && error.code !== 'ABORTED') return error.code;
  const e = error as { status?: number; error?: { code?: string; errorCodes?: Record<string, string[] | undefined> } } | null;
  const fromBody = e?.error?.code ?? Object.values(e?.error?.errorCodes ?? {}).flat().find(Boolean);
  if (fromBody && KNOWN_CODES.has(fromBody)) return fromBody as ListingVideoErrorCode;
  if (e?.status === 0) return 'VIDEO_NETWORK';
  return 'VIDEO_UPLOAD_FAILED';
}

/** The fields the API signed for one upload; the browser sends exactly these and nothing else. */
export interface VideoUploadTicket {
  uploadUrl: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  publicId: string;
  allowedFormats: string;
}

export interface VideoUploadHandle {
  promise: Promise<void>;
  abort(): void;
}

/**
 * Sends the file straight to the media store with the signed ticket, reporting progress. XMLHttpRequest on purpose:
 * HttpClient would pass through the app's interceptors and attach the user's access token to a request for a third
 * party, and upload progress with cancel is simpler here.
 */
export function uploadVideoToStore(
  ticket: VideoUploadTicket,
  file: File,
  onProgress: (fraction: number) => void,
  xhr: XMLHttpRequest = new XMLHttpRequest()
): VideoUploadHandle {
  const promise = new Promise<void>((resolve, reject) => {
    const body = new FormData();
    body.append('api_key', ticket.apiKey);
    body.append('timestamp', String(ticket.timestamp));
    body.append('signature', ticket.signature);
    body.append('public_id', ticket.publicId);
    body.append('allowed_formats', ticket.allowedFormats);
    body.append('file', file);

    xhr.open('POST', ticket.uploadUrl);
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else {
        reject(new ListingVideoError(xhr.status === 413 ? 'VIDEO_TOO_LARGE' : 'VIDEO_UPLOAD_FAILED'));
      }
    };
    xhr.onerror = () => reject(new ListingVideoError('VIDEO_NETWORK'));
    xhr.ontimeout = () => reject(new ListingVideoError('VIDEO_NETWORK'));
    xhr.onabort = () => reject(new ListingVideoError('ABORTED'));
    xhr.send(body);
  });
  return { promise, abort: () => xhr.abort() };
}

/** "1:35" for 95 seconds. */
export function formatVideoDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Size in MB with one decimal ("27.4"), decimal megabytes like the 100 MB limit itself. */
export function formatVideoSizeMb(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}
