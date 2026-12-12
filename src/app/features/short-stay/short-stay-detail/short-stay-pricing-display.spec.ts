import type { MinimumStayRuleDto, RoomTypeDto } from '../../../core/models/short-stay.model';
import { defaultMinimumNights, hasLongerSeasonalMinimum, minimumNightsFor, nightlyPriceLine } from './short-stay-pricing-display';

const rule = (minimumNights: number, dateRangeStart: string | null = null, dateRangeEnd: string | null = null): MinimumStayRuleDto =>
  ({ id: `r${minimumNights}${dateRangeStart}`, minimumNights, dateRangeStart, dateRangeEnd });

describe('minimumNightsFor (LD-08)', () => {
  const rules = [rule(2), rule(7, '2027-08-01', '2027-08-31'), rule(4, '2027-12-20', '2027-12-31')];

  it('uses the default rule outside every season', () => {
    expect(minimumNightsFor(rules, '2027-03-10')).toBe(2);
  });
  it('uses the seasonal rule inside its period', () => {
    expect(minimumNightsFor(rules, '2027-08-15')).toBe(7);
    expect(minimumNightsFor(rules, '2027-12-25')).toBe(4);
  });
  it('includes both ends of a period and stops the day after it', () => {
    expect(minimumNightsFor(rules, '2027-07-31')).toBe(2);
    expect(minimumNightsFor(rules, '2027-08-01')).toBe(7);
    expect(minimumNightsFor(rules, '2027-08-31')).toBe(7);
    expect(minimumNightsFor(rules, '2027-09-01')).toBe(2);
  });
  it('goes by the check-in date only: a stay that starts before a season is not held to it', () => {
    expect(minimumNightsFor(rules, '2027-07-30')).toBe(2);
  });
  it('is 1 with no rule, and a season below the default never lowers it', () => {
    expect(minimumNightsFor([], '2027-03-10')).toBe(1);
    expect(minimumNightsFor([rule(3), rule(1, '2027-08-01', '2027-08-31')], '2027-08-10')).toBe(3);
  });
  it('overlapping seasons take the highest', () => {
    expect(minimumNightsFor([rule(2, '2027-08-01', '2027-08-20'), rule(5, '2027-08-10', '2027-08-31')], '2027-08-15')).toBe(5);
  });
  it('defaultMinimumNights ignores seasonal rules; hasLongerSeasonalMinimum sees them', () => {
    expect(defaultMinimumNights([rule(7, '2027-08-01', '2027-08-31')])).toBe(1);
    expect(hasLongerSeasonalMinimum(rules)).toBeTrue();
    expect(hasLongerSeasonalMinimum([rule(3), rule(2, '2027-08-01', '2027-08-31')])).toBeFalse();
  });
});

describe('nightlyPriceLine (LD-10)', () => {
  const room = (base: number, active = true, unitActive = true, rules: RoomTypeDto['pricingRules'] = []): RoomTypeDto => ({
    id: `rt${base}`, name: 'r', basePricePerNight: base, capacity: 2, isActive: active,
    units: [{ id: 'u', label: '1', isActive: unitActive }], pricingRules: rules, minimumStayRules: []
  });

  it('is the room price when there is one bookable room type', () => {
    expect(nightlyPriceLine([room(80)])).toEqual({ amount: 80, from: false, varies: false });
  });
  it('is the lowest price, marked "from", with several prices (the rule of the search card)', () => {
    expect(nightlyPriceLine([room(120), room(80)])).toEqual({ amount: 80, from: true, varies: false });
  });
  it('is no "from" when every bookable room costs the same', () => {
    expect(nightlyPriceLine([room(80), room(80)])?.from).toBeFalse();
  });
  it('shows nothing when nothing can be booked (inactive room type or no active unit)', () => {
    expect(nightlyPriceLine([])).toBeNull();
    expect(nightlyPriceLine([room(80, false)])).toBeNull();
    expect(nightlyPriceLine([room(80, true, false)])).toBeNull();
  });
  it('ignores a room that cannot be booked when it is the cheapest', () => {
    expect(nightlyPriceLine([room(50, true, false), room(90)])).toEqual({ amount: 90, from: false, varies: false });
  });
  it('flags weekday, season and holiday prices but not a stored Base rule', () => {
    const r = (ruleType: 'Base' | 'Weekend' | 'Seasonal') => [{ id: 'x', ruleType, dayOfWeek: null, dateRangeStart: null, dateRangeEnd: null, pricePerNight: 100 }];
    expect(nightlyPriceLine([room(80, true, true, r('Weekend'))])?.varies).toBeTrue();
    expect(nightlyPriceLine([room(80, true, true, r('Seasonal'))])?.varies).toBeTrue();
    expect(nightlyPriceLine([room(80, true, true, r('Base'))])?.varies).toBeFalse();
  });
});
