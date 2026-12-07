import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateLoader } from '@ngx-translate/core';
import { Observable, of, throwError } from 'rxjs';
import { signal } from '@angular/core';

import { AdminHomeCardsService } from '../../../core/api/admin-home-cards.service';
import { LookupsApiService } from '../../../core/api/lookups-api.service';
import { LanguageService } from '../../../core/services/language.service';
import { ThemeService } from '../../../core/services/theme.service';
import { ToastService } from '../../../shared/services/toast.service';
import { AdminHomeCard } from '../../../core/models/home-cards.model';
import { AdminHomeCardsComponent, TARGET_LANGUAGES_STORAGE_KEY } from './admin-home-cards.component';

const card = (extra: Partial<AdminHomeCard> = {}): AdminHomeCard => ({
  id: 'c1', status: 'Draft', effectiveStatus: 'Draft', priority: 50, startsAtUtc: null, endsAtUtc: null, timeZoneId: 'Asia/Damascus',
  accountAudience: 'Everyone', intents: [], targetGovernorateIds: [], badge: 'Offer', imageUrl: null, linkUrl: null, showCta: false,
  translations: [{ language: 'ar', title: 'عرض الشتاء', description: 'وصف', ctaLabel: null }], publishedAt: null,
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', publishProblems: [], totals: { impressions: 10, clicks: 2, ctr: 0.2 }, ...extra
});

