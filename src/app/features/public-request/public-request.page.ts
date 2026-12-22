import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { LookupsApiService, CurrencyLookup, PropertyTypeLookup, StructuredLocationLookup, pickLocalizedName } from '../../core/api/lookups-api.service';
import { propertyTypeName } from '../../core/i18n/lookup-names';
import { PropertyApiService } from '../../core/api/property-api.service';
import { LeadSubmitFailure, PublicLeadsService, classifyLeadFailure } from '../../core/api/public-leads.service';
import { PHONE_E164_PATTERN, toAsciiDigits } from '../../core/auth/phone-number';
import { PRIVACY_POLICY_VERSION } from '../../core/models/consent-versions';
import { LEAD_CONTACT_TIMES, LeadKind, SubmitPublicLeadBody } from '../../core/models/public-lead.model';
import { PageMetaService } from '../../core/services/page-meta.service';
import { TurnstileHandle, renderTurnstile } from './turnstile';

/** Dial codes offered first; the list is deliberately short (the diaspora the platform serves) plus a free "other". */
export const DIAL_CODES: readonly { code: string; label: string }[] = [
  { code: '+963', label: '🇸🇾 +963' }, { code: '+961', label: '🇱🇧 +961' }, { code: '+962', label: '🇯🇴 +962' },
  { code: '+964', label: '🇮🇶 +964' }, { code: '+90', label: '🇹🇷 +90' }, { code: '+49', label: '🇩🇪 +49' },
  { code: '+966', label: '🇸🇦 +966' }, { code: '+971', label: '🇦🇪 +971' }, { code: '+965', label: '🇰🇼 +965' },
  { code: '+974', label: '🇶🇦 +974' }, { code: '+20', label: '🇪🇬 +20' }, { code: '+43', label: '🇦🇹 +43' },
  { code: '+46', label: '🇸🇪 +46' }, { code: '+31', label: '🇳🇱 +31' }, { code: '+33', label: '🇫🇷 +33' },
  { code: '+44', label: '🇬🇧 +44' }, { code: '+1', label: '🇺🇸 +1' }
];

const NAME_MAX = 120;
const DETAILS_MAX = 2000;

/** Server validation code -> translation key (PUBLIC_REQUEST.ERR.*). Anything unlisted falls back to the generic text. */
const ERROR_KEYS: Record<string, string> = {
  NAME_REQUIRED: 'NAME', NAME_TOO_LONG: 'NAME', EMAIL_INVALID: 'EMAIL', CONSENT_REQUIRED: 'CONSENT',
  BUDGET_INVALID: 'BUDGET', BUDGET_RANGE: 'BUDGET_RANGE', CURRENCY_INVALID: 'CURRENCY', CURRENCY_REQUIRED: 'CURRENCY',
  PERSONS_INVALID: 'PERSONS', RENT_MONTHS_INVALID: 'MONTHS', GOVERNORATE_REQUIRED: 'GOVERNORATE', PLACE_INVALID: 'GOVERNORATE',
  PROPERTY_TYPE_INVALID: 'PROPERTY_TYPE', DETAILS_TOO_LONG: 'DETAILS', PHONE_NUMBER_INVALID: 'PHONE'
};

/**
 * Public buy/rent request: no account needed. One request is stored once on the server and handed to the matching
 * offices there; this page only collects it. It keeps everything the visitor typed when the send fails, reuses one
 * idempotency key per form instance (a retry or double click can never create a second request) and shows the
 * reference number on success.
 */
