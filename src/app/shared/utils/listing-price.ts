import { currentUiLanguage, uiNumberLocale } from '../../core/i18n/ui-language';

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

// Unicode "left-to-right isolate" / "pop directional isolate": the amount is laid out as its own left-to-right
// run and cannot be reordered by the Arabic text around it.
const LRI = '\u2066';
const PDI = '\u2069';

/**
 * In an Arabic (right-to-left) page the currency symbol and the digits of "850 US$" were reordered by the
 * surrounding text and showed as "$US 850" (a negative amount as "$850 US"). Isolating the amount fixes every
 * place that shows a price at once, in HTML text, marker labels and the print page alike. Left-to-right
 * languages are untouched: they need nothing, and their strings stay exactly as Intl formats them.
 */
function isolateForArabic(text: string): string {
  const language = currentUiLanguage();
  return language === 'en' || language === 'de' || language === 'tr' ? text : `${LRI}${text}${PDI}`;
}

/**
 * Formats an amount WITH its currency (Intl prints the symbol), so callers must not append the
 * currency code again — doing so rendered "US$1,451 USD".
 *
 * `maximumFractionDigits` is 0 for sale and rent prices (whole currency units, unchanged). A caller that shows
 * cents (short-stay nightly prices, fees and totals) passes 2: a whole amount then has no decimals ("$15") and
 * any other amount has exactly two ("$15.50", never "$15.5"). Whole is judged after rounding to those digits,
 * so 15.001 is "$15", not "$15.00".
 */
export function formatListingPrice(
  value: number | null | undefined,
  currencyCode: string | null | undefined,
  maximumFractionDigits = 0
): string {
  if (!value) return '—';

  const currency = currencyCode || 'SYP';
  const factor = 10 ** maximumFractionDigits;
  const isWhole = Number.isInteger(Math.round(value * factor) / factor);

  try {
    return isolateForArabic(new Intl.NumberFormat(uiNumberLocale(), {
      style: 'currency',
      currency,
      maximumFractionDigits,
      minimumFractionDigits: isWhole ? 0 : maximumFractionDigits
    }).format(value));
  } catch {
    return isolateForArabic(`${value.toLocaleString(uiNumberLocale())} ${currency}`);
  }
}
