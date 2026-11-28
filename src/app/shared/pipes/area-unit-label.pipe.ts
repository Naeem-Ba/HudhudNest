import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

/** Backend AreaUnit names (HudhudNestApi.Domain.Listings.Enums.AreaUnit) and their short-label keys. */
const SQUARE_METER_KEY = 'COMMON.AREA_UNITS.SquareMeter';
const AREA_UNIT_KEYS: Readonly<Record<string, string>> = {
  SquareMeter: SQUARE_METER_KEY,
  Qasabah: 'COMMON.AREA_UNITS.Qasabah',
  Dunum: 'COMMON.AREA_UNITS.Dunum',
  Hectare: 'COMMON.AREA_UNITS.Hectare'
};

/**
 * Translation key for a listing's area unit. A missing unit means a record from before the unit was stored,
 * when every area was in square metres. Returns null for a value this app does not know, so callers can show it
 * as received instead of claiming square metres.
 */
export function areaUnitKey(unit: string | null | undefined): string | null {
  if (unit === null || unit === undefined || unit === '') return SQUARE_METER_KEY;
  return AREA_UNIT_KEYS[unit] ?? null;
}

/** Short label of the unit the owner chose ("m²", "dunum", ...), in the language on screen. */
@Pipe({ name: 'areaUnitLabel', standalone: true, pure: false })
export class AreaUnitLabelPipe implements PipeTransform {
  private readonly translate = inject(TranslateService);

  transform(unit: string | null | undefined): string {
    const key = areaUnitKey(unit);
    return key ? this.translate.instant(key) : String(unit);
  }
}