@Component({
  selector: 'app-public-request-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, TranslateModule],
  templateUrl: './public-request.page.html',
  styleUrl: './public-request.page.scss'
})
export class PublicRequestPage implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly leads = inject(PublicLeadsService);
  private readonly lookups = inject(LookupsApiService);
  private readonly properties = inject(PropertyApiService);
  private readonly translate = inject(TranslateService);
  private readonly pageMeta = inject(PageMetaService);
  private readonly destroyRef = inject(DestroyRef);

  readonly dialCodes = DIAL_CODES;
  readonly contactTimes = LEAD_CONTACT_TIMES;
  readonly nameMax = NAME_MAX;
  readonly detailsMax = DETAILS_MAX;

  readonly form = this.fb.nonNullable.group({
    kind: this.fb.nonNullable.control<LeadKind>('Buy'),
    fullName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(NAME_MAX)]],
    phoneCountryCode: ['+963'],
    phone: ['', [Validators.required]],
    preferredContact: this.fb.nonNullable.control<'Phone' | 'WhatsApp'>('Phone'),
    email: ['', [trimmedEmail, Validators.maxLength(254)]],
    governorateId: this.fb.control<number | null>(null),
    districtId: this.fb.control<number | null>(null),
    propertyTypeId: this.fb.control<number | null>(null),
    budgetMin: this.fb.control<number | null>(null, [Validators.min(0)]),
    budgetMax: this.fb.control<number | null>(null, [Validators.min(0)]),
    currencyCode: [''],
    details: ['', [Validators.maxLength(DETAILS_MAX)]],
    personsCount: this.fb.control<number | null>(null, [Validators.min(1), Validators.max(50)]),
    rentMonths: this.fb.control<number | null>(null, [Validators.min(1), Validators.max(120)]),
    contactTime: this.fb.nonNullable.control<'Anytime' | 'Morning' | 'Afternoon' | 'Evening'>('Anytime'),
    privacyConsent: [false, [Validators.requiredTrue]],
    marketingConsent: [false],
    emailTrackingCode: [false],
    website: ['']
  });

  readonly governorates = signal<StructuredLocationLookup[]>([]);
  readonly districts = signal<StructuredLocationLookup[]>([]);
  readonly propertyTypes = signal<PropertyTypeLookup[]>([]);
  readonly currencies = signal<CurrencyLookup[]>([]);
  readonly lang = signal(this.translate.currentLang || this.translate.defaultLang || 'ar');

  /** The listing the request is about (from ?property=); it decides place, type and currency on the server. */
  readonly propertyId = signal<string | null>(null);
  readonly propertyTitle = signal<string | null>(null);
  readonly propertyUnavailable = signal(false);
  /** True when the listing belongs to a private owner (no office): the request then goes to the offices of the listing's area. */
  readonly propertyIsPrivateOwner = signal(false);

  readonly kind = signal<LeadKind>('Buy');
  readonly submitting = signal(false);
  readonly submitted = signal(false);
  readonly failure = signal<LeadSubmitFailure | null>(null);
  readonly serverFieldKeys = signal<string[]>([]);
  readonly attempted = signal(false);
  readonly reference = signal<string | null>(null);
  /** The one-time tracking code, kept in memory only for the success screen (never stored, never in a URL). */
  readonly trackingCode = signal<string | null>(null);
  readonly codeCopied = signal(false);
  readonly duplicate = signal(false);
  readonly copied = signal(false);
  readonly challengeSiteKey = signal<string | null>(null);
  readonly challengeFailed = signal(false);

  private readonly challengeHost = viewChild<ElementRef<HTMLElement>>('challengeHost');
  private challengeToken: string | null = null;
  private challengeHandle: TurnstileHandle | null = null;

  /** Reused by every retry of this form; only "send another request" makes a new one. */
  private idempotencyKey = newKey();
  private openedAt = Date.now();

  readonly placeFixedByProperty = computed(() => !!this.propertyId() && !this.propertyUnavailable());
  readonly isRent = computed(() => this.kind() === 'Rent');

  constructor() {
    this.translate.onLangChange.pipe(takeUntilDestroyed()).subscribe(e => this.lang.set(e.lang));

    effect(() => {
      const key = this.challengeSiteKey();
      const host = this.challengeHost()?.nativeElement;
      if (!key || !host || this.challengeHandle) return;
      void renderTurnstile(host, key,
        token => { this.challengeToken = token; this.challengeFailed.set(false); this.submit(); },
        () => this.challengeFailed.set(true)
      ).then(handle => { this.challengeHandle = handle; });
    });
    this.destroyRef.onDestroy(() => this.challengeHandle?.remove());
  }

  ngOnInit(): void {
    this.pageMeta.noindex(this.destroyRef);

    const params = this.route.snapshot.queryParamMap;
    const kindParam = (params.get('kind') ?? '').toLowerCase();
    this.setKind(kindParam === 'rent' ? 'Rent' : 'Buy');

    const propertyParam = params.get('property');
    if (propertyParam && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(propertyParam)) {
      this.propertyId.set(propertyParam);
      this.properties.getProperty(propertyParam).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: p => { this.propertyTitle.set(p.title || null); this.propertyIsPrivateOwner.set(!p.agencyId); },
        error: () => { this.propertyUnavailable.set(true); this.propertyId.set(null); }
      });
    }

    this.lookups.getGovernorates().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: g => this.governorates.set(g), error: () => this.governorates.set([]) });
    this.lookups.getPropertyTypeCatalog().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: t => this.propertyTypes.set(t), error: () => this.propertyTypes.set([]) });
    this.lookups.getCurrencies().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: c => {
        this.currencies.set(c);
        if (!this.form.controls.currencyCode.value) this.form.controls.currencyCode.setValue(c.find(x => x.code === 'USD')?.code ?? c[0]?.code ?? '');
      },
      error: () => this.currencies.set([])
    });

    this.form.controls.governorateId.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(id => {
      this.form.controls.districtId.setValue(null);
      this.districts.set([]);
      if (id) this.lookups.getDistricts(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: d => this.districts.set(d), error: () => this.districts.set([]) });
    });
  }

  setKind(kind: LeadKind): void {
    this.kind.set(kind);
    this.form.controls.kind.setValue(kind);
  }

  placeName(item: StructuredLocationLookup | PropertyTypeLookup | CurrencyLookup): string {
    return pickLocalizedName(item as { nameAr: string; nameEn: string }, this.lang());
  }

  propertyTypeName(item: PropertyTypeLookup): string {
    return propertyTypeName(this.translate, item, this.lang());
  }

  /** National number joined with the dial code the same way the server does (digits only, no trunk zero). */
  phoneE164(): string {
    const code = toAsciiDigits(this.form.controls.phoneCountryCode.value).replace(/\D/g, '').replace(/^0+/, '');
    const national = toAsciiDigits(this.form.controls.phone.value).replace(/\D/g, '').replace(/^0+/, '');
    return `+${code}${national}`;
  }

  phoneInvalid(): boolean {
    return !PHONE_E164_PATTERN.test(this.phoneE164());
  }

  budgetRangeInvalid(): boolean {
    const { budgetMin, budgetMax } = this.form.getRawValue();
    return budgetMin != null && budgetMax != null && budgetMin > budgetMax;
  }

  governorateMissing(): boolean {
    return !this.placeFixedByProperty() && !this.form.controls.governorateId.value;
  }

  currencyMissing(): boolean {
    const { budgetMin, budgetMax, currencyCode } = this.form.getRawValue();
    return (budgetMin != null || budgetMax != null) && !currencyCode;
  }

  /** Whether a field should show its error: after a send attempt, or once the visitor touched it. */
  show(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || this.attempted());
  }

  /** True when everything the browser can check is fine; the server still validates again. */
  private clientValid(): boolean {
    return this.form.valid && !this.phoneInvalid() && !this.budgetRangeInvalid() && !this.governorateMissing() && !this.currencyMissing();
  }

  submit(): void {
    this.attempted.set(true);
    this.form.markAllAsTouched();
    if (this.submitting() || this.submitted()) return;
    this.serverFieldKeys.set([]);
    if (!this.clientValid()) {
      this.failure.set(null);
      this.focusFirstInvalid();
      return;
    }

    const v = this.form.getRawValue();
    const body: SubmitPublicLeadBody = {
      idempotencyKey: this.idempotencyKey,
      kind: v.kind,
      fullName: v.fullName.trim(),
      phoneCountryCode: v.phoneCountryCode,
      phone: v.phone.trim(),
      preferredContact: v.preferredContact,
      email: v.email.trim() || undefined,
      contactTime: v.contactTime,
      propertyId: this.propertyId() ?? undefined,
      governorateId: this.placeFixedByProperty() ? undefined : v.governorateId ?? undefined,
      districtId: this.placeFixedByProperty() ? undefined : v.districtId ?? undefined,
      propertyTypeId: this.placeFixedByProperty() ? undefined : v.propertyTypeId ?? undefined,
      budgetMin: v.budgetMin ?? undefined,
      budgetMax: v.budgetMax ?? undefined,
      currencyCode: v.budgetMin != null || v.budgetMax != null ? v.currencyCode : undefined,
      details: v.details.trim() || undefined,
      personsCount: v.kind === 'Rent' ? v.personsCount ?? undefined : undefined,
      rentMonths: v.kind === 'Rent' ? v.rentMonths ?? undefined : undefined,
      language: this.lang(),
      privacyConsent: v.privacyConsent,
      marketingConsent: v.marketingConsent,
      emailTrackingCode: !!v.email.trim() && v.emailTrackingCode ? true : undefined,
      policyVersion: PRIVACY_POLICY_VERSION,
      website: v.website,
      fillMilliseconds: Date.now() - this.openedAt,
      challengeToken: this.challengeToken ?? undefined
    };

    this.submitting.set(true);
    this.failure.set(null);
    this.leads.submit(body).subscribe({
      next: result => {
        this.submitting.set(false);
        this.submitted.set(true);
        this.reference.set(result.referenceCode);
        this.trackingCode.set(result.trackingCode ?? null);
        this.duplicate.set(result.duplicate);
        this.challengeHandle?.remove();
        this.challengeHandle = null;
        this.challengeSiteKey.set(null);
        if (typeof window !== 'undefined') window.scrollTo?.({ top: 0 });
      },
      error: err => {
        this.submitting.set(false);
        this.challengeToken = null;
        const failure = classifyLeadFailure(err);
        this.failure.set(failure);
        if (failure.kind === 'challenge') {
          this.challengeFailed.set(false);
          // A fresh widget is needed for each challenge.
          this.challengeHandle?.remove();
          this.challengeHandle = null;
          this.challengeSiteKey.set(null);
          queueMicrotask(() => this.challengeSiteKey.set(failure.siteKey));
        }
        if (failure.kind === 'fields') {
          this.serverFieldKeys.set([...new Set(failure.codes.map(c => ERROR_KEYS[c]).filter((k): k is string => !!k))]);
        }
      }
    });
  }

  async copyReference(): Promise<void> {
    const ref = this.reference();
    if (!ref) return;
    try {
      await navigator.clipboard.writeText(ref);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2500);
    } catch { /* the reference stays selectable on screen */ }
  }

  async copyCode(): Promise<void> {
    const code = this.trackingCode();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      this.codeCopied.set(true);
      setTimeout(() => this.codeCopied.set(false), 2500);
    } catch { /* the code stays selectable on screen */ }
  }

  /** After success: a clean form with a new idempotency key (a different request, not a retry). */
  another(): void {
    this.idempotencyKey = newKey();
    this.openedAt = Date.now();
    const keep = this.form.getRawValue();
    this.form.reset({ kind: keep.kind, phoneCountryCode: keep.phoneCountryCode, currencyCode: keep.currencyCode, contactTime: 'Anytime', preferredContact: 'Phone' });
    this.attempted.set(false);
    this.submitted.set(false);
    this.reference.set(null);
    this.trackingCode.set(null);
    this.codeCopied.set(false);
    this.failure.set(null);
  }

  private focusFirstInvalid(): void {
    queueMicrotask(() => {
      const el = document.querySelector<HTMLElement>('.request-form .is-invalid, .request-form .ng-invalid.ng-touched');
      el?.focus?.();
    });
  }
}

/** Same rule as the server's (x@y.z, no spaces inside), but a space typed or pasted around the address is not an error. */
function trimmedEmail(control: AbstractControl): ValidationErrors | null {
  const value = String(control.value ?? '').trim();
  return value === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) ? null : { email: true };
}

function newKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  c?.getRandomValues?.(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') || `k${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
}
