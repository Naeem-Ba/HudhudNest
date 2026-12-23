// Colour-system guard. Run by `npm run test:tools` (and therefore CI).
// 1) every token pair that components rely on meets WCAG 2.2 AA in light AND dark;
// 2) no var(--x) points at a token that does not exist;
// 3) hard-coded colour literals may not grow (tools/theme-colors-baseline.json only ever goes down).
// Docs and how to add a colour: docs/design/color-system.md
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseTokens, contrast, undefinedVars, hardcodedColorCounts, toPosix, SRC } from './theme-colors.mjs';

const { light, dark } = parseTokens();
const SURFACES = ['--surface', '--page-bg', '--gray-100', '--bg-secondary'];

/** [foreground, background(s), minimum ratio, why] */
const PAIRS = [
  ...['--text-primary', '--text-secondary', '--text-tertiary', '--text-muted', '--text-placeholder', '--text-strong',
      '--primary-text', '--gold-text', '--link', '--success-text', '--danger-text', '--warning-text', '--info-text']
    .map(t => [t, SURFACES, 4.5, 'text on neutral surfaces']),
  ['--success-text', ['--success-bg'], 4.5, 'status text on its tint'],
  ['--danger-text', ['--error-bg'], 4.5, 'status text on its tint'],
  ['--warning-text', ['--warning-bg'], 4.5, 'status text on its tint'],
  ['--info-text', ['--info-bg'], 4.5, 'status text on its tint'],
  ['--badge-rent-text', ['--badge-rent-bg'], 4.5, 'rent badge'],
  ['--badge-sale-text', ['--badge-sale-bg'], 4.5, 'sale badge'],
  ['--badge-featured-text', ['--badge-featured-bg'], 4.5, 'featured badge'],
  ['--text-on-primary', ['--primary'], 4.5, 'text on gold buttons'],
  ['--text-on-accent', ['--accent'], 4.5, 'text on accent'],
  ['#ffffff', ['--danger-solid', '--success-solid', '--warning-solid', '--neutral-solid'], 4.5, 'white on solid status buttons'],
  ['--inverse-text', ['--inverse-bg'], 4.5, 'selected chips / strong buttons'],
  ['--tooltip-text', ['--tooltip-bg'], 4.5, 'tooltip'],
  ['--text-on-navy', ['--navy'], 4.5, 'text on navy'],
  ['--text-on-navy-muted', ['--navy'], 4.5, 'secondary text on navy'],
  // WCAG 1.4.11 non-text contrast (3:1)
  ['--input-border', ['--surface', '--input-bg'], 3, 'input boundary'],
  ['--focus-ring', SURFACES, 3, 'focus ring'],
  ['--focus-border', ['--surface'], 3, 'focus border'],
  ['--success-icon', ['--surface'], 3, 'status icon'],
  ['--error-icon', ['--surface'], 3, 'status icon'],
  ['--warning-icon', ['--surface'], 3, 'status icon'],
  ['--info-icon', ['--surface'], 3, 'status icon'],
  // Footer social icons: white (or inverted) glyph on a brand disc, and the disc against the page surface
  ['--brand-glyph', ['--brand-facebook', '--brand-youtube', '--brand-instagram-1', '--brand-instagram-2', '--brand-instagram-3'], 3, 'social glyph on brand disc'],
  ['--brand-mono-fg', ['--brand-mono-bg'], 4.5, 'X / TikTok glyph on its disc'],
  ['--brand-facebook', ['--surface'], 3, 'social disc on surface'],
  ['--brand-youtube', ['--surface'], 3, 'social disc on surface'],
  ['--brand-instagram-1', ['--surface'], 3, 'social disc on surface'],
  ['--brand-instagram-3', ['--surface'], 3, 'social disc on surface'],
  ['--brand-mono-bg', ['--surface'], 3, 'X / TikTok disc on surface'],
];

for (const [name, vars] of [['light', light], ['dark', dark]]) {
  test(`token contrast contract (${name})`, () => {
    const failures = [];
    for (const [fg, bgs, min, why] of PAIRS) {
      for (const bg of bgs) {
        const ratio = contrast(vars, fg, bg);
        if (ratio < min) failures.push(`${fg} on ${bg}: ${ratio.toFixed(2)} < ${min} (${why})`);
      }
    }
    assert.deepEqual(failures, [], `\n${failures.join('\n')}`);
  });
}

test('every semantic token is defined for both themes', () => {
  for (const t of ['--text-primary', '--text-muted', '--text-placeholder', '--link', '--success-text', '--danger-text',
    '--warning-text', '--info-text', '--input-border', '--focus-ring', '--card-bg', '--surface-elevated', '--modal-bg',
    '--table-header-bg', '--skeleton-base', '--tooltip-bg', '--dropdown-bg', '--divider', '--border-subtle']) {
    assert.ok(light[t] !== undefined, `${t} missing in light`);
    assert.ok(dark[t] !== undefined, `${t} missing in dark`);
  }
});

test('no var(--x) refers to an undefined token', () => {
  assert.deepEqual(undefinedVars(), [], 'undefined CSS custom properties (they fall back to a light-only hex in dark mode)');
});

test('hard-coded colour literals do not grow', () => {
  const baselineFile = path.resolve(SRC, '../tools/theme-colors-baseline.json');
  const baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
  const now = hardcodedColorCounts();
  const grew = Object.entries(now).filter(([f, n]) => n > (baseline[f] ?? 0)).map(([f, n]) => `${f}: ${baseline[f] ?? 0} -> ${n}`);
  assert.deepEqual(grew, [], `New hard-coded colours. Use a semantic token from src/styles/_tokens.scss (docs/design/color-system.md). If it is a genuine brand colour, add a token, not a literal.\n${grew.join('\n')}`);
});

test('colour baseline keys use forward slashes on every platform (Windows paths are normalised)', () => {
  const win = path.win32.relative('C:\\repo', 'C:\\repo\\src\\app\\features\\x.page.ts');
  assert.equal(win, 'src\\app\\features\\x.page.ts');
  assert.equal(toPosix(win, path.win32.sep), 'src/app/features/x.page.ts');
  assert.deepEqual(Object.keys(hardcodedColorCounts()).filter(k => k.includes('\\')), []);
});

test('the colour guard still detects a forbidden literal and accepts a token or a var() fallback', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colour-guard-'));
  try {
    fs.mkdirSync(path.join(dir, 'sub'));
    fs.writeFileSync(path.join(dir, 'sub', 'bad.scss'), '.a { color: #ff0000; }\n.b { background: rgba(0,0,0,.5); }\n');
    fs.writeFileSync(path.join(dir, 'ok.scss'), '.a { color: var(--text-primary, #fff); }\n.b { color: var(--link); } /* #123456 in a comment */\n');
    const counts = hardcodedColorCounts([path.join(dir, 'sub', 'bad.scss'), path.join(dir, 'ok.scss')], dir);
    assert.deepEqual(counts, { 'sub/bad.scss': 2 });
    const grew = Object.entries(counts).filter(([f, n]) => n > ({}[f] ?? 0));
    assert.equal(grew.length, 1, 'a literal missing from the baseline must be reported as growth');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
