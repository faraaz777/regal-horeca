/**
 * Product mapping constants.
 *
 * A link is one undirected SKU-to-SKU edge: "this product is linked to that."
 * No substitute/similar type and no internal/customer audience —
 * linkage alone is the concept.
 *
 * Link modes:
 * - star: each picked SKU links only to the master
 * - mesh: the master, the SKUs already connected to it, and the new
 *   picks form one clique. A later save joins the new plates to the
 *   whole group, and fills any pair the first save missed.
 *
 * This is not merchandising. Related products stay on the product document.
 */

/** Cap per SKU so the alternatives list stays usable for a salesman. */
export const PRODUCT_LINK_CAP = 30;

export const PRODUCT_LINK_NOTE_MAX = 240;

export const PRODUCT_LINK_MODE_STAR = 'star';
export const PRODUCT_LINK_MODE_MESH = 'mesh';
export const PRODUCT_LINK_MODES = [PRODUCT_LINK_MODE_STAR, PRODUCT_LINK_MODE_MESH];

export const PRODUCT_LINK_UNLINK_PAIR = 'pair';
export const PRODUCT_LINK_UNLINK_GROUP = 'group';
export const PRODUCT_LINK_UNLINK_SCOPES = [PRODUCT_LINK_UNLINK_PAIR, PRODUCT_LINK_UNLINK_GROUP];

/**
 * Stable pair so A↔B is stored once, regardless of which side was picked first.
 * @param {string} left
 * @param {string} right
 * @returns {[string, string]}
 */
export function orderedProductPair(left, right) {
  const a = String(left || '').trim();
  const b = String(right || '').trim();
  return a < b ? [a, b] : [b, a];
}

/**
 * Undirected edge count for a clique of n nodes.
 * @param {number} n
 */
export function meshEdgeCount(n) {
  const size = Math.max(0, Number(n) || 0);
  return (size * (size - 1)) / 2;
}

/**
 * How many new edges a star save adds for `pickCount` picks against a master
 * (ignores already-existing edges — caller can subtract).
 * @param {number} pickCount
 */
export function starEdgeCount(pickCount) {
  return Math.max(0, Number(pickCount) || 0);
}

/**
 * New edges when mesh-joining picks into a group that is already a clique.
 *
 * `existingGroupSize` includes the master. Four plates already linked to
 * each other, plus one new plate, adds four edges: the new plate to each
 * of the four. Two new plates also link to each other.
 *
 * Pairs already stored are not in this count. The server skips those.
 *
 * @param {number} existingGroupSize
 * @param {number} pickCount
 */
export function meshJoinEdgeCount(existingGroupSize, pickCount) {
  const group = Math.max(1, Number(existingGroupSize) || 1);
  const picks = Math.max(0, Number(pickCount) || 0);
  if (!picks) return 0;
  return meshEdgeCount(group + picks) - meshEdgeCount(group);
}

/**
 * SKUs that belong in one mesh save: the open plate, everyone already
 * connected to it, and the plates ticked this time.
 *
 * @param {Iterable<string>} componentIds
 * @param {string} masterId
 * @param {Iterable<string>} pickIds
 * @returns {string[]}
 */
export function meshMemberIds(componentIds, masterId, pickIds) {
  const ids = new Set();
  for (const id of componentIds || []) {
    const value = String(id || '').trim();
    if (value) ids.add(value);
  }
  const master = String(masterId || '').trim();
  if (master) ids.add(master);
  for (const id of pickIds || []) {
    const value = String(id || '').trim();
    if (value) ids.add(value);
  }
  return [...ids];
}

/**
 * Every undirected pair inside a mesh. Order inside each pair is stable.
 *
 * @param {Iterable<string>} memberIds
 * @returns {Array<[string, string]>}
 */
export function cliquePairs(memberIds) {
  const ids = [];
  const seen = new Set();
  for (const id of memberIds || []) {
    const value = String(id || '').trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    ids.push(value);
  }
  const pairs = [];
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      pairs.push(orderedProductPair(ids[i], ids[j]));
    }
  }
  return pairs;
}
