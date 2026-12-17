// src/app/core/models/property.model.ts
//
// ❌ المشاكل:
//   1. PropertyStatus: يحتوي 'Draft' (غير موجود في API) وكان يفتقد 'Reserved'
//      API spec status values: Available, Reserved, Sold, Rented, Archived
//   2. PropertyFilterDto: يفتقد كثيراً من params الـ API:
//      region, condition, currencyCode, hasBalcony, hasElevator,
//      hasParkingSpace, amenityIds, sortBy, sortDescending
//
// ✅ الإصلاح: مطابقة كاملة مع مواصفات الـ API (قسم 5.2).

export type ListingType = 'ForRent' | 'ForSale' | 'ForRentAndSale' | number | string;

// ✅ إصلاح: إضافة 'Reserved' وحذف 'Draft' (غير موجود في API spec)
export type PropertyStatus =
  | 'Available'
  | 'Reserved'       // ✅ مضاف
  | 'Rented'
  | 'Sold'
  | 'Archived'
  | number
  | string;

// حالة العقار من ناحية الجودة
export type PropertyCondition =
  | 'Unknown'
  | 'New'
  | 'Renovated'
  | 'GoodCondition'
  | 'NeedsRenovation'
  | number
  | string;

export interface PropertyImage {
  id?: string;
  url: string;
  /** Signed watermarked sizes for this photo ("url 480w, url 800w, ..."), supplied by the API on detail and management views. */
  srcSet?: string | null;
  isMain?: boolean;
  altText?: string;
  sortOrder?: number;
}

export interface Amenity {
  id: string;
  name: string;
  icon?: string;
  /** Stable language-neutral key from the API (translated through AMENITIES_CATALOG.*). */
  iconName?: string | null;
}

