import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeAllowed, type NativeRequest } from './nativeModel';
import type { ExternalProduct } from './manualSyncModel';
const inactive = { state: 'INACTIVE' as const, listingId: null, listingUrl: null };
const remote: ExternalProduct = { productId: 'fixture', title: 'fixture', imageUrl: null, inventoryMarker: null, quantity: 1, publicationQuantities: { BASE: 1, MERCARI_SHOPS: 1 }, price: 1, channels: { BASE: { ...inactive }, YAHOO: { ...inactive }, MERCARI_SHOPS: { ...inactive } } };
const request: NativeRequest = { inventoryId: 'fixture', productId: 'fixture', channel: 'YAHOO', operation: 'PUBLISH' };
test('all channels reject wholesale-only stock on native publication', () => {
  for (const channel of ['YAHOO', 'BASE', 'MERCARI_SHOPS'] as const)
    for (const customFields of [{ __belloWholesaleOnly: true }, JSON.stringify({ __belloWholesaleOnly: true }), JSON.stringify(JSON.stringify({ __belloWholesaleOnly: true }))])
      assert.match(nativeAllowed({ ...request, channel }, remote, { quantity: 1, customFields }, false)!, /業者間/);
});
test('legacy dual-category stock remains publishable without an explicit allocation', () => {
  for (const customFields of [undefined, { categoryNames: ['販売中', '業者間'] }, { __belloWholesaleOnly: false }])
    assert.equal(nativeAllowed(request, remote, { quantity: 1, customFields }, false), null);
});
test('wholesale allocation does not prevent STOP or CLEAR of existing listings', () => {
  const active = { ...remote, channels: { ...remote.channels, YAHOO: { ...inactive, state: 'ACTIVE' as const, listingId: 'id' } } };
  for (const operation of ['STOP', 'CLEAR'] as const)
    assert.equal(nativeAllowed({ ...request, operation }, active, { quantity: 1, customFields: { __belloWholesaleOnly: true } }, false), null);
});
