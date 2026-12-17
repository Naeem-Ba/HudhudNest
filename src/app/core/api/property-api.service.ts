import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { BackendApiService, QueryValue, RequestOptions } from '../api/backend-api.service';
import { ApiPagedResult, normalizePagedResult, PagedResult, unwrapItems } from '../models/api.model';
import { AvailableFloors, DuplicateCheckResult, Property, PropertyFilterDto } from '../models/property.model';
import { OwnerSelectableStatus } from '../../shared/utils/listing-status';
import { photoKey } from '../../shared/utils/photo-key';

/**
 * Mirrors HudhudNestApi.Application.Listings.DTOs.ListingExtensionQuoteDto exactly
 * (camelCase — Program.cs sets JsonNamingPolicy.CamelCase). A quote, not a receipt:
 * the listing is not extended until an admin confirms the fee (see
 * PropertyApiService.requestListingExtension's doc comment).
 */
export interface ListingExtensionQuote {
  transactionId: string;
  propertyId: string;
  amountUsd: number;
  extensionDays: number;
  expiresAt: string | null;
  graceEndsAt: string | null;
  isExistingPendingFee: boolean;
}

/**
 * The part of a list request that decides which floors exist: the floor filter itself, paging, ordering and the interest
 * ranking are not part of the question (they would only split the server's response cache).
 */
export function toFloorScope(filter: PropertyFilterDto): PropertyFilterDto {
  const {
    page: _page, pageSize: _pageSize, sortBy: _sortBy, sortDescending: _sortDescending,
    interestGovernorateIds: _interest, floorFrom: _from, floorTo: _to, floorMode: _mode, ...scope
  } = filter;
  return scope;
}

@Injectable({ providedIn: 'root' })
export class PropertyApiService {
  constructor(private readonly api: BackendApiService) {}

  getProperties(filter: PropertyFilterDto = {}): Observable<Property[]> {
    return this.getPropertiesPaged(filter).pipe(map(result => result.items));
  }

  getPropertiesPaged(filter: PropertyFilterDto = {}): Observable<PagedResult<Property>> {
    const page = filter.page ?? 1;
    const pageSize = filter.pageSize ?? 20;

    return this.api
      .get<Property[] | ApiPagedResult<Property>>(
        '/properties',
        this.toQuery(filter)
      )
      .pipe(
        map(response => normalizePagedResult(
          response,
          item => this.toProperty(item),
          page,
          pageSize
        ))
      );
  }

  /**
   * GET /properties/floors — the floors that exist among the listings matching the same filters as the list. The floor
   * filter itself, paging, ordering and the interest ranking are not part of the question, so they are left out (they
   * would only split the server's response cache).
   */
  getAvailableFloors(filter: PropertyFilterDto = {}): Observable<AvailableFloors> {
    return this.api.get<AvailableFloors>('/properties/floors', this.toQuery(toFloorScope(filter)));
  }

  /**
   * Loads only the authenticated user's own listings.
   * This avoids the unsafe frontend fallback of requesting all properties and
   * filtering them by ownerId on the client.
   *
   * ✅ تنظيف: أُزيل fallback كان يتراجع عند 404 إلى GET /properties/my
   * (مفرد) — هذا المسار غير موجود بالباك اند الحالي إطلاقاً (PropertiesController
   * يوفّر فقط GET /properties/mine بصيغة الجمع). كود ميت لا يُنفَّذ أبدًا؛
   * تأكدت من ذلك بفحص PropertiesController.cs مباشرة قبل الحذف.
   */
  getMyProperties(): Observable<Property[]> {
    return this.getPropertyCollection('/properties/mine');
  }

  getProperty(id: string): Observable<Property> {
    return this.api
      .get<unknown>(`/properties/${id}`)
      .pipe(map(item => this.toProperty(item)));
  }

