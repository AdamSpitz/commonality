import assert from 'node:assert/strict';
import test from 'node:test';
import { base, baseSepolia } from 'viem/chains';
import { assertFakeDataChainAllowed } from '../seedRpc.js';

test('fake-data writes allow local and Base Sepolia only', () => {
  assert.doesNotThrow(() => assertFakeDataChainAllowed(31337));
  assert.doesNotThrow(() => assertFakeDataChainAllowed(baseSepolia.id));
});

test('fake-data writes refuse mainnet so invented signatures cannot be published there', () => {
  assert.throws(() => assertFakeDataChainAllowed(base.id), /Mainnet must not receive invented people/);
  assert.throws(() => assertFakeDataChainAllowed(1), /Fake-data writes are disabled/);
});
