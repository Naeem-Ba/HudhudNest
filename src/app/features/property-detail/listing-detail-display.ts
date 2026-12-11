// Pure display rules of the property detail page (sale and long-term rent), kept out of the template so each
// rule is unit-tested: which rent label goes with which amount, whether the ownership row shows, whether the
// "negotiable" note has a price to be attached to, and the floor (0 is the ground floor, not "no floor").
import type { Property } from '../../core/models/property.model';

type PriceFields = Pick<Property, 'listingType' | 'purchasePrice' | 'warmRent' | 'coldRent' | 'isPriceNegotiable'>;

export function isSaleType(listingType: Property['listingType']): boolean {
  return listingType === 'ForSale' || listingType === 'ForRentAndSale';
}

export function isRentType(listingType: Property['listingType']): boolean {
  return listingType === 'ForRent' || listingType === 'ForRentAndSale';
}

/**
 * The monthly amount shown under the headline and its label. The all-inclusive rent when the owner entered it,
 * otherwise the base rent under ITS OWN name: the base rent must never be presented as all-inclusive (the owner
 * only has to enter the base rent). `amount` is null when neither is set.
 */
export function rentHeadline(p: Pick<Property, 'warmRent' | 'coldRent'>): { labelKey: string; amount: number | null } {
  if (p.warmRent) return { labelKey: 'PROPERTY.WARM_RENT', amount: p.warmRent };
  return { labelKey: 'PROPERTY.COLD_RENT', amount: p.coldRent || null };
}

/**
 * True when the listing has a rent to show: 0 and null both mean "not set" (see primaryListingPrice), so an old
 * rental without any rent value shows no rent block at all instead of a label, a dash and "/ month".
 */
export function hasRentPrice(p: Pick<Property, 'warmRent' | 'coldRent'>): boolean {
  return rentHeadline(p).amount !== null;
}

/** True when the "price negotiable" note has a real price (of a type the listing is offered as) to qualify. */
export function showNegotiable(p: PriceFields): boolean {
  if (!p.isPriceNegotiable) return false;
  return (isSaleType(p.listingType) && !!p.purchasePrice) || (isRentType(p.listingType) && !!(p.warmRent || p.coldRent));
}

const OWNERSHIP_KEYS = new Set([
  'GREENDEED', 'YOUTHHOUSING', 'SHARES', 'NOTARY', 'COURTJUDGMENT',
  'INHERITANCEDOCUMENT', 'PLEDGE', 'ASSOCIATIONTRANSFER', 'UNKNOWN'
]);

/**
 * Translation key of the ownership type for a listing that is offered for sale; null for a pure rental (the form
 * does not ask it there, so the stored "Unknown" would be a default, not an answer) and for a value this build
 * does not know. "Unknown" IS shown on a sale: the owner may declare it, and hiding it would hide that.
 */
export function ownershipLabelKey(p: Pick<Property, 'listingType' | 'legalStatus'>): string | null {
  if (!isSaleType(p.listingType) || !p.legalStatus) return null;
  const key = String(p.legalStatus).toUpperCase();
  return OWNERSHIP_KEYS.has(key) ? `PROPERTY_FORM.OWNERSHIP_${key}` : null;
}

/** 0 is the ground floor; only null/undefined mean "no floor". */
export function hasFloor(p: Pick<Property, 'floor'>): boolean {
  return p.floor !== undefined && p.floor !== null;
}

const RENTAL_DURATION_KEYS: Record<string, string> = {
  SIXMONTHS: 'PROPERTY_FORM.RENTAL_DURATION_SIX_MONTHS',
  ONEYEAR: 'PROPERTY_FORM.RENTAL_DURATION_ONE_YEAR',
  CUSTOM: 'PROPERTY_FORM.RENTAL_DURATION_CUSTOM'
};

export function rentalDurationKey(p: Pick<Property, 'rentalDurationType'>): string | null {
  return p.rentalDurationType ? RENTAL_DURATION_KEYS[String(p.rentalDurationType).toUpperCase()] ?? null : null;
}

/**
 * Furnishing is stored with a DEFAULT of "Unfurnished" (entity and DB), so a stored "Unfurnished" cannot be told
 * apart from "never answered" and is not shown as if the owner had confirmed it. Furnished / semi-furnished can
 * only come from an explicit choice, so those two are shown.
 */
export function furnishingLabelKey(p: Pick<Property, 'furnishingStatus'>): string | null {
  const key = String(p.furnishingStatus ?? '').toUpperCase();
  return key === 'FURNISHED' || key === 'SEMIFURNISHED' ? `PROPERTY_FORM.FURNISHING_${key}` : null;
}

// Backend HeatingType: the DTO returns the enum NAME, older payloads the number (0 = Unknown, the default).
const HEATING_BY_NAME: Record<string, string> = {
  CENTRAL: 'HEATING.CENTRAL', GAS: 'HEATING.GAS', ELECTRIC: 'HEATING.ELECTRIC', FLOORHEATING: 'HEATING.FLOOR',
  OIL: 'HEATING.OIL', FIREPLACE: 'HEATING.FIREPLACE', SOLAR: 'HEATING.SOLAR', HEATPUMP: 'HEATING.HEAT_PUMP'
};
const HEATING_NAME_BY_ID = ['UNKNOWN', 'CENTRAL', 'GAS', 'ELECTRIC', 'FLOORHEATING', 'OIL', 'FIREPLACE', 'SOLAR', 'HEATPUMP'];

/** Heating type for display; null for Unknown (the default, so not an answer) and for a value this build does not know. */
export function heatingLabelKey(p: Pick<Property, 'heatingType'>): string | null {
  const raw = p.heatingType;
  if (raw === undefined || raw === null || raw === '') return null;
  const name = typeof raw === 'number' || /^\d+$/.test(String(raw))
    ? HEATING_NAME_BY_ID[Number(raw)]
    : String(raw).toUpperCase();
  return name ? HEATING_BY_NAME[name] ?? null : null;
}

/**
 * The deposit (Kaution) belongs to a rental. The sale form's "deposit" input writes the very same column, and no
 * document proves it means earnest money, so it is never shown under that name on a sale (the data is kept).
 */
export function showRentDeposit(p: Pick<Property, 'listingType' | 'deposit'>): boolean {
  return isRentType(p.listingType) && !!p.deposit;
}
