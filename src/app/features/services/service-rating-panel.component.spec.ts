import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import en from '../../../../public/i18n/en.json';
import { ServiceRatingPanelComponent } from './service-rating-panel.component';
import { ServiceProviderService } from '../../core/api/service-provider.service';
import { AuthService } from '../../core/auth/auth.service';
import { ServiceReviewDto, ServiceReviewSummaryDto } from '../../core/models/service.model';
import { ToastService } from '../../shared/services/toast.service';

const summary = (over: Partial<ServiceReviewSummaryDto> = {}): ServiceReviewSummaryDto => ({
  serviceProviderId: 'p1', average: 4.5, count: 2, distribution: [0, 0, 0, 1, 1],
  qualityAverage: 4, punctualityAverage: null, professionalismAverage: null, valueAverage: 3, responsivenessAverage: null, ...over
});
const review = (id: string, rating: number, over: Partial<ServiceReviewDto> = {}): ServiceReviewDto => ({
  id, serviceRequestId: 'r' + id, serviceProviderId: 'p1', reviewerId: 'u' + id, reviewerName: 'Reviewer ' + id,
  rating, comment: 'c' + id, createdAt: '2026-12-01T10:00:00Z', ...over
});

describe('ServiceRatingPanelComponent', () => {
  let api: jasmine.SpyObj<ServiceProviderService>;
  const toast = jasmine.createSpyObj<ToastService>('ToastService', ['success', 'error']);

  async function create(token: string | null = 'tok', allowReport = true) {
    TestBed.configureTestingModule({
      imports: [ServiceRatingPanelComponent, TranslateModule.forRoot()],
      providers: [
        { provide: ServiceProviderService, useValue: api },
        { provide: AuthService, useValue: { getAccessToken: () => token, getCurrentUserId: () => 'me' } },
        { provide: ToastService, useValue: toast }
      ]
    });
    TestBed.inject(TranslateService).setTranslation('en', en as never);
    TestBed.inject(TranslateService).use('en');
    const fixture = TestBed.createComponent(ServiceRatingPanelComponent);
    fixture.componentRef.setInput('providerId', 'p1');
    fixture.componentRef.setInput('allowReport', allowReport);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj<ServiceProviderService>('ServiceProviderService', ['getReviewSummary', 'getReviews', 'reportReview']);
    api.getReviewSummary.and.returnValue(of(summary()));
    api.getReviews.and.returnValue(of([review('1', 5), review('2', 4)]));
    api.reportReview.and.returnValue(of(undefined));
    toast.success.calls.reset(); toast.error.calls.reset();
  });

  it('shows the average, count, distribution, only the answered criteria, and the reviews', async () => {
    const el = (await create()).nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid=rating-average]')?.textContent).toContain('4.5');
    expect(el.querySelector('[data-testid=rating-average]')?.textContent).toContain('2 reviews');
    expect(el.querySelectorAll('.distribution li').length).toBe(5);
    expect(el.querySelectorAll('.criteria li').length).toBe(2); // quality and value only
    expect(el.querySelectorAll('[data-testid=rating-review]').length).toBe(2);
  });

  it('shows an honest empty state when there are no visible reviews, without asking for the list', async () => {
    api.getReviewSummary.and.returnValue(of(summary({ average: null, count: 0, distribution: [0, 0, 0, 0, 0] })));
    const el = (await create()).nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid=rating-empty]')).not.toBeNull();
    expect(api.getReviews).not.toHaveBeenCalled();
  });

  it('re-fetches from page 1 with the chosen sort', async () => {
    const f = await create();
    f.componentInstance.setSort('Highest');
    expect(api.getReviews.calls.mostRecent().args).toEqual(['p1', 1, 10, 'Highest', null]);
  });

  it('renders a hostile comment as text, never as markup', async () => {
    api.getReviews.and.returnValue(of([review('1', 1, { comment: '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>' })]));
    const el = (await create()).nativeElement as HTMLElement;
    expect(el.querySelector('.review__comment img')).toBeNull();
    expect(el.querySelector('.review__comment script')).toBeNull();
    expect(el.querySelector('.review__comment')?.textContent).toContain('<img');
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it('offers a report to a signed-in visitor only, never on their own review, and sends the reason once', async () => {
    api.getReviews.and.returnValue(of([review('1', 2, { reviewerId: 'me' }), review('2', 1)]));
    const f = await create();
    const el = f.nativeElement as HTMLElement;
    const buttons = el.querySelectorAll('.link-btn');
    expect(buttons.length).toBe(1);
    (buttons[0] as HTMLButtonElement).click();
    f.componentInstance.reportReason = 'FalseOrNotACustomer';
    f.componentInstance.reportNote = 'never used the service';
    f.componentInstance.submitReport(review('2', 1));
    expect(api.reportReview).toHaveBeenCalledOnceWith('2', 'FalseOrNotACustomer', 'never used the service');
    f.detectChanges();
    expect(el.querySelectorAll('.link-btn').length).toBe(0);
    expect(toast.success).toHaveBeenCalled();
  });

  it('needs a reason from the list, and a note only for "Other"; nothing is sent without them', async () => {
    const f = await create();
    const c = f.componentInstance;
    c.reportReason = '';
    expect(c.canSendReport).toBeFalse();
    c.submitReport(review('2', 1));
    expect(api.reportReview).not.toHaveBeenCalled();
    c.reportReason = 'Spam';
    expect(c.canSendReport).toBeTrue();          // a listed reason stands on its own
    c.reportReason = 'Other';
    expect(c.canSendReport).toBeFalse();         // "Other" needs a few words
    c.reportNote = '   ';
    expect(c.canSendReport).toBeFalse();
    c.reportNote = 'details';
    expect(c.canSendReport).toBeTrue();
  });

  it('shows each category with its own count, an average only from three reviews, and narrows the list to one category', async () => {
    api.getReviewSummary.and.returnValue(of(summary({
      count: 4,
      categories: [{ category: 'Cleaning', count: 3, average: 4.3 }, { category: 'Legal', count: 1, average: null }]
    })));
    const f = await create();
    const el = f.nativeElement as HTMLElement;
    const chips = Array.from(el.querySelectorAll('[data-testid=rating-category]')) as HTMLElement[];
    expect(chips.length).toBe(2);
    expect(chips[0].textContent).toContain('4.3');
    expect(chips[0].textContent).toContain('3 reviews');
    expect(chips[1].textContent).toContain('1 reviews');
    expect(chips[1].textContent).not.toContain('★');                 // no average from a single review
    expect(chips[1].textContent).toContain('Fewer than 3 reviews');

    chips[1].click();
    expect(api.getReviews.calls.mostRecent().args).toEqual(['p1', 1, 10, 'Newest', 'Legal']);
    f.componentInstance.setCategory('Legal');                          // the same chip again clears the filter
    expect(api.getReviews.calls.mostRecent().args).toEqual(['p1', 1, 10, 'Newest', null]);
  });

  it('shows no category block when the provider has none', async () => {
    const el = (await create()).nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid=rating-categories]')).toBeNull();
  });

  it('offers no report to a guest, nor on the provider’s own profile', async () => {
    expect(((await create(null)).nativeElement as HTMLElement).querySelectorAll('.link-btn').length).toBe(0);
    TestBed.resetTestingModule();
    expect(((await create('tok', false)).nativeElement as HTMLElement).querySelectorAll('.link-btn').length).toBe(0);
  });

  it('shows a retry when the summary fails', async () => {
    api.getReviewSummary.and.returnValue(throwError(() => new Error('x')));
    const el = (await create()).nativeElement as HTMLElement;
    expect(el.querySelector('.state.error')).not.toBeNull();
  });
});
