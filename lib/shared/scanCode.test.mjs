import test from 'node:test';
import assert from 'node:assert/strict';
import { compactScanCode, normalizeScanInput, parseScanCode } from './scanCode.js';

test('parseScanCode reads product URL slug', () => {
  const parsed = parseScanCode('https://www.regalhoreca.com/products/steel-bowl-12');
  assert.equal(parsed.kind, 'product_url');
  assert.equal(parsed.slug, 'steel-bowl-12');
});

test('parseScanCode reads object id', () => {
  const id = '507f1f77bcf86cd799439011';
  const parsed = parseScanCode(id);
  assert.equal(parsed.kind, 'object_id');
  assert.equal(parsed.productId, id);
});

test('parseScanCode keeps raw barcode', () => {
  const parsed = parseScanCode(' 8901234567890 ');
  assert.equal(parsed.kind, 'code');
  assert.equal(parsed.code, '8901234567890');
});

test('normalize collapses spaces', () => {
  assert.equal(normalizeScanInput('  P   6161 '), 'P 6161');
});

test('compact removes spaces for P 6161', () => {
  assert.equal(compactScanCode('P 6161'), 'p6161');
  assert.equal(compactScanCode('p 6161'), 'p6161');
  assert.equal(compactScanCode('6161'), '6161');
});
