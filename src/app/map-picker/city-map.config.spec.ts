import { CITY_MAPS, cityMapFor } from './city-map.config';

describe('cityMapFor (shared governorate view positions)', () => {
  it('finds a governorate regardless of spelling', () => {
    expect(cityMapFor('Damascus')?.lat).toBeCloseTo(33.5138, 3);
    expect(cityMapFor('Latakia')).not.toBeNull();
    expect(cityMapFor('Deir ez-Zor')).not.toBeNull();
    expect(cityMapFor('Rif Dimashq')).not.toBeNull();
  });

  it('keeps Rif Dimashq and Damascus apart', () => {
    const rif = cityMapFor('Rif Dimashq')!;
    const dam = cityMapFor('Damascus')!;
    expect(rif.lat).not.toBe(dam.lat);
  });

  it('frames a whole governorate (wider than the city zoom of the table)', () => {
    for (const c of CITY_MAPS) {
      const view = cityMapFor(c.nameKey)!;
      expect(view).withContext(c.nameKey).not.toBeNull();
      expect(view.zoom).withContext(c.nameKey).toBeLessThan(c.zoom);
    }
  });

  it('returns null for an unknown or empty name', () => {
    expect(cityMapFor('Atlantis')).toBeNull();
    expect(cityMapFor('')).toBeNull();
  });
});
