// Wrong spellings of the brand name inside visible text. The brand is fixed: «هدهد نيست» in Arabic text and
// HudhudNest in en/de/tr text (logo artwork: HUDHUDNEST). This only catches misspellings of that name; it does not
// forbid any other Arabic word. «نست» alone is an ordinary letter sequence («نستخدم», «إنستغرام»), so each pattern
// needs the brand word next to it and a letter boundary after it.
const LETTER = '\\p{L}\\p{M}';

const ARABIC_PATTERNS = [
  // هدهد نست  /  هدهدنست  (the missing ي)
  { id: 'ar-missing-ya', pattern: new RegExp(`هدهد[\\s\\u200c\\u200f]*نست(?![${LETTER}])`, 'gu') },
  // هدهدنيست (joined)
  { id: 'ar-joined', pattern: new RegExp(`هدهدنيست(?![${LETTER}])`, 'gu') },
  // هددهد نيست  /  هددهد نست (doubled دال, as in the office name typed in the admin)
  { id: 'ar-double-dal', pattern: new RegExp(`هد{2,}هد[\\s\\u200c\\u200f]*ن(?:ي)?ست(?![${LETTER}])`, 'gu') }
];

// Addresses, e-mail addresses and domains legitimately contain the lower-case word; they are removed first.
const TECHNICAL_TOKENS = /https?:\/\/\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|app|io|world)\b[^\s"'<>)]*|hudhudnest:\/\/\S*/gi;

const LATIN_PATTERN = /\bhud+h?ud[\s-]*nest\b/gi;
const ALLOWED_LATIN_SPELLINGS = new Set(['HudhudNest', 'HUDHUDNEST']);

/** Returns [{ id, match, index }] for every misspelling of the brand name found in `text`. */
export function findBrandNameErrors(text) {
  const found = [];
  for (const { id, pattern } of ARABIC_PATTERNS) {
    for (const match of text.matchAll(pattern)) found.push({ id, match: match[0], index: match.index });
  }
  const withoutTokens = text.replace(TECHNICAL_TOKENS, (token) => ' '.repeat(token.length));
  for (const match of withoutTokens.matchAll(LATIN_PATTERN)) {
    if (!ALLOWED_LATIN_SPELLINGS.has(match[0])) found.push({ id: 'latin-variant', match: match[0], index: match.index });
  }
  return found;
}
