import assert from 'node:assert/strict';
import test from 'node:test';

import { findBrandNameErrors } from './brand-name.mjs';

const ids = (text) => findBrandNameErrors(text).map((error) => error.id);

test('flags the brand written without the ي', () => {
  assert.deepEqual(ids('انضم إليّ على هدهد نست'), ['ar-missing-ya']);
  assert.deepEqual(ids('هدهد نست، وهدهد نست.'), ['ar-missing-ya', 'ar-missing-ya']);
  assert.deepEqual(ids('هدهدنست'), ['ar-missing-ya']);
});

test('flags the joined and the doubled-dal spellings', () => {
  assert.deepEqual(ids('هدهدنيست'), ['ar-joined']);
  assert.deepEqual(ids('هددهد نيست'), ['ar-double-dal']);
  assert.deepEqual(ids('هددهد نست'), ['ar-double-dal']);
});

test('flags wrong Latin spellings of the name in running text', () => {
  for (const text of ['Welcome to Hudhud Nest', 'Hudhudnest is', 'HUDHUDnest', 'Hudhud-Nest', 'hudhudnest platform', 'HudhudNEST']) {
    assert.deepEqual(ids(text), ['latin-variant'], text);
  }
});

test('accepts the correct spellings', () => {
  for (const text of ['هدهد نيست', 'مرحباً بك في هدهد نيست.', 'HudhudNest', "HudhudNest's", 'HUDHUDNEST — DISCOVER YOUR PLACE']) {
    assert.deepEqual(ids(text), [], text);
  }
});

test('does not touch other Arabic words that contain the same letters', () => {
  for (const text of [
    'سنستخدم موقعك الحالي فقط',
    'نستعمل موقعك التقريبي',
    'إنستغرام',
    'هدهد نستخدم',
    'الهدهد طائر جميل',
    'هدهد AI',
    'هدهد',
    'لم نست شيئاً'
  ]) {
    assert.deepEqual(ids(text), [], text);
  }
});

test('ignores the lower-case name inside addresses, e-mail addresses, domains and the app scheme', () => {
  for (const text of [
    'https://hudhudnest.com/privacy-policy',
    'privacy@hudhudnest.com',
    'افتح hudhudnest.com في المتصفح',
    'hudhudnest://open',
    'https://github.com/Naeem-Ba/HudhudNest-Releases/releases'
  ]) {
    assert.deepEqual(ids(text), [], text);
  }
});
