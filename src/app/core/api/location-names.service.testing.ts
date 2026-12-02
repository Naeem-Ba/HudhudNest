import { Provider } from '@angular/core';

import { ListingLocationFields, LocationNamesService } from './location-names.service';

/**
 * Test double for LocationNamesService: shows the stored text unchanged (or through `names`, keyed by the stored
 * text), so a spec that is not about place names needs no lookups or HTTP.
 */
export function provideLocationNamesStub(names: Record<string, string> = {}): Provider {
  const pick = (value: string | null | undefined): string => (value ? names[value] ?? value : '');
  return {
    provide: LocationNamesService,
    useValue: {
      city: (fields: ListingLocationFields) => pick(fields.city),
      region: (fields: ListingLocationFields) => pick(fields.region)
    }
  };
}
