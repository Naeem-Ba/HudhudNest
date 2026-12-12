// Core E2E audit F-3: Home showed the COLD rent while the list and the detail page showed the
// WARM rent for the same listing, and the list/detail printed the currency twice ("US$ USD").
import { formatListingPrice, isMonthlyRentPrice, primaryListingPrice } from './listing-price';

describe('listing price', () => {
  describe('primaryListingPrice', () => {
    it('prefers the purchase price, then the warm rent, then the cold rent', () => {
      expect(primaryListingPrice({ purchasePrice: 90000, warmRent: 450, coldRent: 400 })).toBe(90000);
      expect(primaryListingPrice({ warmRent: 450, coldRent: 400 })).toBe(450);
      expect(primaryListingPrice({ coldRent: 400 })).toBe(400);
    });

    it('treats null and 0 as "not set" and returns null when nothing is priced', () => {
      expect(primaryListingPrice({ purchasePrice: null, warmRent: 0, coldRent: 400 })).toBe(400);
      expect(primaryListingPrice({ purchasePrice: null, warmRent: null, coldRent: null })).toBeNull();
      expect(primaryListingPrice({})).toBeNull();
    });
  });

  describe('formatListingPrice', () => {
    let originalLang: string;

    beforeEach(() => {
      originalLang = document.documentElement.lang;
      document.documentElement.lang = 'ar';
    });

    afterEach(() => {
      document.documentElement.lang = originalLang;
    });

    it('formats in the language on screen, not a fixed one', () => {
      document.documentElement.lang = 'de';
      expect(formatListingPrice(1234, 'EUR')).toContain('1.234');
      document.documentElement.lang = 'en';
      expect(formatListingPrice(1234, 'USD')).toBe('$1,234');
    });

    it('prints the currency exactly once', () => {
      const text = formatListingPrice(1450.5, 'USD');
      expect(text).toContain('1');
      expect(text.match(/USD|US\$/g)?.length).toBe(1);
    });

    it('falls back to "number CODE" for a code Intl does not know, still once', () => {
      const text = formatListingPrice(1500, 'XXXX1');
      expect(text.match(/XXXX1/g)?.length).toBe(1);
    });

    it('returns a dash when there is no price', () => {
      expect(formatListingPrice(null, 'USD')).toBe('—');
      expect(formatListingPrice(0, 'USD')).toBe('—');
    });

    it('defaults to SYP when the listing has no currency', () => {
      expect(formatListingPrice(1500, undefined)).toBe(formatListingPrice(1500, 'SYP'));
    });

    // F-1: amounts with cents (short stay) always show two decimals; whole amounts show none.
    describe('with cents (maximumFractionDigits = 2)', () => {
      beforeEach(() => { document.documentElement.lang = 'en'; });

      it('shows no decimals for a whole amount and two for any other', () => {
        expect(formatListingPrice(15, 'USD', 2)).toBe('$15');
        expect(formatListingPrice(15.5, 'USD', 2)).toBe('$15.50');
        expect(formatListingPrice(15.55, 'USD', 2)).toBe('$15.55');
        expect(formatListingPrice(205.5, 'USD', 2)).toBe('$205.50');
        expect(formatListingPrice(1234.5, 'USD', 2)).toBe('$1,234.50');
        expect(formatListingPrice(0.5, 'USD', 2)).toBe('$0.50');
      });

      it('judges "whole" after rounding to cents, and rounds to two decimals', () => {
        expect(formatListingPrice(15.001, 'USD', 2)).toBe('$15');
        expect(formatListingPrice(15.004, 'USD', 2)).toBe('$15');
        expect(formatListingPrice(15.556, 'USD', 2)).toBe('$15.56');
      });

      it('handles a negative amount the same way', () => {
        expect(formatListingPrice(-15.5, 'USD', 2)).toContain('15.50');
        expect(formatListingPrice(-15, 'USD', 2)).toContain('15');
        expect(formatListingPrice(-15, 'USD', 2)).not.toContain('.');
      });

      it('applies to the euro and the Syrian pound too, and prints the currency once', () => {
        expect(formatListingPrice(15.5, 'EUR', 2)).toBe('€15.50');
        expect(formatListingPrice(15, 'EUR', 2)).toBe('€15');
        const syp = formatListingPrice(15.5, 'SYP', 2);
        expect(syp).toContain('15.50');
        expect(syp.match(/SYP|S£|£S|ل\.س/g)?.length).toBe(1);
      });

      it('uses the language on screen for the separators', () => {
        document.documentElement.lang = 'de';
        expect(formatListingPrice(1234.5, 'EUR', 2)).toContain('1.234,50');
        document.documentElement.lang = 'tr';
        expect(formatListingPrice(15.5, 'USD', 2)).toContain('15,50');
      });
    });

    // F-5: in an Arabic page the amount is isolated, so the surrounding Arabic text cannot reorder it.
    describe('amount direction (F-5)', () => {
      const LRI = '\u2066';
      const PDI = '\u2069';

      /** The characters of an amount, left to right as the browser actually lays them out inside an RTL paragraph. */
      function visualOrder(amount: string): string {
        const p = document.createElement('p');
        p.dir = 'rtl';
        p.style.cssText = 'position:absolute;left:0;top:0;font:20px sans-serif;white-space:nowrap';
        p.textContent = `الإيجار الشامل: ${amount} /شهر`;
        document.body.appendChild(p);
        try {
          const text = p.firstChild as Text;
          const marks: Array<[string, number]> = [];
          for (let i = 0; i < text.data.length; i++) {
            const ch = text.data[i];
            if (!/[0-9$€]|[US]/.test(ch)) continue;
            const range = document.createRange();
            range.setStart(text, i);
            range.setEnd(text, i + 1);
            const box = range.getBoundingClientRect();
            if (box.width) marks.push([ch, box.left]);
          }
          return marks.sort((a, b) => a[1] - b[1]).map(m => m[0]).join('');
        } finally {
          p.remove();
        }
      }

      it('isolates the amount in Arabic and leaves the other languages exactly as Intl formats them', () => {
        document.documentElement.lang = 'ar';
        const ar = formatListingPrice(850, 'USD');
        expect(ar.startsWith(LRI) && ar.endsWith(PDI)).toBeTrue();
        for (const lang of ['en', 'de', 'tr']) {
          document.documentElement.lang = lang;
          expect(formatListingPrice(850, 'USD')).not.toContain(LRI);
          expect(formatListingPrice(850, 'USD')).not.toContain(PDI);
        }
        document.documentElement.lang = 'en';
        expect(formatListingPrice(850, 'USD')).toBe('$850');
      });

      it('does not change the number or the currency, only wraps them', () => {
        document.documentElement.lang = 'ar';
        const bare = (s: string) => s.replace(new RegExp(`[${LRI}${PDI}]`, 'g'), '');
        expect(bare(formatListingPrice(15.5, 'USD', 2))).toBe(new Intl.NumberFormat('ar-u-nu-latn', { style: 'currency', currency: 'USD', maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(15.5));
        expect(formatListingPrice(0, 'USD')).toBe('—');
        expect(formatListingPrice(null, 'USD')).toBe('—');
      });

      it('lays the amount out as "850 US$" in an Arabic paragraph (it was "$US 850", and "$850 US" when negative)', () => {
        document.documentElement.lang = 'ar';
        expect(visualOrder(formatListingPrice(850, 'USD'))).toBe('850US$');
        expect(visualOrder(formatListingPrice(1234.5, 'USD', 2))).toBe('123450US$');
        expect(visualOrder(formatListingPrice(-850, 'USD'))).toBe('850US$');
        expect(visualOrder(formatListingPrice(850, 'EUR'))).toBe('850€');
        // The control experiment: without the isolation the same paragraph really is garbled in this browser.
        expect(visualOrder('\u200f850 US$')).toBe('$US850');
      });
    });

    it('leaves sale and rent prices (no digits argument) exactly as before: whole units, rounded', () => {
      document.documentElement.lang = 'en';
      expect(formatListingPrice(1450.5, 'USD')).toBe('$1,451');
      expect(formatListingPrice(450.4, 'USD')).toBe('$450');
      expect(formatListingPrice(125000, 'USD')).toBe('$125,000');
    });
  });

  // LD-12: a card that shows a rent must say it is per month; a sale (or combined) price is left as it was.
  describe('isMonthlyRentPrice', () => {
    it('is true only when the price a card picks is a rent', () => {
      expect(isMonthlyRentPrice({ warmRent: 450, coldRent: 400 })).toBeTrue();
      expect(isMonthlyRentPrice({ coldRent: 400 })).toBeTrue();
      expect(isMonthlyRentPrice({ purchasePrice: 90000, coldRent: 400 })).toBeFalse();
      expect(isMonthlyRentPrice({ purchasePrice: 90000 })).toBeFalse();
      expect(isMonthlyRentPrice({})).toBeFalse();
    });

    it('agrees with primaryListingPrice about which price is shown', () => {
      for (const l of [{ purchasePrice: 5, warmRent: 1 }, { warmRent: 1 }, { coldRent: 1 }, { purchasePrice: 5 }, {}]) {
        const shown = primaryListingPrice(l);
        expect(isMonthlyRentPrice(l)).toBe(shown !== null && shown !== (l as { purchasePrice?: number }).purchasePrice);
      }
    });
  });
});
