import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { BookingThreadComponent } from './booking-thread.component';
import { ShortStayBookingApiService } from '../../../core/api/short-stay-booking-api.service';
import { BookingMessage, BookingThread, bookingGuestsLabel, bookingHasGuestBreakdown } from '../../../core/models/short-stay.model';

const msg = (id: string, mine: boolean, body: string): BookingMessage =>
  ({ id, senderUserId: mine ? 'me' : 'other', mine, body, createdAt: '2026-11-29T10:00:00Z', readAt: null });

const thread = (messages: BookingMessage[]): BookingThread => ({
  bookingId: 'b1', shortStayListingId: 'l1', listingTitle: 'Villa', otherPartyName: 'Sara', otherPartyRole: 'Guest', messages
});

describe('BookingThreadComponent', () => {
  let api: jasmine.SpyObj<ShortStayBookingApiService>;

  function create() {
    TestBed.configureTestingModule({
      imports: [BookingThreadComponent, TranslateModule.forRoot()],
      providers: [{ provide: ShortStayBookingApiService, useValue: api }]
    });
    const fixture = TestBed.createComponent(BookingThreadComponent);
    fixture.componentInstance.bookingId = 'b1';
    fixture.componentInstance.checkIn = '2026-12-01';
    fixture.componentInstance.checkOut = '2026-12-03';
    return fixture;
  }

  beforeEach(() => { api = jasmine.createSpyObj('ShortStayBookingApiService', ['getMessages', 'sendMessage']); });

  it('loads the thread, shows the other party and tells the parent it was opened', () => {
    api.getMessages.and.returnValue(of(thread([msg('1', false, 'hello')])));
    const f = create();
    let opened = 0;
    f.componentInstance.opened.subscribe(() => opened++);
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('[data-testid="thread-message"]').length).toBe(1);
    expect(f.nativeElement.textContent).toContain('Sara');
    expect(opened).toBe(1);
  });

  it('shows the empty state when there are no messages', () => {
    api.getMessages.and.returnValue(of(thread([])));
    const f = create(); f.detectChanges();
    expect(f.nativeElement.querySelector('[data-testid="thread-empty"]')).not.toBeNull();
  });

  it('sends a trimmed message, appends it and clears the draft', () => {
    api.getMessages.and.returnValue(of(thread([])));
    api.sendMessage.and.returnValue(of(msg('2', true, 'hi there')));
    const f = create(); f.detectChanges();
    f.componentInstance.draft = '  hi there  ';
    f.componentInstance.send(); f.detectChanges();
    expect(api.sendMessage).toHaveBeenCalledWith('b1', 'hi there');
    expect(f.nativeElement.querySelectorAll('[data-testid="thread-message"]').length).toBe(1);
    expect(f.componentInstance.draft).toBe('');
  });

  it('does not send an empty or whitespace message', () => {
    api.getMessages.and.returnValue(of(thread([])));
    const f = create(); f.detectChanges();
    f.componentInstance.draft = '   ';
    expect(f.componentInstance.canSend()).toBeFalse();
    f.componentInstance.send();
    expect(api.sendMessage).not.toHaveBeenCalled();
  });

  it('keeps the draft and shows an error when the API refuses (e.g. 429)', () => {
    api.getMessages.and.returnValue(of(thread([])));
    api.sendMessage.and.returnValue(throwError(() => new HttpErrorResponse({ status: 429 })));
    const f = create(); f.detectChanges();
    f.componentInstance.draft = 'x';
    f.componentInstance.send(); f.detectChanges();
    expect(f.componentInstance.draft).toBe('x');
    expect(f.componentInstance.error()).not.toBe('');
    expect(f.componentInstance.canSend()).toBeTrue();
  });

  it('shows a load error on the first failed load', () => {
    api.getMessages.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    const f = create(); f.detectChanges();
    expect(f.componentInstance.error()).toBe('SHORTSTAY.BOOKINGS.MESSAGES_ERROR');
  });
});

describe('booking guest helpers', () => {
  it('counts adults + children and picks the plural form (4 guests is never "1")', () => {
    expect(bookingGuestsLabel({ adults: 1, children: 0 })).toEqual({ key: 'SHORTSTAY.BOOKINGS.GUESTS_ONE', count: 1 });
    expect(bookingGuestsLabel({ adults: 1, children: 1 })).toEqual({ key: 'SHORTSTAY.BOOKINGS.GUESTS_TWO', count: 2 });
    expect(bookingGuestsLabel({ adults: 3, children: 1 })).toEqual({ key: 'SHORTSTAY.BOOKINGS.GUESTS', count: 4 });
    expect(bookingGuestsLabel({ adults: 8, children: 4 })).toEqual({ key: 'SHORTSTAY.BOOKINGS.GUESTS_MANY', count: 12 });
  });

  it('shows the breakdown only when there are children or infants', () => {
    expect(bookingHasGuestBreakdown({ children: 0, infants: 0 })).toBeFalse();
    expect(bookingHasGuestBreakdown({ children: 1, infants: 0 })).toBeTrue();
    expect(bookingHasGuestBreakdown({ children: 0, infants: 1 })).toBeTrue();
  });
});
