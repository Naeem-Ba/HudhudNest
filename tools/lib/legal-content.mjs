// Content rules for the legal texts and the operator identity, shared by tools/check-legal.mjs (the production gate)
// and tools/lib/legal-content.test.mjs (run with every test:tools). Pure functions over file contents.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LANGUAGES = ['ar', 'en', 'de', 'tr'];
export const DOCS = ['privacy', 'terms'];
/** The {{TOKENS}} that features/legal/controller-identity.ts can fill (legalTokens). */
export const KNOWN_TOKENS = new Set([
  'CONTROLLER_NAME',
  'CORRESPONDENCE_ADDRESS',
  'WEBSITE',
  'SUPPORT_EMAIL',
  'PRIVACY_EMAIL',
  'LEGAL_EMAIL',
  'SECURITY_EMAIL'
]);
/** Operator fields an Impressum and Art. 13(1)(a) GDPR need (MANDATORY_OPERATOR_FIELDS in controller-identity.ts). */
export const MANDATORY_OPERATOR_FIELDS = ['operatorLegalName', 'legalForm', 'authorisedRepresentative', 'streetAddress', 'postalCode'];

export function loadLegal(root, lang, doc) {
  return JSON.parse(readFileSync(join(root, 'public', 'i18n', 'legal', lang, `${doc}.json`), 'utf8'));
}

/** Every string of a document, with a readable path. */
export function strings(value, path = '') {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((item, i) => strings(item, `${path}[${i}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

export function unknownTokens(doc) {
  const found = [];
  for (const [path, text] of strings(doc)) {
    for (const match of text.matchAll(/\{\{\s*([A-Za-z_]+)\s*\}\}/g)) {
      if (!KNOWN_TOKENS.has(match[1])) found.push(`${path}: ${match[0]}`);
    }
  }
  return found;
}

/** Placeholder markers that must never reach a reader. */
export function placeholders(doc) {
  return strings(doc)
    .filter(([, text]) => /\[TODO|\bTODO\b|TBD|lorem ipsum|XXX|لم نحدد بعد|noch nicht festgelegt|not yet determined/i.test(text))
    .map(([path]) => path);
}

/** Arabic script outside the Arabic file, except the brand written in Arabic (هدهد نيست). */
export function arabicOutsideBrand(doc) {
  return strings(doc)
    .filter(([, text]) => /[؀-ۿ]/.test(text.replaceAll('هدهد نيست', '')))
    .map(([path]) => path);
}

/**
 * Wording that would invent a legal entity or registration the owner never gave: a company form, a register or tax
 * number pattern. The operator's real identity comes only from controller-identity.ts via tokens.
 */
export function fabricatedEntityHints(doc) {
  const pattern = /\b(GmbH|UG \(haftungsbeschränkt\)|LLC|Ltd\.?|S\.A\.R\.L|A\.Ş\.|HRB\s?\d|HRA\s?\d|DE\d{9}|USt-IdNr\.?:\s*\S)/;
  return strings(doc)
    .filter(([, text]) => pattern.test(text))
    .map(([path]) => path);
}

/** Reads the TypeScript identity object loosely: which mandatory fields are still `null` or empty. */
export function missingOperatorFieldsFromSource(source) {
  return MANDATORY_OPERATOR_FIELDS.filter(field => {
    const match = source.match(new RegExp(`\\n\\s*${field}:\\s*([^,\\n]+)`));
    if (!match) return true;
    const value = match[1].trim();
    return value === 'null' || /^(['"])\s*\1$/.test(value);
  });
}

/** Which publication dates in consent-versions.ts are still null. */
export function missingPublicationDates(source) {
  const missing = [];
  for (const name of ['PRIVACY_POLICY_META', 'TERMS_OF_SERVICE_META']) {
    const block = source.match(new RegExp(`${name}[^=]*=\\s*\\{([\\s\\S]*?)\\}`));
    if (!block) {
      missing.push(`${name}: not found`);
      continue;
    }
    for (const field of ['publishedDate', 'effectiveDate']) {
      const value = block[1].match(new RegExp(`${field}:\\s*([^,\\n]+)`))?.[1]?.trim();
      if (!value || value === 'null' || !/^'\d{4}-\d{2}-\d{2}'$/.test(value)) missing.push(`${name}.${field}`);
    }
  }
  return missing;
}

/** True for a real calendar date written yyyy-MM-dd (2026-02-30 and 2026-13-01 are not). */
export function isIsoCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Dates that are set but wrong: not a real calendar date, or an effective date before the publication date.
 * (Dates that are still null are reported by missingPublicationDates; nothing here invents or back-dates one.)
 */
export function invalidPublicationDates(source) {
  const problems = [];
  for (const name of ['PRIVACY_POLICY_META', 'TERMS_OF_SERVICE_META']) {
    const block = source.match(new RegExp(`${name}[^=]*=\\s*\\{([\\s\\S]*?)\\}`));
    if (!block) continue;
    const read = field => block[1].match(new RegExp(`${field}:\\s*'([^']*)'`))?.[1];
    const published = read('publishedDate');
    const effective = read('effectiveDate');
    const updated = read('lastUpdated');
    for (const [field, value] of [['publishedDate', published], ['effectiveDate', effective], ['lastUpdated', updated]]) {
      if (value !== undefined && !isIsoCalendarDate(value)) problems.push(`${name}.${field}: '${value}' is not a real yyyy-MM-dd date`);
    }
    if (isIsoCalendarDate(published) && isIsoCalendarDate(effective) && effective < published) {
      problems.push(`${name}: effectiveDate ${effective} is before publishedDate ${published}`);
    }
  }
  return problems;
}

/** Operator values that look filled but are only stand-ins ("TODO", "xxx", "N/A", "example", "...", a single character). */
export function placeholderOperatorValues(source) {
  const standIn = /^(todo|tbd|tba|xxx+|n\/?a|none|null|undefined|test|testing|example|sample|dummy|changeme|lorem.*|\?+|\.+|-+|_+|.)$/i;
  const problems = [];
  for (const field of MANDATORY_OPERATOR_FIELDS) {
    const value = source.match(new RegExp(`\\n\\s*${field}:\\s*(['"])(.*?)\\1`))?.[2]?.trim();
    if (value !== undefined && (standIn.test(value) || /\b(todo|xxx|lorem|example\.com|placeholder)\b/i.test(value))) {
      problems.push(`${field}: '${value}' looks like a placeholder`);
    }
  }
  return problems;
}

/**
 * The four languages of one document must keep the same sections, the same paragraph/list layout per section and the same
 * links (a translation can never silently drop a clause). Same rule as scripts/check-legal-parity.mjs, available to the
 * production gate itself.
 */
export function legalStructureProblems(root) {
  const shape = d => JSON.stringify(d.sections.map(s => s.blocks.map(b => (b.ul ? `ul${b.ul.length}` : 'p')).join(',')));
  const links = d => JSON.stringify(JSON.stringify(d).match(/\]\((\/[^)]*|mailto:[^)]*)\)/g) ?? []);
  const problems = [];
  for (const doc of DOCS) {
    const reference = loadLegal(root, 'en', doc);
    for (const lang of LANGUAGES) {
      const data = loadLegal(root, lang, doc);
      if (!data.title || !data.metaDescription) problems.push(`${lang}/${doc}: missing title or metaDescription`);
      if (shape(data) !== shape(reference)) problems.push(`${lang}/${doc}: section/block structure differs from en`);
      if (links(data) !== links(reference)) problems.push(`${lang}/${doc}: links differ from en`);
    }
  }
  return problems;
}
