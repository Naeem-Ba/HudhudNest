// =============================================================
// src/app/admin/marketing/home-cards/admin-home-cards.component.ts
//
// "بطاقات الصفحة الرئيسية": the marketing team's campaign cards for the home carousel. Arabic only on purpose, like the
// rest of this internal dashboard. Everything the server decides stays on the server (status changes only through the
// dedicated actions, the image is stored by the server, a link is accepted only if it is safe); this screen only edits,
// previews and shows the numbers.
//
// The preview is the REAL carousel component fed with the card exactly as visitors receive it: per language, on a phone,
// a tablet or a desktop width, light or dark (the page's own theme switch, because the colours are the site's tokens).
// =============================================================

import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { AdminHomeCardsService } from '../../../core/api/admin-home-cards.service';
import { LookupsApiService, StructuredLocationLookup } from '../../../core/api/lookups-api.service';
import {
  AdminHomeCard, HOME_CARD_LANGUAGES, HomeCardAudience, HomeCardBadge, HomeCardIntent, HomeCardLanguage, HomeCardStats,
  HomeCardTransition
} from '../../../core/models/home-cards.model';
import { safeGetItem, safeSetItem } from '../../../core/services/safe-storage';
import { ThemeService } from '../../../core/services/theme.service';
import { ToastService } from '../../../shared/services/toast.service';
import { HomeCarouselComponent } from '../../../shared/ui/home-carousel.component';
import { LoadingSpinnerComponent } from '../../../shared/ui/loading-spinner.component';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import {
  AUDIENCE_LABELS, BADGE_LABELS, CTA_MAX, DESCRIPTION_MAX, EditorModel, IMAGE_MAX_BYTES, IMAGE_TYPES, INTENT_LABELS, LANGUAGE_LABELS,
  STATUS_LABELS, TIME_ZONES, TITLE_MAX, completenessProblems, emptyEditorModel, extractErrorCodes, linkProblem, previewSlide,
  problemMessage, toUpsert, translationsOf, utcIsoToZonedLocal, zonedLocalToUtcIso
} from './home-cards-admin.util';

/** The languages used on the last saved card: the next card starts with them (as automatic translations). */
export const TARGET_LANGUAGES_STORAGE_KEY = 'hn.homeCards.targetLanguages';

export type PreviewDevice = 'phone' | 'tablet' | 'desktop';
export const PREVIEW_WIDTHS: Record<PreviewDevice, number> = { phone: 375, tablet: 768, desktop: 1100 };

