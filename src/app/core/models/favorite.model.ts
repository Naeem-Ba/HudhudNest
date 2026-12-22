/** Which kind of listing a favorite is. Sale/rent listings and short stays have separate ids, so the kind always travels with the id. */
export type FavoriteListingKind = 'Property' | 'ShortStay';

export interface Favorite {
  id?: string;
  /** The id of the saved listing in its own table (the name predates short stays); read it with `listingKind`. */
  propertyId: string;
  /** Absent from an older API: a sale/rent listing. */
  listingKind?: FavoriteListingKind;
  userId?: string;
  createdAt?: string;
  property?: import('./property.model').Property | FavoriteShortStaySummary;
}

/** What the API sends for a saved short stay (the same `property` object, with the nightly fields filled). */
export interface FavoriteShortStaySummary {
  title: string;
  city: string;
  currencyCode: string;
  mainImageUrl: string | null;
  pricePerNight: number | null;
  capacity: number | null;
  bedrooms: number | null;
}
