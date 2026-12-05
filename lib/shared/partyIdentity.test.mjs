import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveFromGstin, isValidWebsite, normalizeWebsite } from './partyIdentity.js';

test('deriveFromGstin reads PAN and state from a complete GSTIN', () => {
  assert.deepEqual(deriveFromGstin('36AASFP4672M1ZD'), { pan: 'AASFP4672M', state: 'Telangana' });
  assert.deepEqual(deriveFromGstin(' 27aabcu9603r1zx '), { pan: 'AABCU9603R', state: 'Maharashtra' });
});

test('deriveFromGstin ignores partial or malformed input', () => {
  assert.equal(deriveFromGstin('36AASFP4672'), null);
  assert.equal(deriveFromGstin('not a gstin'), null);
  assert.equal(deriveFromGstin(''), null);
});

test('normalizeWebsite adds a scheme only when missing', () => {
  assert.equal(normalizeWebsite('www.pistahouse.in'), 'https://www.pistahouse.in');
  assert.equal(normalizeWebsite('http://www.pistahouse.in'), 'http://www.pistahouse.in');
  assert.equal(normalizeWebsite('  '), '');
});

test('isValidWebsite accepts blank and hosts with a dot only', () => {
  assert.equal(isValidWebsite(''), true);
  assert.equal(isValidWebsite('pistahouse.in'), true);
  assert.equal(isValidWebsite('pistahouse'), false);
  assert.equal(isValidWebsite('ht tp://x'), false);
});
