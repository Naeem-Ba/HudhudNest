import { OfficeListingCounts } from '../../core/models/agency.model';
import { officeListingBreakdown } from './office-listing-counts';

const counts = (over: Partial<OfficeListingCounts> = {}): OfficeListingCounts => {
  const base = { sale: 0, rent: 0, saleAndRent: 0, shortStay: 0, investment: 0, ...over };
  return { ...base, total: base.sale + base.rent + base.saleAndRent + base.shortStay + base.investment };
};

describe('officeListingBreakdown', () => {
  it('returns nothing when the server sent no split (older server): the total is shown alone', () => {
    expect(officeListingBreakdown(undefined)).toEqual([]);
    expect(officeListingBreakdown(null)).toEqual([]);
  });

  it('lists the four kinds in a fixed order and hides empty ones', () => {
    const items = officeListingBreakdown(counts({ sale: 3, shortStay: 1, investment: 2 }));
    expect(items.map(i => [i.kind, i.count])).toEqual([['sale', 3], ['shortStay', 1], ['investment', 2]]);
  });

  it('shows a sale-and-rent listing under both sale and rent', () => {
    const items = officeListingBreakdown(counts({ sale: 2, rent: 1, saleAndRent: 1 }));
    expect(items.map(i => [i.kind, i.count])).toEqual([['sale', 3], ['rent', 2]]);
  });

  it('an office with nothing live has no chips', () => {
    expect(officeListingBreakdown(counts())).toEqual([]);
  });
});