  /**
   * ✅ إضافة: GET /properties/{id}/manage — نقطة مخصصة لصفحة التعديل، مصممة
   * لتُرجع العقار للمالك أو الأدمن حتى لو لم يكن منشوراً بعد (Draft)، بينما
   * getProperty() العام أعلاه يعتمد على GetPublishedByIdWithDetailsAsync
   * بالباك اند ويرفض أي عقار غير منشور بـ 404 — حتى لصاحبه. كما يتحقق الخادم
   * من الملكية صراحة هنا (403 لغير المالك/الأدمن) بدل الاعتماد فقط على تحقق
   * الملكية عند الحفظ. شكل الاستجابة مطابق تماماً لـ getProperty() (نفس
   * PropertyDto بالباك اند)، لذا toProperty() هنا تعمل دون أي تعديل.
   */
  getPropertyForManagement(id: string): Observable<Property> {
    return this.api
      .get<unknown>(`/properties/${id}/manage`)
      .pipe(map(item => this.toProperty(item)));
  }

  deleteProperty(id: string): Observable<void> {
    return this.api.delete<void>(`/properties/${id}`);
  }

  createProperty(payload: unknown): Observable<unknown> {
    return this.api.post<unknown>('/properties', payload);
  }

  updateProperty(id: string, payload: unknown): Observable<unknown> {
    return this.api.put<unknown>(`/properties/${id}`, payload);
  }

  /** PUT /properties/{id}/branch — the branch of the listing's office it is handled from; null clears it. Owner only. */
  setPropertyBranch(id: string, branchId: string | null): Observable<void> {
    return this.api.put<void>(`/properties/${id}/branch`, { branchId });
  }

  /**
   * POST /properties/{id}/office — publishes one of the caller's own older listings under the office they belong to
   * now. There is no undo; an active listing needs a free seat in the office's quota (409 otherwise).
   */
  linkPropertyToOffice(id: string, branchId: string | null = null): Observable<void> {
    return this.api.post<void>(`/properties/${id}/office`, { branchId });
  }

  /**
   * Moves a listing to another status (Available, Reserved, Sold, Rented, Archived). The API has
   * no dedicated endpoint: PUT /properties/{id} applies only the fields present in the body, so
   * sending `status` alone changes nothing else. Owner (or agency member) only, enforced by the server.
   */
  /**
   * PATCH /properties/{id}/status: the publisher, or the owner of the listing's office (for an agent's listing).
   * The API refuses Sold on a rental and Rented on a sale (409 LISTING_STATUS_NOT_FOR_TYPE) and Expired either way.
   */
  updateStatus(id: string, status: OwnerSelectableStatus): Observable<unknown> {
    return this.api.patch<unknown>(`/properties/${id}/status`, { status });
  }

  uploadImages(propertyId: string, formData: FormData, options?: RequestOptions): Observable<unknown[]> {
    return this.api.postFormData<unknown[]>(
      `/properties/${propertyId}/images`,
      formData,
      options
    );
  }

  // 📌 قرار معماري موثَّق: الباك اند يوفر أيضاً GET منفصل لجلب صور عقار محدد
  // (PropertyImagesController.GetAll)، لكن الواجهة لا تستدعيه مباشرة لأن كل
  // نقاط الاستهلاك الحالية (بطاقة العقار، صفحة التفاصيل، نموذج التعديل) تحصل
  // على الصور أصلاً ضمن استجابة GetProperty/GetPropertyForManagement (نفس
  // PropertyDto يتضمن Images/ImageUrls). يستحق إضافة هذه النقطة لاحقاً فقط إذا
  // ظهرت شاشة تحتاج تحديث الصور دون إعادة تحميل بيانات العقار كاملة.

  /**
   * ينشر إعلاناً في وضع مسودة أو مخفيّ. الإخفاء له `unpublishProperty` (QA المرحلة 8، P8-D06a).
   *
   * 📌 قرار معماري موثَّق: الباك اند (PropertiesController) يقبل هذا المسار
   * نفسه عبر PATCH و POST معاً (نفس الـ handler بالضبط) — الأرجح أن POST كان
   * الفعل الأصلي واستُبدل بـ PATCH لاحقاً (الأنسب دلاليًا لعملية "تحديث حالة")
   * وتُرك POST لتوافقية النسخ القديمة. الواجهة تستخدم PATCH فقط عمدًا، وهذا
   * ليس نقصًا يحتاج إصلاحًا.
   */
  publishProperty(id: string): Observable<void> {
    return this.api.patch<void>(`/properties/${id}/publish`);
  }