export interface Property {
  id: string;
  title: string;
  description?: string;
  street?: string;
  city: string;
  region?: string;
  countryCode?: string;
  postalCode?: string;
  // Phase-0, Task 0: structured location + property-type FKs. Optional — old
  // listings created before this feature have none of these set, and the
  // free-text city/region fields keep working exactly as before.
  governorateId?: number | null;
  /** The most specific place of the location catalog (any level, governorate down to street). */
  locationId?: number | null;
  districtId?: number | null;
  // Manual fallback name when districtId has no matching seeded row —
  // submitted automatically as an admin-reviewed LocationSuggestion.
  districtText?: string | null;
  neighborhoodId?: number | null;
  // Manual fallback name when neighborhoodId has no matching seeded row —
  // same LocationSuggestion mechanism as districtText.
  neighborhoodText?: string | null;
  propertyTypeId?: number | null;
  // Phase-0, Task 2: price-history + availability confirmation.
  lastConfirmedAvailableAt?: string | null;
  latitude?: number;
  longitude?: number;
  /** Growth engine P8: the public sees an approximate point (about 500 m) and no street. */
  isLocationApproximate?: boolean;
  /** The owner's choice; only present in the owner's and admins' management views. */
  hideExactLocation?: boolean | null;
  /** Owner is open to negotiating the price. Returned by the detail and management views only (null in lists). */
  isPriceNegotiable?: boolean | null;
  listingType?: ListingType;
  status?: PropertyStatus;
  condition?: PropertyCondition;
  coldRent?: number;
  warmRent?: number;
  purchasePrice?: number;
  deposit?: number;
  additionalCosts?: number;
  currencyCode?: string;
  rooms?: number;
  area?: number;
  // Dynamic listing form (ListingType × PropertyType redesign, Syrian market).
  // Returned as enum-name strings (e.g. "SquareMeter", "GreenDeed") — see
  // PropertyDto on the backend. RentalStartDate/RentalEndDate are 'YYYY-MM-DD'.
  areaUnit?: string;
  floor?: number;
  rentalStartDate?: string | null;
  rentalEndDate?: string | null;
  rentalDurationType?: string | null;
  legalStatus?: string;
  furnishingStatus?: string;
  hasBalcony?: boolean;
  hasElevator?: boolean;
  hasParkingSpace?: boolean;
  heatingType?: number | string;
  energyEfficiency?: number | string;
  images?: PropertyImage[];
  mainImageUrl?: string;
  /** Signed watermarked sizes of the main photo; absent for a legacy public photo (the client builds its own sizes). */
  mainImageSrcSet?: string | null;
  imageUrls?: string[];
  /** Parallel to imageUrls (detail and management views only). */
  imageSrcSets?: (string | null)[];
  amenities?: Amenity[];
  ownerId?: string;
  ownerName?: string;
  // المكتب العقاري الذي نُشر الإعلان تحته. agencyId يأتي دائمًا مع إعلان عضو مكتب، أما بقية الحقول
  // فيملؤها الخادم في القائمة والتفاصيل العامتين فقط وللمكتب الفعّال فقط (null للإعلان الفردي
  // أو للمكتب المعطَّل، وغائبة تمامًا من خادم أقدم) — فكلها اختيارية ولا تُفترض أبدًا.
  agencyId?: string | null;
  agencyName?: string | null;
  agencySlug?: string | null;
  agencyLogoUrl?: string | null;
  agencyRatingAverage?: number | null;
  agencyRatingCount?: number;
  /** True only when the administration has verified the office (detail page only; absent from an older server). */
  agencyIsVerified?: boolean;
  agencyIsFoundingOffice?: boolean;
  /** The office branch the listing is handled from. The name and address come only with the public detail page. */
  agencyBranchId?: string | null;
  agencyBranchName?: string | null;
  agencyBranchAddress?: string | null;
  availableFrom?: string;
  isPublished?: boolean;
  // عدد مشاهدات صفحة الإعلان (منزوع التكرار، من الخادم فقط). غائب من خادم أقدم فلا يُفترض.
  viewCount?: number;
  // أوقفته الإدارة بسبب يراه المالك فقط (QA المرحلة 8، P8-D10). غائبان من خادم أقدم فلا يُفترضان.
  isTakenDown?: boolean;
  takenDownReason?: string | null;
  // التواريخ الثلاثة منفصلة: النشر الأصلي لا يتغير، والتجديد يتغير بالتمديد فقط، وتاريخ التعديل لا يُعرض للمستخدم.
  publishedAt?: string;
  renewedAt?: string | null;
  displayDate?: string | null;
  displayDateKind?: 'renewed' | 'published';
  /** True when the listing has a verified video. Lists carry only this flag; the file reference comes with the detail. */
  hasVideo?: boolean;
  video?: ListingVideo | null;
  expiresAt?: string;
  // إعلان مميّز مدفوع. isFeatured هو القيمة الفعّالة وقت الاستجابة لا العمود الخام:
  // كنس إنهاء التمييز يعمل كل ست ساعات، فبين دورتين قد يبقى العمود true لنافذة انقضت.
  // featuredUntil هو سجلّ ما دُفِع ثمنه ومتى ينتهي.
  isFeatured?: boolean;
  // True on a featured ad in one of the governorates sent as interestGovernorateIds: drives the "in your area" badge.
  matchesInterestArea?: boolean;
  featuredUntil?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

// ✅ إصلاح: PropertyFilterDto مكتمل مع جميع params من API spec (قسم 5.2)
export interface PropertyFilterDto {
  // Pagination
  page?: number;
  pageSize?: number;

  // Free-text keyword search — matched against Title/Description on the backend (Phase 3).
  searchTerm?: string;
  /**
   * A place typed as text (a street, a landmark, a district name that is not in the catalog). Unlike `searchTerm`,
   * where one matching word is enough, every word here must be found in the listing's text.
   */
  placeText?: string;

  // Location
  countryCode?: string;
  city?: string;
  region?: string;         // ✅ مضاف
  // Phase-0, Task 0: structured location + property-type filters.
  governorateId?: number;
  districtId?: number;
  neighborhoodId?: number;
  /** Everything inside this catalog place, however deep (a governorate finds its neighborhoods' listings too). */
  locationId?: number;
  propertyTypeId?: number;

  // Type & Status
  listingType?: string | number;
  status?: string | number;
  condition?: string | number;   // ✅ مضاف

  // Price
  minPrice?: number;
  maxPrice?: number;
  currencyCode?: string;         // ✅ مضاف

  // Size
  minRooms?: number;
  maxRooms?: number;
  minArea?: number;
  maxArea?: number;

  // Floor (0 = ground floor). A listing with no floor on record matches no floor filter.
  /** Lowest floor wanted; with `floorTo` equal to it, one specific floor. */
  floorFrom?: number;
  floorTo?: number;
  /** Let the database pick the highest / lowest floor that exists among the other filters' results. Excludes floorFrom/floorTo. */
  floorMode?: FloorMode;

