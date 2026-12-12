// Display rules of the short-stay detail page that mirror the server (audit LD-08, LD-10). The server stays the
// authority: it re-checks the minimum stay and recomputes the price on every preview and booking. Nothing here
// may stop a visitor from asking for dates the server would accept.
import type { MinimumStayRuleDto, PricingRuleDto, RoomTypeDto } from '../../../core/models/short-stay.model';

/** The rule without dates: the stay length that applies whenever no seasonal rule does (1 when none is set). */
export function defaultMinimumNights(rules: readonly MinimumStayRuleDto[]): number {
  return rules.find(r => !r.dateRangeStart && !r.dateRangeEnd)?.minimumNights ?? 1;
}

/**
 * The minimum stay for a check-in date, the way the server resolves it (PricingCalculationService.ResolveMinimumStay):
 * the highest seasonal rule whose period contains the CHECK-IN date, both ends included, never below the
 * default rule. Dates are ISO yyyy-MM-dd, so they compare as text.
 */
export function minimumNightsFor(rules: readonly MinimumStayRuleDto[], checkIn: string): number {
  const seasonal = rules
    .filter(r => r.dateRangeStart && r.dateRangeEnd && checkIn >= r.dateRangeStart && checkIn <= r.dateRangeEnd)
    .map(r => r.minimumNights);
  return Math.max(defaultMinimumNights(rules), ...seasonal);
}

/** True when some season asks for a longer stay than the default rule. */
export function hasLongerSeasonalMinimum(rules: readonly MinimumStayRuleDto[]): boolean {
  const base = defaultMinimumNights(rules);
  return rules.some(r => r.dateRangeStart && r.dateRangeEnd && r.minimumNights > base);
}

export interface NightlyPriceLine {
  amount: number;
  /** True when the listing has several bookable room types at different prices: the amount is the lowest. */
  from: boolean;
  /** True when weekday, holiday or seasonal prices apply, so the total depends on the dates. */
  varies: boolean;
}

/**
 * The price shown at the top of the page, with the same rule as the search card ("from" = the cheapest active
 * room type) restricted to room types a guest can actually book (an active unit). Null when nothing can be
 * booked: no price is shown for a listing nobody can book.
 */
export function nightlyPriceLine(roomTypes: readonly RoomTypeDto[]): NightlyPriceLine | null {
  const bookable = roomTypes.filter(rt => rt.isActive && rt.units.some(u => u.isActive));
  if (bookable.length === 0) return null;
  const prices = bookable.map(rt => rt.basePricePerNight);
  const lowest = Math.min(...prices);
  const rules: PricingRuleDto[] = bookable.flatMap(rt => rt.pricingRules ?? []);
  return {
    amount: lowest,
    from: prices.some(p => p !== lowest),
    // A stored "Base" rule is ignored by the server (the base price is the room type's own), so it varies nothing.
    varies: rules.some(r => r.ruleType !== 'Base')
  };
}