  /** يُخفي إعلاناً عن الموقع دون حذفه (للمالك). الإظهار من جديد عبر `publishProperty`. */
  unpublishProperty(id: string): Observable<void> {
    return this.api.post<void>(`/properties/${id}/unpublish`, {});
  }

  /**
   * بحث جغرافي عبر PostGIS. radiusKm محدود إلى 50 كم من طرف الخادم،
   * ونمرره كما هو هنا دون تكرار التحقق كي لا نخفي أخطاء الخادم الحقيقية.
   */
  geoSearch(
    latitude: number,
    longitude: number,
    radiusKm = 5,
    filter: PropertyFilterDto = {}
  ): Observable<PagedResult<Property>> {
    const page = filter.page ?? 1;
    const pageSize = filter.pageSize ?? 20;

    const query: Record<string, QueryValue> = {
      ...this.toQuery(filter),
      latitude,
      longitude,
      radiusKm
    };

    return this.api
      .get<Property[] | ApiPagedResult<Property>>('/properties/geo-search', query)
      .pipe(
        map(response => normalizePagedResult(
          response,
          item => this.toProperty(item),
          page,
          pageSize
        ))
      );
  }

  /**
   * Phase-0, Task 2 — PATCH /properties/{id}/confirm-availability. Owner-only
   * on the backend (ForbiddenException for anyone else); the frontend also
   * gates the button behind isOwner (see property-detail.page.ts) so a
   * non-owner never even sees it, but the server check is what actually
   * enforces this.
   */
  confirmAvailability(id: string): Observable<void> {
    return this.api.patch<void>(`/properties/${id}/confirm-availability`);
  }

  /**
   * POST /properties/{id}/extension — PropertiesController.RequestExtension. Records a
   * pending fee for extending ONE expired-or-nearly-expired listing by one publication
   * period; does NOT extend the listing itself (no payment gateway exists yet — an admin
   * settles the fee via the admin dashboard, which is what actually applies the
   * extension). Idempotent on the backend: calling this again while a fee is still
   * pending returns the SAME transaction instead of stacking a second charge — see
   * ListingExtensionQuote.isExistingPendingFee.
   */
  requestListingExtension(propertyId: string): Observable<ListingExtensionQuote> {
    return this.api.post<ListingExtensionQuote>(`/properties/${propertyId}/extension`, {});
  }

  /** يعيّن صورة موجودة مسبقاً كصورة رئيسية (غلاف) للعقار. */
  setMainImage(propertyId: string, imageId: string): Observable<unknown> {
    return this.api.patch<unknown>(`/properties/${propertyId}/images/${imageId}/setmain`);
  }

  /** يحذف صورة محفوظة فعلياً من الخادم (وليس فقط من قائمة الرفع المحلية). */
  deleteImage(propertyId: string, imageId: string): Observable<void> {
    return this.api.delete<void>(`/properties/${propertyId}/images/${imageId}`);
  }

  /**
   * Phase-0, Task 4 — GET /properties/check-duplicate. Advisory only, never
   * blocks submission; ownerId is derived server-side from the JWT, not sent
   * here. listingType is the numeric enum value (ForRent=1, ForSale=2), which
   * matches property-form.page.ts's form.listingType control directly.
   */
  checkDuplicate(params: {
    neighborhoodId: number | null;
    area: number | null;
    price: number | null;
    listingType: number;
  }): Observable<DuplicateCheckResult> {
    return this.api
      .get<unknown>('/properties/check-duplicate', {
        neighborhoodId: params.neighborhoodId ?? undefined,
        area: params.area ?? undefined,
        price: params.price ?? undefined,
        listingType: params.listingType
      })
      .pipe(map(item => this.toDuplicateCheckResult(item)));
  }

