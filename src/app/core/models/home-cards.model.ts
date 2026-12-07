// =============================================================
// src/app/core/models/home-cards.model.ts
//
// Shapes of GET /api/home-cards (what the home page receives) and of /api/admin/home-cards (what the marketing team
// edits). The same HomeSlide shape drives the visitor's carousel and the admin's preview, so a preview is exactly what a
// visitor gets. camelCase straight from the API.
// =============================================================

export type HomeSlideKind = 'property' | 'promo';

/** Why a listing card is in the carousel (translated by HOME.cards.reason.*). */
export type HomeSlideReason =
  | 'featured_in_area'
  | 'featured'
  | 'match_search'
  | 'match_saved_search'
  | 'match_last_area'
  | 'near_you'
  | 'match_area'
  | 'latest'
  | 'campaign';

export type HomeCardBadge = 'None' | 'New' | 'Service' | 'Feature' | 'Campaign' | 'Offer' | 'Invitation';
export type HomeCardLanguage = 'ar' | 'en' | 'de' | 'tr';
export const HOME_CARD_LANGUAGES: readonly HomeCardLanguage[] = ['ar', 'en', 'de', 'tr'];

export interface HomePropertySlide {
  id: string;
  title: string;
  listingType: string;
  propertyTypeId: number | null;
  governorateId: number | null;
  districtId: number | null;
  neighborhoodId: number | null;
  mainImageUrl: string | null;
  price: number | null;
  currencyCode: string;
  priceIsMonthly: boolean;
  area: number | null;
  rooms: number | null;
  isFeatured: boolean;
  tier: string;
}

export interface HomePromoSlide {
  id: string;
  badge: HomeCardBadge;
  imageUrl: string | null;
  title: string;
  description: string;
  ctaLabel: string | null;
  linkUrl: string | null;
  linkIsExternal: boolean;
  language: string;
}

export interface HomeSlide {
  kind: HomeSlideKind;
  id: string;
  reason: HomeSlideReason | string;
  property: HomePropertySlide | null;
  promo: HomePromoSlide | null;
}

export interface HomeCardsResponse {
  slides: HomeSlide[];
  rotationSeconds: number;
  interestSource: 'None' | 'CurrentSearch' | 'SavedSearch' | 'LastSearchArea' | 'DeviceLocation' | 'DefaultArea' | string;
  generatedAtUtc: string;
}

/** What the home page sends. Every part is optional; the server drops what it cannot use. */
export interface HomeCardsQuery {
  language: string;
  device: 'mobile' | 'tablet' | 'desktop';
  governorateId?: number | null;
  propertyTypeId?: number | null;
  /** 1 = ForRent, 2 = ForSale (the API's enum values). */
  listingType?: number | null;
  maxPrice?: number | null;
  lastGovernorateId?: number | null;
  /** Rounded to two decimals (about 1 km) and sent only after the visitor allowed it. */
  latitude?: number | null;
  longitude?: number | null;
}

export type HomeCardEventKind = 'impression' | 'click';

// ── Admin ───────────────────────────────────────────────────────────────────────

export type HomeCardStatus = 'Draft' | 'Published' | 'Paused' | 'Archived';
export type HomeCardEffectiveStatus = 'Draft' | 'Scheduled' | 'Published' | 'Paused' | 'Expired' | 'Archived';
export type HomeCardAudience = 'Everyone' | 'SignedIn' | 'Guests' | 'Offices' | 'Agents';
export type HomeCardIntent = 'Sale' | 'Rent' | 'ShortStay';

export interface HomeCardTranslation {
  language: string;
  title: string;
  description: string;
  ctaLabel: string | null;
  /**
   * Request: true asks the server to translate this language from the Arabic text (the text sent is ignored).
   * Response: true says the stored text was machine-translated (false = typed by a person).
   */
  isAuto?: boolean;
}

export interface HomeCardTotals {
  impressions: number;
  clicks: number;
  ctr: number;
}

export interface AdminHomeCard {
  id: string;
  status: HomeCardStatus;
  effectiveStatus: HomeCardEffectiveStatus;
  priority: number;
  startsAtUtc: string | null;
  endsAtUtc: string | null;
  timeZoneId: string;
  accountAudience: HomeCardAudience;
  intents: HomeCardIntent[];
  targetGovernorateIds: number[];
  badge: HomeCardBadge;
  imageUrl: string | null;
  linkUrl: string | null;
  showCta: boolean;
  translations: HomeCardTranslation[];
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Codes explaining why Publish would be refused right now (empty = ready). */
  publishProblems: string[];
  totals: HomeCardTotals;
}

export interface HomeCardUpsert {
  priority: number;
  startsAtUtc: string | null;
  endsAtUtc: string | null;
  timeZoneId: string | null;
  accountAudience: HomeCardAudience;
  intents: HomeCardIntent[];
  targetGovernorateIds: number[];
  badge: HomeCardBadge;
  linkUrl: string | null;
  showCta: boolean;
  translations: HomeCardTranslation[];
}

export interface HomeCardStatsRow {
  key: string;
  impressions: number;
  clicks: number;
  ctr: number;
}

export interface HomeCardStats {
  homeCardId: string;
  totals: HomeCardTotals;
  daily: { day: string; impressions: number; clicks: number }[];
  byLanguage: HomeCardStatsRow[];
  byDevice: HomeCardStatsRow[];
  byGovernorate: HomeCardStatsRow[];
}

export type HomeCardTransition = 'publish' | 'pause' | 'archive' | 'unarchive';
