import { uiNumberLocale } from '../../core/i18n/ui-language';

/**
 * One rule for "the price of a listing" so Home, the list and the detail page cannot disagree:
 * the purchase price for sales, otherwise the warm rent, otherwise the cold rent. 0 and null both
 * mean "not set".
 */
export function primaryListingPrice(listing: {
  purchasePrice?: number | null;
  warmRent?: number | null;
  coldRent?: number | null;
}): number | null {
  return listing.purchasePrice || listing.warmRent || listing.coldRent || null;
}

/**
 * True when the price a card shows for this listing is a monthly rent: a card picks the sale price first, so a
 * listing without one is shown with its rent, and a rent must never read like a sale price. A combined
 * (rent and sale) listing has a sale price and is shown with it, unchanged.
 */
export function isMonthlyRentPrice(listing: {
  purchasePrice?: number | null;
  warmRent?: number | null;
  coldRent?: number | null;
}): boolean {
  return !listing.purchasePrice && !!(listing.warmRent || listing.coldRent);
}

/**
 * Formats an amount WITH its currency (Intl prints the symbol), so callers must not append the
 * currency code again — doing so rendered "US$1,451 USD".
 */
export function formatListingPrice(
  value: number | null | undefined,
  currencyCode: string | null | undefined,
  maximumFractionDigits = 0
): string {
  if (!value) return '—';

  const currency = currencyCode || 'SYP';

  try {
    return new Intl.NumberFormat(uiNumberLocale(), {
      style: 'currency',
      currency,
      maximumFractionDigits,
      minimumFractionDigits: 0
    }).format(value);
  } catch {
    return `${value.toLocaleString(uiNumberLocale())} ${currency}`;
  }
}
