// Arabic-literal guard. Run by `npm run test:tools` (and therefore CI).
// 1) the finder catches Arabic written into templates and component defaults, and ignores what is allowed;
// 2) Arabic literals in templates may not grow beyond tools/arabic-literals-baseline.json (it only ever goes down).
// The baseline is the list of EXISTING exceptions (mostly the six old admin pages, audit issue E-01). It is not a
// reason to leave them: translate a page, then lower the baseline with `npm run arabic:baseline`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BASELINE_FILE, arabicLiteralCounts, findArabicLiterals } from './arabic-literals.mjs';

const html = source => findArabicLiterals('html', source);
const ts = source => findArabicLiterals('ts', source);

test('flags Arabic text, attributes and interpolated strings in an HTML template', () => {
  assert.equal(html('<h1>مرحبا</h1>').length, 1);
  assert.equal(html('<input placeholder="ابحث هنا">').length, 1);
  assert.equal(html("<span>{{ ok ? 'نعم' : 'لا' }}</span>").length, 1);
  assert.equal(html('<option value="SYP">ل.س — الليرة السورية</option>').length, 1);
  assert.deepEqual(html('<p>ok</p>\n<p>نص</p>\n<p>ok</p>').map(h => h.line), [2]);
});

test('flags Arabic in an inline component template, with the real line number', () => {
  const source = [
    "import { Component } from '@angular/core';",
    '@Component({',
    '  selector: "app-x",',
    '  template: `',
    '    <div>{{ "A.KEY" | translate }}</div>',
    '    <button>حفظ</button>',
    '  `',
    '})',
    'export class X {}'
  ].join('\n');
  assert.deepEqual(ts(source).map(h => h.line), [6]);
  assert.equal(ts("@Component({ template: '<b>خطأ</b>' }) class Y {}").length, 1);
});

test('flags an Arabic default text of an @Input()', () => {
  assert.equal(ts("@Input() label = 'جارٍ التحميل...';").length, 1);
  assert.equal(ts('  @Input() title = "لا توجد بيانات";').length, 1);
  assert.equal(ts("@Input({ required: false }) hint: string = 'نص';").length, 1);
});

test('clean cases: translated templates, empty defaults, comments, language names', () => {
  assert.deepEqual(html("<h1>{{ 'HOME.TITLE' | translate }}</h1>"), []);
  assert.deepEqual(html('<p>Hello</p>\n<p>Wird geladen…</p>'), []);
  assert.deepEqual(html('<!-- تعليق بالعربية -->\n<p>ok</p>'), []);
  assert.deepEqual(html('<!--\n  تعليق\n  متعدد الأسطر\n-->\n<p>ok</p>'), []);
  assert.deepEqual(html('<button>العربية</button>'), [], 'the language selector lists each language under its own name');
  assert.deepEqual(ts("@Input() label = '';\n@Input() title = 'Loading';"), []);
});

test('does not read ordinary TypeScript: strings, comments and data may contain Arabic', () => {
  assert.deepEqual(ts("const city = 'دمشق';\n// تعليق\n/* شرح */\nthrow new Error('خطأ');"), []);
  assert.deepEqual(ts("@Component({ selector: 'app-x', template: `<p>{{ 'K' | translate }}</p>` }) class Z { name = 'دمشق'; }"), []);
});

test('a template that mixes a translated key and a new Arabic literal fails', () => {
  assert.equal(html("<label>{{ 'FORM.NAME' | translate }}</label>\n<span>الاسم</span>").length, 1);
});

test('Arabic literals in templates do not grow beyond the baseline', () => {
  const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));
  const now = arabicLiteralCounts();
  const grew = Object.entries(now).filter(([f, n]) => n > (baseline[f] ?? 0)).map(([f, n]) => `${f}: ${baseline[f] ?? 0} -> ${n}`);
  assert.deepEqual(grew, [], `New hard-coded Arabic in a template. Put the text in public/i18n/{ar,en,de,tr}.json and use the translate pipe.\nIf it is genuinely language-neutral (a language's own name), add it to ALLOWED_ARABIC in tools/lib/arabic-literals.mjs with a reason.\n${grew.join('\n')}`);
});

test('the baseline lists only files that exist', () => {
  const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));
  const missing = Object.keys(baseline).filter(f => !fs.existsSync(new URL('../../' + f, import.meta.url)));
  assert.deepEqual(missing, [], 'remove deleted files from tools/arabic-literals-baseline.json (npm run arabic:baseline)');
});