@Component({
  selector: 'app-admin-home-cards',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, HomeCarouselComponent, LoadingSpinnerComponent, LocalizedDatePipe],
  templateUrl: './admin-home-cards.component.html',
  styleUrl: './admin-home-cards.component.scss'
})
export class AdminHomeCardsComponent implements OnInit {
  private readonly api = inject(AdminHomeCardsService);
  private readonly lookups = inject(LookupsApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  readonly theme = inject(ThemeService);

  // Fixed lists for the template.
  readonly languages = HOME_CARD_LANGUAGES;
  readonly languageLabels = LANGUAGE_LABELS;
  readonly statusLabels = STATUS_LABELS;
  readonly audienceOptions = Object.entries(AUDIENCE_LABELS) as [HomeCardAudience, string][];
  readonly intentOptions = Object.entries(INTENT_LABELS) as [HomeCardIntent, string][];
  readonly badgeOptions = Object.entries(BADGE_LABELS) as [HomeCardBadge, string][];
  readonly timeZones = TIME_ZONES;
  readonly limits = { title: TITLE_MAX, description: DESCRIPTION_MAX, cta: CTA_MAX };
  readonly deviceOptions: [PreviewDevice, string][] = [['phone', 'هاتف'], ['tablet', 'جهاز لوحي'], ['desktop', 'حاسوب']];
  readonly previewWidths = PREVIEW_WIDTHS;

  // List
  readonly cards = signal<AdminHomeCard[]>([]);
  readonly loading = signal(true);
  readonly includeArchived = signal(false);
  readonly busyId = signal<string | null>(null);
  readonly governorates = signal<StructuredLocationLookup[]>([]);

  // Editor
  readonly editing = signal<'new' | string | null>(null);
  readonly saving = signal(false);
  readonly serverProblems = signal<string[]>([]);
  readonly current = signal<AdminHomeCard | null>(null);
  readonly editorLanguage = signal<HomeCardLanguage>('ar');
  readonly model = signal<EditorModel>(emptyEditorModel());

  // Preview
  readonly previewDevice = signal<PreviewDevice>('phone');
  readonly previewLanguage = signal<HomeCardLanguage>('ar');

  // Stats
  readonly stats = signal<HomeCardStats | null>(null);
  readonly statsLoading = signal(false);

  readonly problems = computed(() => {
    const m = this.model();
    const start = zonedLocalToUtcIso(m.startsAtLocal, m.timeZoneId);
    const end = zonedLocalToUtcIso(m.endsAtLocal, m.timeZoneId);
    const list = completenessProblems({
      translations: translationsOf(m), showCta: m.showCta, linkUrl: m.linkUrl, startsAtUtc: start, endsAtUtc: end
    });
    if (linkProblem(m.linkUrl) === 'invalid') list.push('LINK_NOT_ALLOWED');
    return list;
  });

  readonly linkState = computed(() => linkProblem(this.model().linkUrl));

  readonly previewSlides = computed(() => {
    const slide = previewSlide(this.model(), this.previewLanguage(), this.current()?.imageUrl ?? null);
    return slide ? [slide] : [];
  });

  readonly enabledLanguages = computed(() => this.languages.filter(l => this.model().languages[l].enabled));
  readonly visibleCards = computed(() => this.cards());

  ngOnInit(): void {
    this.load();
    this.lookups.getGovernorates().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: items => this.governorates.set(items),
      error: () => this.governorates.set([])
    });
  }

  // ── List ───────────────────────────────────────────────────────────────────

  load(): void {
    this.loading.set(true);
    this.api.list(this.includeArchived()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: items => { this.cards.set(items); this.loading.set(false); },
      error: () => { this.cards.set([]); this.loading.set(false); }
    });
  }

  toggleArchived(value: boolean): void {
    this.includeArchived.set(value);
    this.load();
  }

  titleOf(card: AdminHomeCard): string {
    return card.translations.find(t => t.language === 'ar')?.title || card.translations[0]?.title || '(بدون عنوان)';
  }

  languagesOf(card: AdminHomeCard): string[] {
    return card.translations.map(t => t.language);
  }

  problemText(code: string): string {
    return problemMessage(code);
  }

  ctr(value: number): string {
    return `${(value * 100).toFixed(1)}%`;
  }

  governorateName(id: number): string {
    return this.governorates().find(g => g.id === id)?.nameAr ?? `#${id}`;
  }

  canPublish(card: AdminHomeCard): boolean {
    return card.status === 'Draft' || card.status === 'Paused';
  }

  // ── Editor ─────────────────────────────────────────────────────────────────

  startNew(): void {
    this.current.set(null);
    this.model.set(emptyEditorModel(this.rememberedLanguages()));
    this.editorLanguage.set('ar');
    this.previewLanguage.set('ar');
    this.serverProblems.set([]);
    this.stats.set(null);
    this.editing.set('new');
  }

  edit(card: AdminHomeCard): void {
    this.current.set(card);
    this.model.set(this.modelOf(card));
    this.editorLanguage.set('ar');
    this.previewLanguage.set(card.translations.some(t => t.language === 'ar') ? 'ar' : (card.translations[0]?.language as HomeCardLanguage) ?? 'ar');
    this.serverProblems.set([]);
    this.stats.set(null);
    this.editing.set(card.id);
    this.loadStats(card.id);
  }

  closeEditor(): void {
    this.editing.set(null);
    this.current.set(null);
    this.serverProblems.set([]);
  }

  /** Writes one field of the editor (kept as one immutable object so the previews and checks recompute). */
  patch(changes: Partial<EditorModel>): void {
    this.model.update(m => ({ ...m, ...changes }));
  }

  patchLanguage(lang: HomeCardLanguage, changes: Partial<EditorModel['languages'][HomeCardLanguage]>): void {
    this.model.update(m => ({ ...m, languages: { ...m.languages, [lang]: { ...m.languages[lang], ...changes } } }));
    if (changes.enabled === false && this.previewLanguage() === lang) this.previewLanguage.set('ar');
  }

  /** Automatic (the server translates from Arabic on save) or manual. Switching to manual keeps the text so it can be edited; switching back clears it. */
  setAuto(lang: HomeCardLanguage, auto: boolean): void {
    if (lang === 'ar' || this.model().languages[lang].auto === auto) return;
    // Back to automatic: the typed text is dropped, the server translates from Arabic again on the next save.
    this.patchLanguage(lang, auto ? { auto, title: '', description: '', ctaLabel: '' } : { auto });
  }

  /** True when an automatic language will be (re)translated by the next save: nothing stored yet for it. */
  willTranslateOnSave(lang: HomeCardLanguage): boolean {
    const l = this.model().languages[lang];
    return lang !== 'ar' && l.enabled && l.auto && !l.title.trim();
  }

  toggleIntent(intent: HomeCardIntent, on: boolean): void {
    this.patch({ intents: on ? [...new Set([...this.model().intents, intent])] : this.model().intents.filter(i => i !== intent) });
  }

  toggleGovernorate(id: number, on: boolean): void {
    this.patch({ targetGovernorateIds: on ? [...new Set([...this.model().targetGovernorateIds, id])] : this.model().targetGovernorateIds.filter(g => g !== id) });
  }

  /** Saves the editor (creating the draft the first time). Resolves to the saved card, or null when the server refused. */
  save(): Promise<AdminHomeCard | null> {
    if (this.saving()) return Promise.resolve(null);
    this.saving.set(true);
    this.serverProblems.set([]);
    const body = toUpsert(this.model());
    const id = this.current()?.id;
    const request = id ? this.api.update(id, body) : this.api.create(body);

    return new Promise(resolve => {
      request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: saved => {
          this.saving.set(false);
          this.current.set(saved);
          this.editing.set(saved.id);
          // The server may have translated automatic languages: show what it stored, and remember the languages for the next card.
          this.model.set(this.modelOf(saved));
          this.rememberLanguages(saved);
          this.upsertInList(saved);
          this.toast.success(id ? 'تم حفظ التعديلات.' : 'تم إنشاء البطاقة كمسودة. أضف صورة ثم انشرها عندما تكتمل.');
          resolve(saved);
        },
        error: err => {
          this.saving.set(false);
          this.serverProblems.set(extractErrorCodes(err).map(problemMessage));
          resolve(null);
        }
      });
    });
  }

  async saveAndPublish(): Promise<void> {
    const saved = await this.save();
    if (saved) this.transition(saved, 'publish');
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  transition(card: AdminHomeCard, action: HomeCardTransition): void {
    if (this.busyId() !== null) return;
    if (action === 'archive' && !confirm(`أرشفة البطاقة «${this.titleOf(card)}»؟ ستختفي من الصفحة الرئيسية فورًا.`)) return;

    this.busyId.set(card.id);
    this.serverProblems.set([]);
    this.api.transition(card.id, action).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: updated => {
        this.busyId.set(null);
        this.upsertInList(updated);
        if (this.current()?.id === updated.id) this.current.set(updated);
        this.toast.success(this.transitionMessage(updated, action));
        if (!this.includeArchived() && updated.status === 'Archived') this.cards.update(list => list.filter(c => c.id !== updated.id));
      },
      error: err => {
        this.busyId.set(null);
        this.serverProblems.set(extractErrorCodes(err).map(problemMessage));
      }
    });
  }

  delete(card: AdminHomeCard): void {
    if (this.busyId() !== null || card.status !== 'Archived') return;
    if (!confirm(`حذف البطاقة «${this.titleOf(card)}» نهائيًا من اللوحة؟ تبقى أرقامها محفوظة.`)) return;

    this.busyId.set(card.id);
    this.api.delete(card.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busyId.set(null);
        this.cards.update(list => list.filter(c => c.id !== card.id));
        if (this.current()?.id === card.id) this.closeEditor();
        this.toast.success('تم حذف البطاقة.');
      },
      error: err => {
        this.busyId.set(null);
        this.serverProblems.set(extractErrorCodes(err).map(problemMessage));
      }
    });
  }

  // ── Image ──────────────────────────────────────────────────────────────────

  onImagePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const card = this.current();
    if (!file || !card) return;

    if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
      this.serverProblems.set(['الصورة يجب أن تكون JPEG أو PNG أو WebP.']);
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      this.serverProblems.set(['حجم الصورة أكبر من 3 ميغابايت.']);
      return;
    }

    this.serverProblems.set([]);
    this.saving.set(true);
    this.api.uploadImage(card.id, file).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: updated => { this.saving.set(false); this.current.set(updated); this.upsertInList(updated); this.toast.success('تم رفع الصورة.'); },
      error: () => this.saving.set(false)
    });
  }

  removeImage(): void {
    const card = this.current();
    if (!card?.imageUrl) return;
    this.saving.set(true);
    this.api.removeImage(card.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: updated => { this.saving.set(false); this.current.set(updated); this.upsertInList(updated); },
      error: () => this.saving.set(false)
    });
  }

  // ── Stats ──────────────────────────────────────────────────────────────────

  loadStats(id: string, days = 30): void {
    this.statsLoading.set(true);
    this.api.stats(id, days).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: stats => { this.stats.set(stats); this.statsLoading.set(false); },
      error: () => { this.stats.set(null); this.statsLoading.set(false); }
    });
  }

  governorateLabel(key: string): string {
    return key === 'unknown' ? 'غير معروف' : this.governorateName(Number(key));
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  private rememberedLanguages(): HomeCardLanguage[] {
    try {
      const parsed = JSON.parse(safeGetItem(TARGET_LANGUAGES_STORAGE_KEY) ?? '[]') as unknown;
      return Array.isArray(parsed) ? parsed.filter((l): l is HomeCardLanguage => (HOME_CARD_LANGUAGES as readonly string[]).includes(l) && l !== 'ar') : [];
    } catch {
      return [];
    }
  }

  private rememberLanguages(card: AdminHomeCard): void {
    safeSetItem(TARGET_LANGUAGES_STORAGE_KEY, JSON.stringify(card.translations.map(t => t.language).filter(l => l !== 'ar')));
  }

  private upsertInList(card: AdminHomeCard): void {
    this.cards.update(list => list.some(c => c.id === card.id) ? list.map(c => (c.id === card.id ? card : c)) : [card, ...list]);
  }

  private modelOf(card: AdminHomeCard): EditorModel {
    const model = emptyEditorModel();
    for (const lang of HOME_CARD_LANGUAGES) model.languages[lang].enabled = false;
    for (const t of card.translations) {
      const lang = t.language as HomeCardLanguage;
      if (model.languages[lang]) {
        model.languages[lang] = { enabled: true, auto: lang !== 'ar' && t.isAuto === true, title: t.title, description: t.description, ctaLabel: t.ctaLabel ?? '' };
      }
    }
    return {
      ...model,
      priority: card.priority, accountAudience: card.accountAudience, badge: card.badge, intents: [...card.intents],
      targetGovernorateIds: [...card.targetGovernorateIds], linkUrl: card.linkUrl ?? '', showCta: card.showCta,
      timeZoneId: card.timeZoneId || 'Asia/Damascus',
      startsAtLocal: utcIsoToZonedLocal(card.startsAtUtc, card.timeZoneId || 'Asia/Damascus'),
      endsAtLocal: utcIsoToZonedLocal(card.endsAtUtc, card.timeZoneId || 'Asia/Damascus')
    };
  }

  private transitionMessage(card: AdminHomeCard, action: HomeCardTransition): string {
    switch (action) {
      case 'publish':
        return card.effectiveStatus === 'Scheduled' ? 'تم النشر، وستظهر البطاقة عند موعد بدايتها.' : 'تم النشر وهي ظاهرة الآن للزوار.';
      case 'pause': return 'تم إيقاف البطاقة وأُخفيت عن الزوار فورًا.';
      case 'archive': return 'تمت الأرشفة.';
      default: return 'أُعيدت البطاقة كمسودة؛ راجعها وانشرها عن قصد.';
    }
  }
}
