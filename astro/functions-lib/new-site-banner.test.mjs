// node --test functions-lib/   (pnpm run test:redirects)
// The legacy-site banner (public/assets/new-site-banner.js) is a classic script, so it is
// loaded in a vm sandbox without `document`, where it exports its pure classify().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { resolveLegacy } from './legacy-redirect.js';

const src = readFileSync(new URL('../public/assets/new-site-banner.js', import.meta.url), 'utf8');
const sandbox = { module: { exports: {} }, URLSearchParams };
vm.runInNewContext(src, sandbox);
const { classify, ENTRY_POINTS } = sandbox.module.exports;
const at = (url) => {
  const u = new URL(url, 'https://scriptureearth.org');
  const r = classify(u.pathname, u.search);
  return r && `${r.view} ${r.path} ${r.locale}`;
};

test('home pages', () => {
  assert.equal(at('/'), 'home / null');
  assert.equal(at('/index.php'), 'home / null');
  assert.equal(at('/00spa.php'), 'home /00spa.php spa');
  assert.equal(at('/00i-Scripture_Index.php?fbclid=x'), 'home /00i-Scripture_Index.php eng');
  assert.equal(at('/00ENG.php'), 'home /00eng.php eng'); // Apache matched it case-insensitively
});

test('language pages keep only the view keys', () => {
  assert.equal(at('/00eng.php?sortby=lang&iso=tzo&rod=02641&utm_source=x'), 'language /00eng.php?sortby=lang&iso=tzo&rod=02641 eng');
  assert.equal(at('/index.php?sortby=lang&name=ngu'), 'language /index.php?sortby=lang&name=ngu null');
  assert.equal(at('/?idx=113'), 'language /index.php?idx=113 null');
  assert.equal(at('/00fra.php?ISO_ROD_index=9'), 'language /00fra.php?ISO_ROD_index=9 fra');
});

test('country pages', () => {
  assert.equal(at('/00eng.php?sortby=country&name=GT'), 'country /00eng.php?sortby=country&name=GT eng');
  assert.equal(at('/00eng.php?sortby=country&name=all'), 'home /00eng.php?sortby=country&name=all eng');
});

test('no banner elsewhere', () => {
  for (const u of ['/00eng-CTPHC.php?I=H', '/Feedback/Feedback.php', '/promotionMaterials/promotion.php', '/aaa', '/00eng.php?asset=1&iso=ngu']) {
    assert.equal(at(u), null, u);
  }
});

test('every link resolves through the redirect layer, not to a 404', () => {
  const map = { idx: { 113: 'ngu' }, iso: { ngu: 'ngu' }, multi: [] };
  for (const u of ['/00eng.php?sortby=lang&iso=ngu', '/?idx=113', '/00spa.php?sortby=country&name=GT']) {
    const r = classify(...(({ pathname, search }) => [pathname, search])(new URL(u, 'https://x')));
    assert.ok(!resolveLegacy(new URL(r.path, 'https://x').searchParams, map).notFound, u);
  }
});

test('every entry point but / has a new-site route file', () => {
  const routes = new Set(readdirSync(new URL('../functions/', import.meta.url)));
  for (const p of Object.keys(ENTRY_POINTS).filter((p) => p !== '/')) {
    assert.ok(routes.has(`${p.slice(1)}.js`), `missing functions${p}.js`);
  }
});
