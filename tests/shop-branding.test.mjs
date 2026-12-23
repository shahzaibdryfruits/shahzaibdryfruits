import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SHOP_NAME, SHOP_THEMES, shopName, shopTheme, loadShopBranding, cacheShopBranding, applyShopTheme } from '../src/app/utils/shopBranding.js';

function memoryStorage() {
  const values = new Map();
  return { values, getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
}

test('new and invalid branding use Basheer Gull and the yellow theme', () => {
  const storage = memoryStorage();
  assert.equal(DEFAULT_SHOP_NAME, 'Basheer Gull Dry Fruits');
  assert.equal(shopName(' '), DEFAULT_SHOP_NAME);
  assert.equal(shopName('  New Shop  '), 'New Shop');
  assert.deepEqual(loadShopBranding(storage, 'new-shop'), { name: DEFAULT_SHOP_NAME, themeColor: 'yellow' });
  assert.equal(shopTheme('unknown'), 'yellow');
});

test('saved names and colors persist independently for each Firebase project', () => {
  const storage = memoryStorage();
  cacheShopBranding(storage, 'one', { name: ' Shop One ', themeColor: 'blue', phone: 'private', address: 'private', apiKey: 'private' });
  cacheShopBranding(storage, 'two', { name: 'Shop Two', themeColor: 'green' });
  assert.deepEqual(loadShopBranding(storage, 'one'), { name: 'Shop One', themeColor: 'blue' });
  assert.deepEqual(loadShopBranding(storage, 'two'), { name: 'Shop Two', themeColor: 'green' });
  assert.equal([...storage.values.values()].some(value => value.includes('private')), false);
  cacheShopBranding(storage, 'one', { name: 'Shahzaib Dry Fruits', themeColor: 'purple' });
  assert.equal(loadShopBranding(storage, 'one').name, 'Shahzaib Dry Fruits');
});

test('legacy, corrupt or unavailable browser storage does not block branding', () => {
  const storage = memoryStorage();
  storage.setItem('shop_branding:one', JSON.stringify({ name: 'Shahzaib Dry Fruits' }));
  assert.equal(loadShopBranding(storage, 'one').name, DEFAULT_SHOP_NAME);
  storage.setItem('shop_branding:v2:one', '{invalid');
  assert.equal(loadShopBranding(storage, 'one').themeColor, 'yellow');
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  assert.equal(loadShopBranding(blocked, 'one').name, DEFAULT_SHOP_NAME);
  assert.doesNotThrow(() => cacheShopBranding(blocked, 'one', { name: 'Shop', themeColor: 'green' }));
});

test('theme changes update the document and browser color without accepting arbitrary styles', () => {
  const meta = { content: '' };
  const document = { documentElement: { dataset: {} }, querySelector: () => meta };
  for (const theme of SHOP_THEMES) {
    applyShopTheme(document, theme.id);
    assert.equal(document.documentElement.dataset.brandTheme, theme.id);
    assert.equal(meta.content, theme.color);
  }
  applyShopTheme(document, 'invalid-style');
  assert.equal(document.documentElement.dataset.brandTheme, 'yellow');
  assert.equal(meta.content, SHOP_THEMES[0].color);
  document.querySelector = () => null;
  assert.doesNotThrow(() => applyShopTheme(document, 'blue'));
});
