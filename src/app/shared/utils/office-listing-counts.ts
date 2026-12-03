// Display rules for an office's live-listing numbers. The server decides what is "live" (one definition in the
// API); this file only decides how the split is shown.
import { OfficeListingCounts } from '../../core/models/agency.model';

export type OfficeListingKind = 'sale' | 'rent' | 'shortStay' | 'investment';

export interface OfficeListingBreakdownItem {
  kind: OfficeListingKind;
  count: number;
  /** Translation key of the label ("{{count}}" is passed in). */
  labelKey: string;
}

/**
 * The non-empty kinds, in a fixed order. "For sale" includes the listings offered for sale AND rent, and so does
 * "for rent", so a both-ways listing shows under each; the TOTAL (counts.total) still counts it once. Returns []
 * when the server sent no split (an older server): the caller then shows the total alone.
 */
export function officeListingBreakdown(counts: OfficeListingCounts | null | undefined): OfficeListingBreakdownItem[] {
  if (!counts) return [];
  const items: OfficeListingBreakdownItem[] = [
    { kind: 'sale', count: counts.sale + counts.saleAndRent, labelKey: 'OFFICES.COUNT.SALE' },
    { kind: 'rent', count: counts.rent + counts.saleAndRent, labelKey: 'OFFICES.COUNT.RENT' },
    { kind: 'shortStay', count: counts.shortStay, labelKey: 'OFFICES.COUNT.SHORT_STAY' },
    { kind: 'investment', count: counts.investment, labelKey: 'OFFICES.COUNT.INVESTMENT' },
  ];
  return items.filter(item => item.count > 0);
}
