/**
 * Node built-in tests for product-mapping mesh membership.
 * Run: node --test lib/shared/productLink.test.mjs
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cliquePairs, meshJoinEdgeCount, meshMemberIds } from './productLink.js';

const AZCOR = 'azcor';
const UNIWORLD = 'uniworld';
const FINEWARE = 'fineware';
const SUPERWARE = 'superware';
const HNH = 'hnh';

function pairKey(pair) {
  return pair.join('|');
}

describe('meshMemberIds', () => {
  it('keeps the existing group when one more plate is ticked', () => {
    const members = meshMemberIds(
      [AZCOR, UNIWORLD, FINEWARE, SUPERWARE],
      AZCOR,
      [HNH]
    );
    assert.deepEqual(new Set(members), new Set([AZCOR, UNIWORLD, FINEWARE, SUPERWARE, HNH]));
  });
});

describe('a later mesh save', () => {
  it('links the new plate to every plate already in the group', () => {
    const existing = new Set(
      cliquePairs([AZCOR, UNIWORLD, FINEWARE, SUPERWARE]).map(pairKey)
    );
    const members = meshMemberIds(
      [AZCOR, UNIWORLD, FINEWARE, SUPERWARE],
      AZCOR,
      [HNH]
    );
    const added = cliquePairs(members).filter((pair) => !existing.has(pairKey(pair)));
    assert.equal(added.length, 4);
    for (const peer of [AZCOR, UNIWORLD, FINEWARE, SUPERWARE]) {
      assert.ok(added.some((pair) => pair.includes(HNH) && pair.includes(peer)));
    }
  });

  it('also links two newly ticked plates to each other', () => {
    const second = 'second-new';
    const members = meshMemberIds(
      [AZCOR, UNIWORLD, FINEWARE, SUPERWARE],
      AZCOR,
      [HNH, second]
    );
    const keys = new Set(cliquePairs(members).map(pairKey));
    const [a, b] = [HNH, second].sort();
    assert.ok(keys.has(`${a}|${b}`));
    assert.equal(meshJoinEdgeCount(4, 2), 9);
  });

  it('counts four new links for the Azcor group plus one plate', () => {
    assert.equal(meshJoinEdgeCount(4, 1), 4);
    assert.equal(meshJoinEdgeCount(1, 3), 6);
  });
});
