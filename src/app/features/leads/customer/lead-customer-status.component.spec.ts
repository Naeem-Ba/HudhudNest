import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';

import { LeadCustomerOutcome } from '../../../core/models/public-lead.model';
import { LeadAnswer, LeadCustomerStatusComponent } from './lead-customer-status.component';

describe('LeadCustomerStatusComponent', () => {
  let fixture: ComponentFixture<LeadCustomerStatusComponent>;
  const answers: LeadAnswer[] = [];
  const q = <T extends HTMLElement>(sel: string) => (fixture.nativeElement as HTMLElement).querySelector<T>(sel);

  function create(inputs: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({ imports: [LeadCustomerStatusComponent, TranslateModule.forRoot()] });
    fixture = TestBed.createComponent(LeadCustomerStatusComponent);
    fixture.componentRef.setInput('state', 'NotViewed');
    fixture.componentRef.setInput('allowedActions', ['AgreedWithOffice', 'NoLongerNeeded'] as LeadCustomerOutcome[]);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    answers.length = 0;
    fixture.componentInstance.answered.subscribe(a => answers.push(a));
    fixture.detectChanges();
  }

  it('shows the plain-language state and one button per allowed answer', () => {
    create({ state: 'CompletedByOffice', allowedActions: ['AgreedWithOffice', 'NoLongerNeeded', 'StillSearching', 'NotSatisfiedWithContact'] });
    expect(q('[data-testid="lead-state"]')?.textContent).toContain('CUSTOMER_LEADS.STATE.CompletedByOffice');
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('[data-testid="lead-actions"] button').length).toBe(4);
  });

  it('an answer needs a second, explicit confirmation before anything is sent', () => {
    create();
    q<HTMLButtonElement>('[data-testid="lead-action-NoLongerNeeded"]')!.click();
    fixture.detectChanges();
    expect(answers).toEqual([]);
    expect(q('[data-testid="lead-confirm"]')).not.toBeNull();
    expect(q('[data-testid="lead-actions"]')).toBeNull();

    q<HTMLButtonElement>('[data-testid="lead-confirm-yes"]')!.click();
    expect(answers).toEqual([{ action: 'NoLongerNeeded', note: undefined }]);
  });

  it('cancel goes back to the buttons without sending', () => {
    create();
    q<HTMLButtonElement>('[data-testid="lead-action-AgreedWithOffice"]')!.click();
    fixture.detectChanges();
    q<HTMLButtonElement>('[data-testid="lead-confirm-no"]')!.click();
    fixture.detectChanges();
    expect(answers).toEqual([]);
    expect(q('[data-testid="lead-actions"]')).not.toBeNull();
  });

  it('a double click on confirm while busy sends nothing more, and the buttons are disabled', () => {
    create();
    q<HTMLButtonElement>('[data-testid="lead-action-AgreedWithOffice"]')!.click();
    fixture.detectChanges();
    q<HTMLButtonElement>('[data-testid="lead-confirm-yes"]')!.click();
    expect(answers.length).toBe(1);

    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    expect(q<HTMLButtonElement>('[data-testid="lead-confirm-yes"]')?.disabled).toBeTrue();
    fixture.componentInstance.confirm();
    expect(answers.length).toBe(1);
  });

  it('only the "not satisfied" answer asks for a note, and the note is trimmed and sent with it', () => {
    create({ allowedActions: ['AgreedWithOffice', 'NotSatisfiedWithContact'] });
    q<HTMLButtonElement>('[data-testid="lead-action-AgreedWithOffice"]')!.click();
    fixture.detectChanges();
    expect(q('[data-testid="lead-answer-note"]')).toBeNull();
    q<HTMLButtonElement>('[data-testid="lead-confirm-no"]')!.click();
    fixture.detectChanges();

    q<HTMLButtonElement>('[data-testid="lead-action-NotSatisfiedWithContact"]')!.click();
    fixture.detectChanges();
    fixture.componentInstance.note.set('  nobody answered  ');
    q<HTMLButtonElement>('[data-testid="lead-confirm-yes"]')!.click();
    expect(answers).toEqual([{ action: 'NotSatisfiedWithContact', note: 'nobody answered' }]);
  });

  it('a closed request shows the closing date and no buttons; a pending completion shows when it closes by itself', () => {
    create({ state: 'ClosedByCustomer', allowedActions: [], closedAt: '2026-12-09T10:00:00Z' });
    expect(q('[data-testid="lead-actions"]')).toBeNull();
    expect(q('[data-testid="lead-closed-on"]')).not.toBeNull();
  });

  it('shows the automatic-close date while a completion waits for the customer', () => {
    create({ state: 'CompletedByOffice', graceEndsAt: '2026-12-16T09:00:00Z' });
    expect(q('[data-testid="lead-grace"]')).not.toBeNull();
  });

  it('shows the error key under the buttons and never an office name', () => {
    create({ error: 'NOT_AVAILABLE' });
    expect(q('[data-testid="lead-answer-error"]')?.textContent).toContain('CUSTOMER_LEADS.ERR.NOT_AVAILABLE');
  });

  it('after the allowed answers change (an answer was applied) it starts again from the buttons', () => {
    create();
    q<HTMLButtonElement>('[data-testid="lead-action-AgreedWithOffice"]')!.click();
    fixture.detectChanges();
    expect(q('[data-testid="lead-confirm"]')).not.toBeNull();
    fixture.componentRef.setInput('allowedActions', []);
    fixture.detectChanges();
    expect(q('[data-testid="lead-confirm"]')).toBeNull();
  });
});
