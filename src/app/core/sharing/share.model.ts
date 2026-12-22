// =============================================================
// src/app/core/sharing/share.model.ts
//
// Social Sharing & Distribution — shared types for the sharing layer.
// Mirrors HudhudNestApi.Domain.Listings.Enums.SharePlatform exactly (string values match the
// backend's [HttpPost("{id}/share-events")] JSON contract — see
// PropertyShareEventsApiService). Keeping the two in sync is a deliberate manual mirror, the
// same convention this codebase already uses for every other DTO shared across the two repos
// (see e.g. ListingExtensionQuote in property-api.service.ts).
// =============================================================

import { Property } from '../models/property.model';

/** One distribution channel a visitor can use to share a property listing. */
export enum SharePlatform {
  Facebook = 'Facebook',
  WhatsApp = 'WhatsApp',
  Telegram = 'Telegram',
  /** Device-native share sheet (Web Share API today; a Capacitor Share plugin could replace it later). */
  Native = 'Native',
  CopyLink = 'CopyLink',
  Other = 'Other'
}

/**
 * What the share sheet needs to know about a short-stay listing, and nothing more. A short stay is its own kind of
 * listing with its own page (/short-stay/:id), so it is NOT squeezed into the Property shape: the same share stack
 * (providers, sheet, link field) is reused, only the URL, the text and the tracking differ.
 */
export interface ShortStayShareSubject {
  readonly kind: 'short-stay';
  readonly id: string;
  readonly title: string;
  readonly city: string | null;
  readonly governorateId?: number | null;
  readonly fromPricePerNight: number | null;
  readonly currencyCode: string | null;
  readonly capacity: number | null;
  readonly bedrooms: number | null;
  readonly mainImageUrl: string | null;
  /** `false` (or a take-down) makes the listing unshareable; absent counts as published. */
  readonly isPublished?: boolean;
  readonly isTakenDown?: boolean;
}

/** Anything the share stack can share: a sale/rent property or a short stay. */
export type ShareSubject = Property | ShortStayShareSubject;

export function isShortStaySubject(subject: ShareSubject | null | undefined): subject is ShortStayShareSubject {
  return !!subject && (subject as ShortStayShareSubject).kind === 'short-stay';
}

/** Builds the share subject from a short-stay card/summary or from the full detail record. */
export function toShortStayShareSubject(source: {
  id: string;
  title: string;
  city?: string | null;
  governorateId?: number | null;
  currencyCode?: string | null;
  capacity?: number | null;
  bedrooms?: number | null;
  isPublished?: boolean;
  isTakenDown?: boolean;
  fromPricePerNight?: number | null;
  mainPhotoUrl?: string | null;
  photoUrls?: string[];
  roomTypes?: { basePricePerNight: number; isActive: boolean }[];
}): ShortStayShareSubject {
  const prices = (source.roomTypes ?? []).filter(r => r.isActive && r.basePricePerNight > 0).map(r => r.basePricePerNight);
  return {
    kind: 'short-stay',
    id: source.id,
    title: source.title,
    city: source.city ?? null,
    governorateId: source.governorateId ?? null,
    fromPricePerNight: source.fromPricePerNight ?? (prices.length ? Math.min(...prices) : null),
    currencyCode: source.currencyCode ?? null,
    capacity: source.capacity ?? null,
    bedrooms: source.bedrooms ?? null,
    mainImageUrl: source.mainPhotoUrl ?? source.photoUrls?.[0] ?? null,
    isPublished: source.isPublished,
    isTakenDown: source.isTakenDown
  };
}

/** The minimal, non-sensitive content a ShareProvider needs to build a share action. */
export interface ShareableContent {
  /** Property title, e.g. "شقة للبيع في طرطوس". */
  readonly title: string;
  /** Short human-readable summary line (area • rooms • price • "شاهد الإعلان على..."). */
  readonly text: string;
  /** Canonical public URL — see PropertyShareUrlService.getPropertyPublicUrl(). Never internal. */
  readonly url: string;
}

/** The public summary shown in the share sheet (and nothing else about the listing). */
export interface SharePreview {
  readonly title: string;
  readonly price: string | null;
  readonly location: string | null;
  readonly imageUrl: string | null;
}

/** Outcome of a single share attempt. Always reflects what actually happened — never claims a
 *  share/publish succeeded when the only thing that happened is a share-intent link was opened. */
export interface ShareResult {
  readonly success: boolean;
  readonly platform: SharePlatform;
  /** True when the user deliberately dismissed a native share sheet — never surfaced as an error. */
  readonly cancelled?: boolean;
  readonly errorCode?: string;
  /** i18n key (e.g. 'SHARE.ERROR_POPUP_BLOCKED') for a non-technical, user-facing toast message.
   *  Providers never translate it themselves (they have no template/pipe context) — the
   *  component displaying the result runs it through TranslateService. */
  readonly message?: string;
}

/**
 * One sharing channel. Adding a new platform means adding one class implementing this
 * interface and registering it with SocialShareService — nothing else (not the UI, not
 * PropertyDetailPage) needs to change. See docs/social-sharing.md for the walkthrough.
 */
export interface ShareProvider {
  readonly platform: SharePlatform;
  /** i18n key for the share-sheet button label, e.g. 'SHARE.WHATSAPP' — resolved via
   *  TranslateModule in the template, never a hardcoded string (the UI must work in ar/en/de). */
  readonly labelKey: string;
  /** Whether this provider can run in the current environment/browser right now. */
  isAvailable(): boolean;
  share(content: ShareableContent): Promise<ShareResult>;
}
