// SEO audit 2026-12-21: the Organization JSON-LD in the static shell is what ties the brand to its official accounts.
// Pins its shape so it cannot silently lose sameAs or gain a non-account link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const html = readFileSync(fileURLToPath(new URL('../../src/index.html', import.meta.url)), 'utf8');
const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
const organization = blocks.find(block => block['@type'] === 'Organization');

const ACCOUNT_HOSTS = ['www.facebook.com', 'www.instagram.com', 'www.tiktok.com', 'www.youtube.com', 'x.com', 'www.linkedin.com'];

test('the shell has exactly one Organization and one WebSite block, both valid JSON', () => {
  assert.equal(blocks.filter(block => block['@type'] === 'Organization').length, 1);
  assert.equal(blocks.filter(block => block['@type'] === 'WebSite').length, 1);
});

test('Organization carries the name, the production url, a description and a logo', () => {
  assert.equal(organization.name, 'HudhudNest');
  assert.equal(organization.alternateName, 'هدهد نيست');
  assert.equal(organization.url, 'https://hudhudnest.com');
  assert.ok(organization.description && organization.description.length > 20);
  assert.match(organization.logo, /^https:\/\/hudhudnest\.com\//);
});

test('Organization.sameAs lists only distinct https links to social accounts', () => {
  assert.ok(Array.isArray(organization.sameAs) && organization.sameAs.length > 0);
  assert.equal(new Set(organization.sameAs).size, organization.sameAs.length);
  for (const link of organization.sameAs) {
    const url = new URL(link);
    assert.equal(url.protocol, 'https:');
    assert.ok(ACCOUNT_HOSTS.includes(url.hostname), `${link} is not a known social account host`);
  }
});

test('the description does not claim numbers or rankings that are not provable', () => {
  assert.doesNotMatch(organization.description, /\d|آلاف|الأكبر|الأفضل|largest|best|thousands/i);
});
