import { parseDateBasis, parseDatePreset, parseDayText, toDateFilterQuery, validateDateFilter } from './listing-date-filter';

describe('listing date filter', () => {
  it('sends nothing for "all"', () => {
    expect(toDateFilterQuery('', 'activity', '', '')).toEqual({});
  });

  it('sends the preset and the basis the user chose', () => {
    expect(toDateFilterQuery('7d', 'published', '', '')).toEqual({ datePreset: '7d', dateBasis: 'published' });
    expect(toDateFilterQuery('24h', 'activity', '', '')).toEqual({ datePreset: '24h', dateBasis: 'activity' });
  });

  it('sends the basis alone when only the order needs it (oldest first)', () => {
    expect(toDateFilterQuery('', 'published', '', '', true)).toEqual({ dateBasis: 'published' });
  });

  it('turns a custom range into instants: start of the first day to the start of the day after the last', () => {
    const q = toDateFilterQuery('custom', 'activity', '2026-11-01', '2026-11-07');
    expect(q.datePreset).toBe('custom');
    expect(q.dateFrom).toBe(new Date(2026, 10, 1).toISOString());
    expect(q.dateTo).toBe(new Date(2026, 10, 8).toISOString());
  });

  it('accepts a custom range with only one side', () => {
    expect(toDateFilterQuery('custom', 'activity', '2026-11-01', '').dateTo).toBeUndefined();
    expect(toDateFilterQuery('custom', 'activity', '', '2026-11-01').dateFrom).toBeUndefined();
  });

  it('refuses an inverted or empty custom range instead of sending it', () => {
    expect(validateDateFilter('custom', '2026-11-08', '2026-11-01')).toBe('inverted');
    expect(validateDateFilter('custom', '', '')).toBe('missing');
    expect(toDateFilterQuery('custom', 'activity', '2026-11-08', '2026-11-01')).toEqual({});
    expect(validateDateFilter('custom', '2026-11-01', '2026-11-01')).toBeNull();
    expect(validateDateFilter('7d', '', '')).toBeNull();
  });

  it('ignores junk from an edited URL', () => {
    expect(parseDatePreset('1y')).toBe('');
    expect(parseDatePreset('30d')).toBe('30d');
    expect(parseDateBasis('renewed')).toBe('activity');
    expect(parseDateBasis('published')).toBe('published');
    expect(parseDayText('2026-02-31')).toBeNull();
    expect(parseDayText('tomorrow')).toBeNull();
    expect(parseDayText('2026-02-28')).not.toBeNull();
  });
});