  // Features
  hasBalcony?: boolean;          // ✅ مضاف
  hasElevator?: boolean;         // ✅ مضاف
  hasParkingSpace?: boolean;     // ✅ مضاف

  // Amenities (multiple IDs)
  amenityIds?: string[];         // ✅ مضاف

  // Owner filter
  ownerId?: string;

  // Agency filter — PropertyFilterDto.AgencyId بالباك اند: إعلانات مكتب واحد
  // (صفحة المكتب العامة). فلتر عرض عام، لا حدّ صلاحيات.
  agencyId?: string;

  // Governorates to favour in the default order, as one comma-separated list of at most three ids ("3,7").
  // Built by InterestAreasService; the server ranks featured ads of these areas first and keeps no record of it.
  interestGovernorateIds?: string;

  // Sorting
  // Values: 'CreatedAt' | 'PurchasePrice' | 'ColdRent' | 'Area'
  // Listing date filter (UTC instants; dateTo exclusive). dateBasis: 'activity' (last renewal, else publication) | 'published'.
  datePreset?: string;
  dateBasis?: string;
  dateFrom?: string;
  dateTo?: string;
  // Values: 'CreatedAt' (default, featured first) | 'Date' (flat; sortDescending=false = oldest first) | 'Price' | ...
  sortBy?: string;               // ✅ مضاف
  sortDescending?: boolean;      // ✅ مضاف

  // Internal (not sent to API)
  isPublished?: boolean;
}

/** PropertyFilterDto.FloorMode: the API reads the name case-insensitively. */
export type FloorMode = 'highest' | 'lowest';

/** GET /api/properties/floors — the floors that exist among the listings matching the list's other filters. */
export interface AvailableFloors {
  min: number | null;
  max: number | null;
  /** One entry per distinct floor, lowest first; `count` is how many listings are on it. */
  floors: { floor: number; count: number }[];
}

// ✅ نموذج إنشاء عقار — مطابق لما يتوقعه الـ Backend
export interface CreatePropertyDto {
  title: string;
  description?: string;
  listingType: ListingType;
  street?: string;
  city: string;
  region?: string | null;
  countryCode: string;
  postalCode?: string | null;
  // Phase-0, Task 0. Not currently used — see PropertySavePayload in
  // property-form.page.ts for the interface actually sent on the wire; kept
  // here in sync anyway since this DTO documents the backend contract.
  governorateId?: number | null;
  locationId?: number | null;
  districtId?: number | null;
  neighborhoodId?: number | null;
  neighborhoodText?: string | null;
  propertyTypeId?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  coldRent?: number | null;
  warmRent?: number | null;
  purchasePrice?: number | null;
  deposit?: number | null;
  additionalCosts?: number | null;
  currencyCode: string;
  rooms?: number | null;
  area?: number | null;
  floor?: number | null;
  hasBalcony: boolean;
  hasElevator: boolean;
  hasParkingSpace: boolean;
  heatingType?: number | string;
  energyEfficiency?: number | string;
  condition?: number | string;
  availableFrom?: string | null;
  amenityIds?: string[] | null;
  // Dynamic listing form (ListingType × PropertyType redesign, Syrian market).
  legalStatus?: number | null;
  areaUnit: number;
  rentalStartDate?: string | null;
  rentalEndDate?: string | null;
  rentalDurationType?: number | null;
  furnishingStatus?: number | null;
}

// Phase-0, Task 4 — advisory duplicate-listing check (GET /properties/check-duplicate).
export interface DuplicateCandidate {
  propertyId: string;
  title: string;
  isSameOwner: boolean;
  matchReason: string;
}

export interface DuplicateCheckResult {
  hasPotentialDuplicates: boolean;
  candidates: DuplicateCandidate[];
}

// ✅ نموذج صور العقار من الـ API
export interface PropertyImageDto {
  Id?: string;
  id?: string;
  Url?: string;
  url?: string;
  IsMain?: boolean;
  isMain?: boolean;
  SortOrder?: number;
  sortOrder?: number;
}

/** The video of a listing, as the detail page and the owner's edit form receive it (verified by the server). */
export interface ListingVideo {
  url: string;
  posterUrl?: string | null;
  durationSeconds?: number | null;
  sizeBytes?: number | null;
}
