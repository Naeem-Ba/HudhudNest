/**
 * The listing date filter of the search (24h / 7d / 30d / 90d / custom range), on the date the user chooses:
 * the original publication, or the last activity (renewal, else publication). The API takes instants (UTC);
 * the user picks calendar days in their own time zone, so a chosen range is the start of the first day to the
 * start of the day after the last day, in that time zone.
 */
export type DatePreset = '' | '24h' | '7d' | '30d' | '90d' | 'custom';
export type DateBasis = 'activity' | 'published';

export const DATE_PRESETS: readonly DatePreset[] = ['', '24h', '7d', '30d', '90d', 'custom'];

export interface DateFilterQuery {
  datePreset?: string;
  dateBasis?: string;
  dateFrom?: string;
  dateTo?: string;
}

const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;

export function parseDatePreset(value: string | null): DatePreset {
  return (DATE_PRESETS as readonly string[]).includes(value ?? '') ? (value as DatePreset) ?? '' : '';
}

export function parseDateBasis(value: string | null): DateBasis {
  return value === 'published' ? 'published' : 'activity';
}

/** A yyyy-mm-dd day as a local calendar day, or null when it is not one (the URL is user-editable). */
export function parseDayText(value: string | null | undefined): Date | null {
  if (!value || !DAY_TEXT.test(value)) return null;
  const [y = 0, m = 0, d = 0] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

/** 'inverted' when the last day is before the first, 'missing' when a custom range has neither day. */
export function validateDateFilter(preset: DatePreset, fromText: string, toText: string): 'inverted' | 'missing' | null {
  if (preset !== 'custom') return null;
  const from = parseDayText(fromText);
  const to = parseDayText(toText);
  if (!from && !to) return 'missing';
  if (from && to && to.getTime() < from.getTime()) return 'inverted';
  return null;
}

/**
 * The query parameters for the API. Nothing for "all"; the basis only when a window is set (it has no meaning
 * otherwise). `oldestFirst` also needs the basis because the order follows it.
 */
export function toDateFilterQuery(
  preset: DatePreset, basis: DateBasis, fromText: string, toText: string, orderNeedsBasis = false
): DateFilterQuery {
  const query: DateFilterQuery = {};
  if (preset && validateDateFilter(preset, fromText, toText) === null) {
    query.datePreset = preset;
    if (preset === 'custom') {
      const from = parseDayText(fromText);
      const to = parseDayText(toText);
      if (from) query.dateFrom = from.toISOString();
      if (to) query.dateTo = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1).toISOString();
    }
  }
  if (query.datePreset || orderNeedsBasis) query.dateBasis = basis;
  return query;
}
