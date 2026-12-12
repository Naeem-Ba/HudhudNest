import { of } from 'rxjs';
import { ServiceOfferingService } from './service-offering.service';
import { BackendApiService } from './backend-api.service';

describe('ServiceOfferingService', () => {
  const raw = {
    id: 'o1', serviceProviderId: 'p1', serviceProviderDisplayName: 'Office', serviceProviderVerificationLevel: 'BusinessVerified',
    category: 'Verification', title: 'Deed check', isActive: true, createdAt: '2026-12-01T00:00:00Z'
  };

  function service(items: unknown[]) {
    const api = jasmine.createSpyObj<BackendApiService>('BackendApiService', ['get']);
    api.get.and.returnValue(of(items) as never);
    return { svc: new ServiceOfferingService(api), api };
  }

  it('keeps the average rating and review count the server sends (they used to be dropped)', done => {
    const { svc } = service([{ ...raw, averageRating: 4.5, reviewCount: 2 }]);
    svc.getByCategory('Verification').subscribe(([o]) => {
      expect(o!.averageRating).toBe(4.5);
      expect(o!.reviewCount).toBe(2);
      done();
    });
  });

  it('treats a missing rating as no rating, not as zero stars', done => {
    const { svc } = service([raw]);
    svc.getByCategory('Verification').subscribe(([o]) => {
      expect(o!.averageRating).toBeNull();
      expect(o!.reviewCount).toBe(0);
      done();
    });
  });

  it('asks for the availability of one governorate when given', () => {
    const { svc, api } = service([]);
    svc.getAvailability(3).subscribe();
    expect(api.get).toHaveBeenCalledWith('/ServiceOfferings/categories/availability', { governorateId: 3 });
  });
});