  private toDuplicateCheckResult(item: unknown): DuplicateCheckResult {
    const result = (item as Record<string, unknown>);
    const rawCandidates = Array.isArray(result['candidates']) ? result['candidates'] : [];

    return {
      hasPotentialDuplicates: Boolean(result['hasPotentialDuplicates']),
      candidates: rawCandidates.map(candidate => {
        const c = (candidate as Record<string, unknown>);
        return {
          propertyId: String(c['propertyId'] ?? ''),
          title: String(c['title'] ?? ''),
          isSameOwner: Boolean(c['isSameOwner']),
          matchReason: String(c['matchReason'] ?? '')
        };
      })
    };
  }

  private getPropertyCollection(path: string): Observable<Property[]> {
    return this.api
      .get<Property[] | ApiPagedResult<Property>>(path)
      .pipe(map(response => unwrapItems(response).map(item => this.toProperty(item))));
  }

  private toQuery(filter: PropertyFilterDto): Record<string, QueryValue> {
    const query: Record<string, QueryValue> = {};

    Object.entries(filter).forEach(([key, value]) => {
      if (key === 'isPublished') {
        return;
      }

      if (Array.isArray(value)) {
        if (value.length > 0) {
          query[key] = value.map(String);
        }
        return;
      }

      if (value !== undefined && value !== null && value !== '') {
        query[key] = value as QueryValue;
      }
    });

    return query;
  }

  private toProperty(item: unknown): Property {
    const property = (item as Record<string, unknown>);
    const images = this.normalizeImages(property);

    return {
      ...(property as Partial<Property>),
      id: String(property['id'] ?? ''),
      title: String(property['title'] ?? ''),
      city: String(property['city'] ?? ''),
      images,
      imageUrls: this.toStringArray(property['imageUrls'])
    } as Property;
  }

  private normalizeImages(property: Record<string, unknown>): Property['images'] {
    const rawImages = property['images'];
    const images = Array.isArray(rawImages) ? rawImages : [];

    const normalized: NonNullable<Property['images']> = images
      .map(image => (image as Record<string, unknown>))
      .map(image => ({
        id: image['id'] === undefined || image['id'] === null ? undefined : String(image['id']),
        url: String(image['url'] ?? ''),
        isMain: Boolean(image['isMain']),
        altText: image['altText'] === undefined || image['altText'] === null ? undefined : String(image['altText']),
        sortOrder: typeof image['sortOrder'] === 'number' ? image['sortOrder'] : undefined,
        srcSet: typeof image['srcSet'] === 'string' ? image['srcSet'] : undefined
      }))
      .filter(image => !!image.url);

    if (normalized.some(image => image.sortOrder !== undefined)) {
      normalized.sort((left, right) =>
        (left.sortOrder ?? Number.MAX_SAFE_INTEGER) - (right.sortOrder ?? Number.MAX_SAFE_INTEGER)
      );
    }

    // The main photo and the page-size list can carry the same photo at two sizes, so they are matched by the photo
    // itself (provider id), not by URL; otherwise the first photo would appear twice.
    const same = (left: string, right: string) => photoKey(left) === photoKey(right);
    const srcSets = Array.isArray(property['imageSrcSets']) ? (property['imageSrcSets'] as unknown[]) : [];
    const rawUrls = this.toStringArray(property['imageUrls']);

    const mainImageUrl = property['mainImageUrl'];
    const mainSrcSet = typeof property['mainImageSrcSet'] === 'string' ? (property['mainImageSrcSet'] as string) : undefined;
    if (typeof mainImageUrl === 'string' && mainImageUrl.trim()
      && !normalized.some(image => same(image.url, mainImageUrl))) {
      normalized.unshift({ url: mainImageUrl, isMain: true, srcSet: mainSrcSet });
    }

    rawUrls.forEach((url, index) => {
      const existing = normalized.find(image => same(image.url, url));
      const srcSet = typeof srcSets[index] === 'string' ? (srcSets[index] as string) : undefined;
      if (!existing) {
        normalized.push({ url, isMain: false, srcSet });
      } else if (!existing.srcSet && srcSet) {
        existing.srcSet = srcSet;   // the page-size entry brings the sizes the card-size one did not have
      }
    });

    return normalized;
  }

  private toStringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.map(String).filter(Boolean) : [];
  }
}
