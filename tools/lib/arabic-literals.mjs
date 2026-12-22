// Guard against NEW hard-coded Arabic in templates (UI/UX audit 2026-12, issue family T-01 / T-02 / E-01).
// Visible text belongs in public/i18n/{ar,en,de,tr}.json. This finds Arabic that is written straight into
//   1. an Angular HTML template (src/app/**/*.html),
//   2. an inline `template:` of a component (.ts), and
//   3. the default value of an `@Input()` or a signal `input()` (a text a component shows when nobody passes one),
// and compares the per-file count of Arabic WORDS with tools/arabic-literals-baseline.json, which may only go down.
// Words, not lines: a line that already holds Arabic must not be able to take more of it unnoticed.
// Deliberately NOT scanned: the i18n JSON files, comments, string literals in ordinary TypeScript (API codes, user data,
// error mappers, dynamic content) and spec files. Run `npm run arabic:baseline` after REMOVING literals.
import fs from 'node:fs';
import path from 'node:path';
import { SRC, walk } from './theme-colors.mjs';

export const APP_DIR = path.join(SRC, 'app');
export const BASELINE_FILE = path.resolve(import.meta.dirname, '../arabic-literals-baseline.json');

// Arabic letters and their marks. Arabic punctuation (، ؛ ؟), Arabic-Indic digits and the tatweel are not letters:
// "a، b" or "٣" alone is not text that needs a translation key.
const ARABIC_RUN = /[\u0620-\u063F\u0641-\u065F\u0671-\u06D3\u06FA-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/g;

/**
 * Arabic that is not a translation and so needs no key: the language's own name in the language selector
 * (every language is listed under its own name, whatever the UI language is).
 */
export const ALLOWED_ARABIC = ['العربية'];

/** Blanks every character except line breaks, so line numbers survive the removal. */
const blank = text => text.replace(/[^\n]/g, '');
const stripHtmlComments = text => text.replace(/<!--[\s\S]*?-->/g, blank);

/** One entry per Arabic word (a run of Arabic letters) in a template, after comments and the allowed names are taken out. */
function arabicWords(template, firstLine = 1) {
  const hits = [];
  stripHtmlComments(template).split('\n').forEach((line, i) => {
    let rest = line;
    for (const allowed of ALLOWED_ARABIC) rest = rest.split(allowed).join(' ');
    for (const m of rest.matchAll(ARABIC_RUN)) hits.push({ line: firstLine + i, text: m[0] });
  });
  return hits;
}

/** The `template: \`...\`` / `template: '...'` blocks of a component with the line each one starts on. */
function inlineTemplates(source) {
  const found = [];
  const re = /\btemplate\s*:\s*(`(?:[^`\\]|\\[\s\S])*`|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")/g;
  let m;
  while ((m = re.exec(source))) {
    const start = source.slice(0, m.index + m[0].indexOf(m[1])).split('\n').length;
    found.push({ text: m[1].slice(1, -1), line: start });
  }
  return found;
}

/**
 * `@Input() label = 'جارٍ التحميل...'` and `label = input('جارٍ التحميل...')`: text a component shows by default.
 * One entry per Arabic word, like the templates.
 */
function inputDefaults(source) {
  const hits = [];
  source.split('\n').forEach((line, i) => {
    const m = line.match(/@Input\([^)]*\)[^=\n]*=\s*(['"`])((?:(?!\1).)*)\1/)
      ?? line.match(/\binput(?:\.required)?(?:<[^>]*>)?\(\s*(['"`])((?:(?!\1).)*)\1/);
    if (!m) return;
    let text = m[2];
    for (const allowed of ALLOWED_ARABIC) text = text.split(allowed).join(' ');
    for (const w of text.matchAll(ARABIC_RUN)) hits.push({ line: i + 1, text: w[0] });
  });
  return hits;
}

/**
 * Arabic words in one file. `kind` is 'html' for a template file and 'ts' for a component class file.
 * Returns one { line, text } per Arabic word, line numbers starting at 1.
 */
export function findArabicLiterals(kind, source) {
  if (kind === 'html') return arabicWords(source);
  return [
    ...inlineTemplates(source).flatMap(t => arabicWords(t.text, t.line)),
    ...inputDefaults(source)
  ].sort((a, b) => a.line - b.line);
}

export function guardedFiles() {
  return walk(APP_DIR).filter(f => (f.endsWith('.html') || f.endsWith('.ts')) && !/\.spec\.ts$/.test(f)).sort();
}

/** Arabic words per file (relative to the repository root), only files that have any. */
export function arabicLiteralCounts() {
  const root = path.resolve(SRC, '..');
  const counts = {};
  for (const file of guardedFiles()) {
    const hits = findArabicLiterals(file.endsWith('.html') ? 'html' : 'ts', fs.readFileSync(file, 'utf8'));
    if (hits.length) counts[path.relative(root, file).split(path.sep).join('/')] = hits.length;
  }
  return counts;
}
