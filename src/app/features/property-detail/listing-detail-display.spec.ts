import {
  furnishingLabelKey, hasFloor, hasRentPrice, heatingLabelKey, ownershipLabelKey, rentHeadline, rentalDurationKey, showNegotiable, showRentDeposit
} from './listing-detail-display';

describe('listing-detail-display', () => {
  describe('rentHeadline (LD-04)', () => {
    it('labels the all-inclusive rent as such when it is set', () => {
      expect(rentHeadline({ warmRent: 900, coldRent: 700 })).toEqual({ labelKey: 'PROPERTY.WARM_RENT', amount: 900 });
    });
    it('never presents the base rent as all-inclusive', () => {
      expect(rentHeadline({ coldRent: 700 })).toEqual({ labelKey: 'PROPERTY.COLD_RENT', amount: 700 });
      expect(rentHeadline({ warmRent: null as never, coldRent: 700 })).toEqual({ labelKey: 'PROPERTY.COLD_RENT', amount: 700 });
      expect(rentHeadline({ warmRent: 0, coldRent: 700 }).labelKey).toBe('PROPERTY.COLD_RENT');
    });
    it('has no amount when neither rent is set', () => {
      expect(rentHeadline({}).amount).toBeNull();
      expect(rentHeadline({ coldRent: 0 }).amount).toBeNull();
    });
  });

  describe('ownershipLabelKey (LD-01)', () => {
    const all = ['GreenDeed', 'YouthHousing', 'Shares', 'Notary', 'CourtJudgment', 'InheritanceDocument', 'Pledge', 'AssociationTransfer', 'Unknown'];
    it('maps every ownership type the API can send on a sale', () => {
      for (const v of all) {
        expect(ownershipLabelKey({ listingType: 'ForSale', legalStatus: v })).toBe(`PROPERTY_FORM.OWNERSHIP_${v.toUpperCase()}`);
      }
    });
    it('shows "Unknown" instead of hiding it', () => {
      expect(ownershipLabelKey({ listingType: 'ForSale', legalStatus: 'Unknown' })).toBe('PROPERTY_FORM.OWNERSHIP_UNKNOWN');
    });
    it('covers the sale part of a combined listing', () => {
      expect(ownershipLabelKey({ listingType: 'ForRentAndSale', legalStatus: 'Notary' })).toBe('PROPERTY_FORM.OWNERSHIP_NOTARY');
    });
    it('is hidden for a pure rental, for a missing value and for a value it does not know', () => {
      expect(ownershipLabelKey({ listingType: 'ForRent', legalStatus: 'Unknown' })).toBeNull();
      expect(ownershipLabelKey({ listingType: 'ForSale' })).toBeNull();
      expect(ownershipLabelKey({ listingType: 'ForSale', legalStatus: 'Brand-new' })).toBeNull();
    });
  });

  describe('showNegotiable (LD-02)', () => {
    it('needs the flag and a price of a type the listing is offered as', () => {
      expect(showNegotiable({ listingType: 'ForSale', purchasePrice: 1000, isPriceNegotiable: true })).toBeTrue();
      expect(showNegotiable({ listingType: 'ForRent', coldRent: 300, isPriceNegotiable: true })).toBeTrue();
      expect(showNegotiable({ listingType: 'ForRent', warmRent: 350, isPriceNegotiable: true })).toBeTrue();
      expect(showNegotiable({ listingType: 'ForRentAndSale', coldRent: 300, isPriceNegotiable: true })).toBeTrue();
    });
    it('is off for a fixed price, a null flag (older server) and a missing or zero price', () => {
      expect(showNegotiable({ listingType: 'ForSale', purchasePrice: 1000, isPriceNegotiable: false })).toBeFalse();
      expect(showNegotiable({ listingType: 'ForSale', purchasePrice: 1000, isPriceNegotiable: null })).toBeFalse();
      expect(showNegotiable({ listingType: 'ForSale', purchasePrice: 1000 })).toBeFalse();
      expect(showNegotiable({ listingType: 'ForSale', purchasePrice: 0, isPriceNegotiable: true })).toBeFalse();
      expect(showNegotiable({ listingType: 'ForRent', isPriceNegotiable: true })).toBeFalse();
    });
    it('does not take a price of the other type', () => {
      expect(showNegotiable({ listingType: 'ForSale', coldRent: 300, isPriceNegotiable: true })).toBeFalse();
      expect(showNegotiable({ listingType: 'ForRent', purchasePrice: 9000, isPriceNegotiable: true })).toBeFalse();
    });
  });

  describe('hasFloor (LD-03)', () => {
    it('treats 0 as the ground floor and only null/undefined as no floor', () => {
      expect(hasFloor({ floor: 0 })).toBeTrue();
      expect(hasFloor({ floor: 3 })).toBeTrue();
      expect(hasFloor({ floor: null as never })).toBeFalse();
      expect(hasFloor({})).toBeFalse();
    });
  });

  describe('rentalDurationKey (LD-05)', () => {
    it('maps the three durations and hides anything else', () => {
      expect(rentalDurationKey({ rentalDurationType: 'SixMonths' })).toBe('PROPERTY_FORM.RENTAL_DURATION_SIX_MONTHS');
      expect(rentalDurationKey({ rentalDurationType: 'OneYear' })).toBe('PROPERTY_FORM.RENTAL_DURATION_ONE_YEAR');
      expect(rentalDurationKey({ rentalDurationType: 'Custom' })).toBe('PROPERTY_FORM.RENTAL_DURATION_CUSTOM');
      expect(rentalDurationKey({ rentalDurationType: null })).toBeNull();
      expect(rentalDurationKey({ rentalDurationType: 'Weekly' })).toBeNull();
    });
  });

  describe('furnishing and heating (LD-06)', () => {
    it('shows furnished and semi-furnished only; the stored default "Unfurnished" is not an answer', () => {
      expect(furnishingLabelKey({ furnishingStatus: 'Furnished' })).toBe('PROPERTY_FORM.FURNISHING_FURNISHED');
      expect(furnishingLabelKey({ furnishingStatus: 'SemiFurnished' })).toBe('PROPERTY_FORM.FURNISHING_SEMIFURNISHED');
      expect(furnishingLabelKey({ furnishingStatus: 'Unfurnished' })).toBeNull();
      expect(furnishingLabelKey({})).toBeNull();
    });
    it('maps a heating name or id, and hides Unknown / absent / unrecognised values', () => {
      expect(heatingLabelKey({ heatingType: 'FloorHeating' })).toBe('HEATING.FLOOR');
      expect(heatingLabelKey({ heatingType: 'HeatPump' })).toBe('HEATING.HEAT_PUMP');
      expect(heatingLabelKey({ heatingType: 2 })).toBe('HEATING.GAS');
      expect(heatingLabelKey({ heatingType: '5' })).toBe('HEATING.OIL');
      for (const v of ['Unknown', 0, '0', '', 'Teleport', 99, undefined]) {
        expect(heatingLabelKey({ heatingType: v as never })).withContext(String(v)).toBeNull();
      }
    });
  });

  describe('showRentDeposit (LD-07)', () => {
    it('is a rental thing only', () => {
      expect(showRentDeposit({ listingType: 'ForRent', deposit: 500 })).toBeTrue();
      expect(showRentDeposit({ listingType: 'ForRentAndSale', deposit: 500 })).toBeTrue();
      expect(showRentDeposit({ listingType: 'ForSale', deposit: 500 })).toBeFalse();
      expect(showRentDeposit({ listingType: 'ForRent' })).toBeFalse();
    });
  });

  describe('hasRentPrice (F-3)', () => {
    it('is true for a base rent, a total rent or both', () => {
      expect(hasRentPrice({ coldRent: 700 })).toBeTrue();
      expect(hasRentPrice({ warmRent: 850 })).toBeTrue();
      expect(hasRentPrice({ coldRent: 700, warmRent: 850 })).toBeTrue();
    });
    it('is false for null, undefined and 0 ("not set")', () => {
      expect(hasRentPrice({})).toBeFalse();
      expect(hasRentPrice({ coldRent: null as never, warmRent: null as never })).toBeFalse();
      expect(hasRentPrice({ coldRent: 0, warmRent: 0 })).toBeFalse();
      expect(hasRentPrice({ coldRent: undefined, warmRent: undefined })).toBeFalse();
    });
  });
});