describe('AdminHomeCardsComponent', () => {
  let fixture: ComponentFixture<AdminHomeCardsComponent>;
  let api: Record<string, jasmine.Spy>;
  let toast: jasmine.SpyObj<ToastService>;
  let theme: { theme: ReturnType<typeof signal<'light' | 'dark'>>; toggle: jasmine.Spy };

  function setup(list: AdminHomeCard[] = [card()]) {
    api = {
      list: jasmine.createSpy('list').and.returnValue(of(list)),
      create: jasmine.createSpy('create').and.callFake((b: unknown) => of(card({ id: 'new1', ...(b as object) } as Partial<AdminHomeCard>))),
      update: jasmine.createSpy('update').and.callFake((id: string) => of(card({ id }))),
      transition: jasmine.createSpy('transition').and.callFake((id: string, action: string) =>
        of(card({ id, status: action === 'publish' ? 'Published' : action === 'archive' ? 'Archived' : 'Paused', effectiveStatus: action === 'publish' ? 'Published' : action === 'archive' ? 'Archived' : 'Paused' }))),
      delete: jasmine.createSpy('delete').and.returnValue(of(void 0)),
      stats: jasmine.createSpy('stats').and.returnValue(of({
        homeCardId: 'c1', totals: { impressions: 10, clicks: 2, ctr: 0.2 }, daily: [],
        byLanguage: [{ key: 'ar', impressions: 10, clicks: 2, ctr: 0.2 }], byDevice: [{ key: 'mobile', impressions: 10, clicks: 2, ctr: 0.2 }], byGovernorate: [{ key: '1', impressions: 10, clicks: 2, ctr: 0.2 }]
      })),
      uploadImage: jasmine.createSpy('uploadImage').and.callFake((id: string) => of(card({ id, imageUrl: 'https://img/x.png' }))),
      removeImage: jasmine.createSpy('removeImage').and.callFake((id: string) => of(card({ id })))
    };
    toast = jasmine.createSpyObj('ToastService', ['success', 'error', 'info', 'warning']);
    theme = { theme: signal<'light' | 'dark'>('light'), toggle: jasmine.createSpy('toggle').and.callFake(() => theme.theme.update(t => (t === 'light' ? 'dark' : 'light'))) };

    TestBed.configureTestingModule({
      imports: [AdminHomeCardsComponent],
      providers: [
        provideRouter([]),
        { provide: AdminHomeCardsService, useValue: api },
        { provide: LookupsApiService, useValue: { getGovernorates: () => of([{ id: 1, nameAr: 'دمشق', nameEn: 'Damascus', nameDe: null }]) } },
        { provide: ToastService, useValue: toast },
        { provide: ThemeService, useValue: theme },
        { provide: LanguageService, useValue: { getCurrent: () => 'ar', currentLang$: of('ar') } },
        { provide: TranslateLoader, useValue: { getTranslation: () => of({ HOME: { cards: { REGION: 'x', BADGE: { Offer: 'عرض' } } } }) } }
      ]
    });
    fixture = TestBed.createComponent(AdminHomeCardsComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(testId: string) => el().querySelector(`[data-testid="${testId}"]`) as T | null;
  // Inside a <form>, ngModel registers its controls in a microtask: wait for it before typing.
  const open = async () => {
    q('hc-new')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const type = async (testId: string, value: string) => {
    await fixture.whenStable();
    const input = q<HTMLInputElement>(testId)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
  };

  afterEach(() => fixture?.destroy());

  it('lists cards with their status, priority and numbers', async () => {
    setup([card(), card({ id: 'c2', status: 'Published', effectiveStatus: 'Scheduled', translations: [{ language: 'ar', title: 'مجدولة', description: 'd', ctaLabel: null }] })]);
    const items = el().querySelectorAll('[data-testid="hc-list"] li');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('عرض الشتاء');
    expect(items[0].textContent).toContain('مسودة');
    expect(items[0].textContent).toContain('20.0%');
    expect(items[1].textContent).toContain('مجدولة');
  });

  it('shows an empty state', () => {
    setup([]);
    expect(q('hc-empty')).not.toBeNull();
  });

  it('asks for archived cards only when the switch is on', () => {
    const c = setup();
    c.toggleArchived(true);
    expect(api['list']).toHaveBeenCalledWith(true);
  });

  describe('editor', () => {
    it('opens a blank editor with Arabic only, saves are disabled for publish until complete', async () => {
      const c = setup();
      await open();
      expect(q('hc-editor')).not.toBeNull();
      expect(c.enabledLanguages()).toEqual(['ar']);
      expect(q('hc-completeness')!.textContent).toContain('العنوان والوصف مطلوبان');
      expect((q<HTMLButtonElement>('hc-save-publish'))!.disabled).toBeTrue();
    });

    it('live completeness: becomes ready once the Arabic title and description are typed, and enables publish', async () => {
      setup();
      await open();
      await type('hc-title-ar', 'عنوان');
      await type('hc-desc-ar', 'وصف');
      expect(q('hc-completeness')!.textContent).toContain('جاهزة للنشر');
      expect(q<HTMLButtonElement>('hc-save-publish')!.disabled).toBeFalse();
    });

    it('a button without a link and label is reported before saving', async () => {
      const c = setup();
      await open();
      await type('hc-title-ar', 'عنوان');
      await type('hc-desc-ar', 'وصف');
      c.patch({ showCta: true });
      fixture.detectChanges();
      const text = q('hc-completeness')!.textContent!;
      expect(text).toContain('الزر يحتاج رابطًا');
      expect(text).toContain('نص الزر ناقص');
    });

    it('marks an unsafe link as invalid at once', async () => {
      setup();
      await open();
      await type('hc-link', 'javascript:alert(1)');
      expect(q('hc-link-invalid')).not.toBeNull();
      await type('hc-link', '/search');
      expect(q('hc-link-invalid')).toBeNull();
    });

    it('enables another language with its own text tab', async () => {
      const c = setup();
      await open();
      q('hc-lang-de')!.click();
      fixture.detectChanges();
      q('hc-enable-de')!.click();
      fixture.detectChanges();
      expect(c.enabledLanguages()).toEqual(['ar', 'de']);
      // Automatic by default: nothing to type, the hint says it will be translated on save.
      expect(q('hc-auto-pending')).not.toBeNull();
      expect(q('hc-title-de')).toBeNull();
      q('hc-mode-manual-de')!.click();
      fixture.detectChanges();
      expect(q('hc-title-de')).not.toBeNull();
      expect(q('hc-completeness')!.textContent).toContain('Deutsch');
      expect(q('hc-preview-lang-de')).not.toBeNull();
    });

    describe('audience and automatic translation', () => {
      beforeEach(() => localStorage.removeItem(TARGET_LANGUAGES_STORAGE_KEY));
      afterEach(() => localStorage.removeItem(TARGET_LANGUAGES_STORAGE_KEY));

      it('offers the office-only and agent-only audiences', async () => {
        setup();
        await open();
        const values = Array.from(el().querySelectorAll<HTMLOptionElement>('select[name="audience"] option')).map(o => o.value);
        expect(values).toEqual(jasmine.arrayContaining(['Offices', 'Agents']));
      });

      it('sends an automatic language to the server without text and shows the stored translation afterwards', async () => {
        const c = setup();
        api['create'].and.callFake((b: { translations: unknown[] }) => of(card({
          id: 'a1',
          translations: [
            { language: 'ar', title: 'عنوان', description: 'وصف', ctaLabel: null },
            { language: 'en', title: 'Title', description: 'Text', ctaLabel: null, isAuto: true }
          ]
        })));
        await open();
        await type('hc-title-ar', 'عنوان');
        await type('hc-desc-ar', 'وصف');
        q('hc-lang-en')!.click();
        fixture.detectChanges();
        q('hc-enable-en')!.click();
        fixture.detectChanges();
        expect(c.willTranslateOnSave('en')).toBeTrue();
        await c.save();
        fixture.detectChanges();
        const body = api['create'].calls.mostRecent().args[0];
        expect(body.translations[1]).toEqual({ language: 'en', title: '', description: '', ctaLabel: null, isAuto: true });
        expect(c.willTranslateOnSave('en')).toBeFalse();
        expect(q('hc-auto-text-en')!.textContent).toContain('Title');
        expect(q('hc-mode-auto-en')!.getAttribute('aria-pressed')).toBe('true');
      });

      it('remembers the saved target languages for the next new card', async () => {
        const c = setup();
        api['create'].and.returnValue(of(card({
          id: 'a2',
          translations: [
            { language: 'ar', title: 'ع', description: 'و', ctaLabel: null },
            { language: 'tr', title: 'T', description: 'D', ctaLabel: null, isAuto: true }
          ]
        })));
        await open();
        await c.save();
        expect(JSON.parse(localStorage.getItem(TARGET_LANGUAGES_STORAGE_KEY)!)).toEqual(['tr']);
        c.startNew();
        expect(c.enabledLanguages()).toEqual(['ar', 'tr']);
        expect(c.model().languages.tr.auto).toBeTrue();
      });

      it('ignores a corrupt remembered value', () => {
        localStorage.setItem(TARGET_LANGUAGES_STORAGE_KEY, '{oops');
        const c = setup();
        c.startNew();
        expect(c.enabledLanguages()).toEqual(['ar']);
      });

      it('switching back to automatic drops the hand-typed text; switching to manual keeps it', () => {
        const c = setup();
        c.startNew();
        c.patchLanguage('de', { enabled: true });
        c.setAuto('de', false);
        c.patchLanguage('de', { title: 'Hallo', description: 'Text' });
        c.setAuto('de', true);
        expect(c.model().languages.de.title).toBe('');
        c.setAuto('de', false);
        expect(c.model().languages.de.auto).toBeFalse();
        c.setAuto('ar', true);
        expect(c.model().languages.ar.auto).toBeFalse();
      });

      it('shows a server refusal for a missing translation provider in Arabic', async () => {
        const c = setup();
        api['create'].and.returnValue(throwError(() => ({ error: { errorCodes: { translations: ['TRANSLATION_UNAVAILABLE:en'] } } })));
        await open();
        await c.save();
        fixture.detectChanges();
        expect(q('hc-server-problems')!.textContent).toContain('الترجمة التلقائية غير مفعّلة');
      });
    });

    it('saves a new card as a draft through the API with the body built from the editor, and keeps editing it', async () => {
      const c = setup();
      await open();
      await type('hc-title-ar', 'عنوان');
      await type('hc-desc-ar', 'وصف');
      q<HTMLButtonElement>('hc-save')!.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(api['create']).toHaveBeenCalledTimes(1);
      const body = api['create'].calls.mostRecent().args[0];
      expect(body.translations).toEqual([{ language: 'ar', title: 'عنوان', description: 'وصف', ctaLabel: null, isAuto: false }]);
      expect(body.timeZoneId).toBe('Asia/Damascus');
      expect(api['transition']).not.toHaveBeenCalled();
      expect(c.editing()).toBe('new1');
      expect(toast.success).toHaveBeenCalled();
    });

    it('save and publish saves first and then calls the publish action', async () => {
      const c = setup();
      await open();
      await type('hc-title-ar', 'عنوان');
      await type('hc-desc-ar', 'وصف');
      await c.saveAndPublish();
      expect(api['create']).toHaveBeenCalled();
      expect(api['transition']).toHaveBeenCalledWith('new1', 'publish');
    });

    it('shows every problem the server refuses with, in Arabic, and does not publish', async () => {
      const c = setup();
      api['create'].and.returnValue(throwError(() => ({ error: { errorCodes: { publish: ['LINK_NOT_ALLOWED', 'LANGUAGE_INCOMPLETE:en'] } } })));
      await open();
      await c.save();
      fixture.detectChanges();
      const text = q('hc-server-problems')!.textContent!;
      expect(text).toContain('الرابط غير مسموح');
      expect(text).toContain('English');
      expect(c.saving()).toBeFalse();
    });

    it('never double-submits while a save is running', async () => {
      const c = setup();
      let resolve!: () => void;
      api['create'].and.returnValue(new Observable(sub => { resolve = () => { sub.next(card({ id: 'z' })); sub.complete(); }; }));
      await open();
      void c.save();
      void c.save();
      expect(api['create']).toHaveBeenCalledTimes(1);
      resolve();
    });

    it('editing a saved card loads its language texts and the stats', () => {
      setup([card({ translations: [
        { language: 'ar', title: 'عربي', description: 'د', ctaLabel: null },
        { language: 'en', title: 'English', description: 'd', ctaLabel: null }
      ], startsAtUtc: '2026-12-24T07:00:00Z' })]);
      el().querySelector<HTMLButtonElement>('[data-testid="hc-list"] .btn--outline')!.click();
      fixture.detectChanges();
      expect(fixture.componentInstance.enabledLanguages()).toEqual(['ar', 'en']);
      expect(fixture.componentInstance.model().startsAtLocal).toBe('2026-12-24T10:00');
      expect(api['stats']).toHaveBeenCalledWith('c1', 30);
      expect(q('hc-stats')!.textContent).toContain('20.0%');
      expect(q('hc-stats')!.textContent).toContain('دمشق');
    });
  });

  describe('preview', () => {
    it('uses the real carousel with the text being typed, per language, with device widths', async () => {
      setup();
      await open();
      await type('hc-title-ar', 'عنوان حي');
      expect(q('hc-preview')!.querySelector('app-home-carousel')).not.toBeNull();
      expect(q('hc-preview')!.textContent).toContain('عنوان حي');

      q('hc-device-tablet')!.click();
      fixture.detectChanges();
      expect(q('hc-preview-frame')!.style.width).toBe('768px');
      q('hc-device-desktop')!.click();
      fixture.detectChanges();
      expect(q('hc-preview-frame')!.style.width).toBe('1100px');
      q('hc-device-phone')!.click();
      fixture.detectChanges();
      expect(q('hc-preview-frame')!.style.width).toBe('375px');
    });

    it('light/dark preview uses the site theme switch', async () => {
      setup();
      await open();
      expect(q('hc-theme')!.textContent).toContain('فاتح');
      q('hc-theme')!.click();
      fixture.detectChanges();
      expect(theme.toggle).toHaveBeenCalled();
      expect(q('hc-theme')!.textContent).toContain('داكن');
    });
  });

  describe('lifecycle and image', () => {
    it('publishes, pauses and archives from the list through the server actions', fakeAsync(() => {
      const c = setup();
      spyOn(window, 'confirm').and.returnValue(true);
      c.transition(c.cards()[0], 'publish');
      tick();
      expect(api['transition']).toHaveBeenCalledWith('c1', 'publish');
      expect(c.cards()[0].status).toBe('Published');
      c.transition(c.cards()[0], 'pause');
      tick();
      expect(c.cards()[0].status).toBe('Paused');
      c.transition(c.cards()[0], 'archive');
      tick();
      expect(c.cards().length).toBe(0);
    }));

    it('asks before archiving and does nothing on cancel', () => {
      const c = setup();
      spyOn(window, 'confirm').and.returnValue(false);
      c.transition(c.cards()[0], 'archive');
      expect(api['transition']).not.toHaveBeenCalled();
    });

    it('deletes only an archived card, after confirmation', () => {
      const c = setup([card({ status: 'Archived', effectiveStatus: 'Archived' })]);
      spyOn(window, 'confirm').and.returnValue(true);
      c.delete(c.cards()[0]);
      expect(api['delete']).toHaveBeenCalledWith('c1');
      expect(c.cards().length).toBe(0);

      const c2 = card({ id: 'live' });
      c.delete(c2);
      expect(api['delete']).toHaveBeenCalledTimes(1);
    });

    it('rejects a wrong or oversized image before uploading', () => {
      const c = setup();
      c.edit(c.cards()[0]);
      const pick = (file: File) => c.onImagePicked({ target: { files: [file], value: '' } } as unknown as Event);
      pick(new File(['x'], 'a.gif', { type: 'image/gif' }));
      expect(api['uploadImage']).not.toHaveBeenCalled();
      expect(c.serverProblems()[0]).toContain('JPEG');
      pick(new File([new Uint8Array(3_000_001)], 'big.png', { type: 'image/png' }));
      expect(api['uploadImage']).not.toHaveBeenCalled();
      expect(c.serverProblems()[0]).toContain('3');
      pick(new File(['x'], 'ok.png', { type: 'image/png' }));
      expect(api['uploadImage']).toHaveBeenCalledTimes(1);
      expect(c.current()!.imageUrl).toBe('https://img/x.png');
    });
  });
});
