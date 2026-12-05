import 'server-only';

import mongoose from 'mongoose';
import Party from '@/lib/models/Party';
import Customer from '@/lib/models/Customer';
import GoodsReceipt from '@/lib/models/GoodsReceipt';
import PartyProduct from '@/lib/models/PartyProduct';
import PurchaseOrder from '@/lib/models/PurchaseOrder';
import PurchaseReturn from '@/lib/models/PurchaseReturn';
import Product from '@/lib/models/Product';
import { logAudit } from '@/lib/server/audit/logAudit';
import { runInTransaction } from '@/lib/server/inventory/stockLedgerService';
import { nextDocumentNumber } from '@/lib/server/purchasing/documentNumber';
import { PurchasingError, translateWriteError } from '@/lib/server/purchasing/errors';
import {
  toItemPartyRow,
  toPartyDetail,
  toPartyProductRow,
  toPartySummary,
} from '@/lib/server/purchasing/presenters';
import {
  buildPartySearchText,
  normalizeGstin,
  normalizePan,
  normalizeWebsite,
} from '@/lib/shared/partyIdentity';
import { STOCK_UNITS } from '@/lib/shared/inventoryConstants';
import { DOCUMENT_PREFIX } from '@/lib/shared/purchasingConstants';

/**
 * Party Service
 *
 * Responsible for:
 * - Party master (create, edit, search, deactivate)
 * - The "this party deals in this item" links (PartyProduct)
 * - Preferred party per item
 * - Ensuring catalog rows exist when a PO is placed (insert-only upsert)
 *
 * Does NOT handle purchase orders, receipts, or stock. Supplier status is a
 * consequence of a placed order and is written by the order service, which
 * sets `lastOrderedAt`. This service only reads it (except catalog ensure
 * called from place).
 */

const LIST_PROJECTION = 'code name legalName gstin phone email isActive lastOrderedAt';
const GSTIN_DUPLICATE_MESSAGE = 'Another party already uses this GSTIN.';

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Audit and "created by" need a real user id. Dev sessions (SKIP_ADMIN_AUTH)
 * use the string 'dev', which is not an ObjectId, so it is stored as null
 * rather than failing the write.
 */
function actorSnapshot(actor) {
  return {
    userId: mongoose.isValidObjectId(actor?.userId) ? actor.userId : null,
    name: actor?.name || '',
  };
}

function normalizeFields(input) {
  const out = { ...input };
  if ('gstin' in out) out.gstin = normalizeGstin(out.gstin);
  if ('pan' in out) out.pan = normalizePan(out.pan);
  if ('website' in out) out.website = normalizeWebsite(out.website);
  return out;
}

function auditSnapshot(party) {
  return {
    code: party.code,
    name: party.name,
    legalName: party.legalName || '',
    gstin: party.gstin || '',
    pan: party.pan || '',
    phone: party.phone || '',
    email: party.email || '',
    isActive: party.isActive !== false,
    parentPartyId: party.parentPartyId ? String(party.parentPartyId) : null,
  };
}

async function assertGstinFree(gstin, exceptPartyId = null) {
  if (!gstin) return;
  const clash = await Party.exists({
    gstin,
    ...(exceptPartyId ? { _id: { $ne: exceptPartyId } } : {}),
  });
  if (clash) throw new PurchasingError(GSTIN_DUPLICATE_MESSAGE, { status: 409, code: 'DUPLICATE' });
}

async function assertParentExists(parentPartyId) {
  if (!parentPartyId) return;
  const exists = await Party.exists({ _id: parentPartyId });
  if (!exists) throw new PurchasingError('Parent party not found', { status: 404, code: 'NOT_FOUND' });
}

/**
 * Party list. The Suppliers filter is `lastOrderedAt` set, which means at
 * least one approved order names the party. A draft never qualifies.
 *
 * Search is a contains match on `searchText`, so it scans the active rows. Fine
 * for a few thousand parties; revisit with Atlas Search before it grows past that.
 */
export async function listParties({ q = '', filter = 'all', status = 'active', page = 1, limit = 25 }) {
  const query = {};
  if (status === 'active') query.isActive = true;
  if (status === 'inactive') query.isActive = false;
  if (filter === 'suppliers') query.lastOrderedAt = { $ne: null };

  const terms = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    query.$and = terms.map((term) => ({ searchText: { $regex: escapeRegex(term) } }));
  }

  const sort = filter === 'suppliers' ? { lastOrderedAt: -1, name: 1 } : { name: 1 };
  const skip = (page - 1) * limit;

  const [rows, total] = await Promise.all([
    Party.find(query).sort(sort).skip(skip).limit(limit).select(LIST_PROJECTION).lean(),
    Party.countDocuments(query),
  ]);

  return { items: rows.map(toPartySummary), total, page, limit };
}

export async function getParty(id) {
  const party = await Party.findById(id).lean();
  return party ? toPartyDetail(party) : null;
}

/**
 * Party codes come from the atomic counter, so a code is never reused even if
 * the create fails after the number was taken. The GSTIN is checked first so
 * the common duplicate does not burn a code.
 *
 * `catalogProductIds` links the starting catalog in the same request. Items
 * are checked before the code is taken, so a stale pick does not burn a number
 * or leave a party behind. The links use the product's own stock unit and a
 * pack of 1; terms are edited later on the Products tab.
 */
export async function createParty(input, actor, request = null) {
  const { catalogProductIds = [], ...partyInput } = input;
  const fields = normalizeFields(partyInput);
  await assertGstinFree(fields.gstin);
  await assertParentExists(fields.parentPartyId);
  const catalogProducts = await loadCatalogProducts(catalogProductIds);

  const code = await nextDocumentNumber(DOCUMENT_PREFIX.PARTY);
  const party = new Party({
    ...fields,
    code,
    createdBy: actorSnapshot(actor),
    updatedBy: actorSnapshot(actor),
  });
  party.searchText = buildPartySearchText(party);

  try {
    await party.save();
  } catch (error) {
    throw translateWriteError(error, GSTIN_DUPLICATE_MESSAGE);
  }

  const catalogAdded = await linkCatalogProducts(party._id, catalogProducts, actor);

  await logAudit({
    actorId: actor?.userId,
    actorRole: actor?.role,
    action: 'party.create',
    entityType: 'Party',
    entityId: party._id,
    after: { ...auditSnapshot(party), catalogItems: catalogAdded },
    request,
  });

  return { ...toPartyDetail(party.toObject()), catalogRequested: catalogProducts.length, catalogAdded };
}

/**
 * Same rule as assertPurchasableProduct, for a list in one query: live items
 * only, and no parents (stock and receipts sit on variants). Any id that does
 * not qualify fails the whole create, so the user sees which pick to change
 * instead of a party with a partly filled catalog.
 */
async function loadCatalogProducts(productIds) {
  const ids = [...new Set(productIds.map(String))];
  if (ids.length === 0) return [];

  const products = await Product.find({ _id: { $in: ids }, deletedAt: null, productType: { $ne: 'parent' } })
    .select('stockUnit')
    .lean();
  if (products.length !== ids.length) {
    throw new PurchasingError(
      'Some chosen items are no longer available, or are product families. Remove them and try again.',
      { status: 422, code: 'PRODUCT_NOT_FOUND' }
    );
  }
  return products;
}

/**
 * One batch insert, not a call per item. Failure here must not undo the party:
 * the party is already saved and numbered, and the catalog can be added from
 * the Products tab. The caller reports how many links were actually saved.
 */
async function linkCatalogProducts(partyId, products, actor) {
  if (products.length === 0) return 0;
  try {
    const created = await PartyProduct.insertMany(
      products.map((product) => ({
        partyId,
        productId: product._id,
        orderUnit: STOCK_UNITS.includes(product.stockUnit) ? product.stockUnit : 'Pcs',
        unitsPerOrderUnit: 1,
        createdBy: actorSnapshot(actor),
      })),
      { ordered: false }
    );
    return created.length;
  } catch (error) {
    console.error('Party catalog link failed', { partyId: String(partyId), reason: error?.message });
    return error?.insertedDocs?.length || 0;
  }
}

export async function updateParty(id, input, actor, request = null) {
  const party = await Party.findById(id);
  if (!party) throw new PurchasingError('Party not found', { status: 404, code: 'NOT_FOUND' });

  const before = auditSnapshot(party);
  const fields = normalizeFields(input);

  if (fields.gstin && fields.gstin !== party.gstin) {
    await assertGstinFree(fields.gstin, party._id);
  }
  if (fields.parentPartyId) {
    if (String(fields.parentPartyId) === String(party._id)) {
      throw new PurchasingError('A party cannot be its own parent', { status: 422, code: 'INVALID' });
    }
    await assertParentExists(fields.parentPartyId);
  }

  party.set(fields);
  party.updatedBy = actorSnapshot(actor);
  party.searchText = buildPartySearchText(party);

  try {
    await party.save();
  } catch (error) {
    throw translateWriteError(error, GSTIN_DUPLICATE_MESSAGE);
  }

  const after = auditSnapshot(party);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    await logAudit({
      actorId: actor?.userId,
      actorRole: actor?.role,
      action: 'party.update',
      entityType: 'Party',
      entityId: party._id,
      before,
      after,
      request,
    });
  }

  return toPartyDetail(party.toObject());
}

/**
 * Permanently removes a party and its catalog links.
 *
 * Only a party nothing else points at can be deleted. Orders, receipts, and
 * returns keep the party id as the record of who was paid, so removing the row
 * would leave history that names a business which no longer exists. Those
 * parties are deactivated instead, which keeps them out of new orders and
 * leaves history intact. A customer linked to the party and any child party
 * block it for the same reason.
 *
 * Permissions: purchasing:parties:delete (Super Admin). The audit entry keeps
 * the party's identity and how many catalog items went with it.
 */
export async function deleteParty(id, actor, request = null) {
  const party = await Party.findById(id).lean();
  if (!party) throw new PurchasingError('Party not found', { status: 404, code: 'NOT_FOUND' });

  const [orders, receipts, returns, customers, children] = await Promise.all([
    PurchaseOrder.exists({ partyId: id }),
    GoodsReceipt.exists({ partyId: id }),
    PurchaseReturn.exists({ partyId: id }),
    Customer.exists({ partyId: id }),
    Party.exists({ parentPartyId: id }),
  ]);
  const reasons = [
    orders && 'purchase orders',
    receipts && 'goods receipts',
    returns && 'purchase returns',
    customers && 'a linked customer',
    children && 'child parties',
  ].filter(Boolean);
  if (reasons.length) {
    throw new PurchasingError(
      `This party has ${reasons.join(', ')}, so it cannot be deleted. Deactivate it instead.`,
      { status: 409, code: 'PARTY_IN_USE' }
    );
  }

  const linkCount = await runInTransaction(async (session) => {
    const removedLinks = await PartyProduct.deleteMany({ partyId: id }, { session });
    await Party.deleteOne({ _id: id }, { session });
    return removedLinks.deletedCount || 0;
  });

  await logAudit({
    actorId: actor?.userId,
    actorRole: actor?.role,
    action: 'party.delete',
    entityType: 'Party',
    entityId: party._id,
    before: { ...auditSnapshot(party), catalogItems: linkCount },
    request,
  });

  return { id: String(party._id), code: party.code, catalogItemsRemoved: linkCount };
}

/**
 * Product must exist, be live, and not be a parent. A parent is the family
 * template; stock and receipts are held on its variants, so a link to a parent
 * would never match a receipt.
 */
async function assertPurchasableProduct(productId) {
  const product = await Product.findById(productId)
    .select('title sku productType deletedAt')
    .lean();
  if (!product || product.deletedAt) {
    throw new PurchasingError('Product not found', { status: 404, code: 'PRODUCT_NOT_FOUND' });
  }
  if (product.productType === 'parent') {
    throw new PurchasingError(
      'A parent product is a family, not an item you can buy. Choose one of its variants.',
      { status: 422, code: 'PARENT_NOT_PURCHASABLE' }
    );
  }
  return product;
}

/**
 * At most one preferred party per item. Clearing the old one and setting the
 * new one must happen together, or two parties can briefly both be preferred
 * and the reorder list picks one at random.
 */
async function clearOtherPreferred(productId, exceptLinkId, session) {
  const filter = { productId, isPreferred: true };
  if (exceptLinkId) filter._id = { $ne: exceptLinkId };
  await PartyProduct.updateMany(filter, { $set: { isPreferred: false } }, { session });
}

async function assertPartyExists(partyId) {
  const exists = await Party.exists({ _id: partyId });
  if (!exists) throw new PurchasingError('Party not found', { status: 404, code: 'NOT_FOUND' });
}

export async function listPartyProducts(partyId) {
  /**
   * Project only the fields the Products table renders. Child variants can
   * omit their own heroImage, so parent images are fetched in one batched
   * lookup only when at least one row actually needs a fallback.
   */
  const rows = await PartyProduct.find({ partyId })
    .sort({ isPreferred: -1, createdAt: 1 })
    .populate({ path: 'productId', select: 'title sku barcode stockUnit heroImage parentProductId' })
    .lean();

  const missingParentIds = [
    ...new Set(
      rows
        .map((row) => row.productId)
        .filter((p) => p && typeof p === 'object' && !p.heroImage?.trim() && p.parentProductId)
        .map((p) => String(p.parentProductId))
    ),
  ];

  if (missingParentIds.length > 0) {
    const parents = await Product.find({ _id: { $in: missingParentIds } })
      .select('heroImage')
      .lean();
    const imageByParent = new Map(parents.map((p) => [String(p._id), p.heroImage || '']));
    for (const row of rows) {
      const p = row.productId;
      if (p && typeof p === 'object' && !p.heroImage?.trim() && p.parentProductId) {
        p.heroImage = imageByParent.get(String(p.parentProductId)) || '';
      }
    }
  }

  return rows.map(toPartyProductRow);
}

/**
 * Adds or updates the link for a party and product pair. Re-adding the same
 * pair updates it rather than failing, so the item panel can use one action.
 */
export async function addPartyProduct(partyId, input, actor, request = null) {
  await assertPartyExists(partyId);
  await assertPurchasableProduct(input.productId);

  const saved = await runInTransaction(async (session) => {
    if (input.isPreferred) await clearOtherPreferred(input.productId, null, session);
    return PartyProduct.findOneAndUpdate(
      { partyId, productId: input.productId },
      {
        $set: { ...input, partyId },
        $setOnInsert: { createdBy: actorSnapshot(actor) },
      },
      { upsert: true, new: true, runValidators: true, session }
    ).lean();
  });

  await logAudit({
    actorId: actor?.userId,
    actorRole: actor?.role,
    action: 'party.product.save',
    entityType: 'PartyProduct',
    entityId: saved._id,
    after: { partyId: String(partyId), productId: String(input.productId), ...input },
    request,
  });

  return toPartyProductRow(
    await PartyProduct.findById(saved._id)
      .populate({ path: 'productId', select: 'title sku barcode stockUnit' })
      .lean()
  );
}

export async function updatePartyProduct(partyId, linkId, input, actor, request = null) {
  const link = await PartyProduct.findOne({ _id: linkId, partyId }).lean();
  if (!link) throw new PurchasingError('Item link not found', { status: 404, code: 'NOT_FOUND' });

  await runInTransaction(async (session) => {
    if (input.isPreferred === true) await clearOtherPreferred(link.productId, linkId, session);
    await PartyProduct.updateOne({ _id: linkId }, { $set: input }, { session, runValidators: true });
  });

  await logAudit({
    actorId: actor?.userId,
    actorRole: actor?.role,
    action: 'party.product.update',
    entityType: 'PartyProduct',
    entityId: link._id,
    before: {
      orderUnit: link.orderUnit,
      unitsPerOrderUnit: link.unitsPerOrderUnit,
      minOrderQty: link.minOrderQty,
      leadTimeDays: link.leadTimeDays,
      isPreferred: link.isPreferred,
    },
    after: input,
    request,
  });

  return toPartyProductRow(
    await PartyProduct.findById(linkId)
      .populate({ path: 'productId', select: 'title sku barcode stockUnit' })
      .lean()
  );
}

/**
 * After a PO is placed, ensure each line item is on the party's catalog.
 *
 * Inserts missing PartyProduct rows only. Unit and pack come from the line;
 * min, lead time, and preferred stay empty/false. Existing hand-tuned rows
 * are never overwritten — last rate / last order still come from order lines
 * via listPartyCatalog.
 *
 * Must run in the same transaction as place when a session is passed.
 *
 * @returns {{ inserted: number, productIds: string[] }}
 */
export async function ensurePartyCatalogFromPlacedLines(partyId, lines, actor, session = null) {
  if (!partyId || !mongoose.isValidObjectId(partyId)) {
    return { inserted: 0, productIds: [] };
  }

  const byProduct = new Map();
  for (const line of lines || []) {
    const productId = line.productId ? String(line.productId) : '';
    if (!productId || !mongoose.isValidObjectId(productId)) continue;
    if (byProduct.has(productId)) continue;
    const pack = Math.max(1, Math.floor(Number(line.unitsPerOrderUnit) || 1));
    byProduct.set(productId, {
      productId,
      orderUnit: STOCK_UNITS.includes(line.orderUnit) ? line.orderUnit : 'Pcs',
      unitsPerOrderUnit: pack,
    });
  }

  if (byProduct.size === 0) return { inserted: 0, productIds: [] };

  const productIds = [...byProduct.keys()];
  const existing = await PartyProduct.find({ partyId, productId: { $in: productIds } })
    .select('productId')
    .session(session || null)
    .lean();
  const have = new Set(existing.map((row) => String(row.productId)));
  const missing = productIds.filter((id) => !have.has(id));
  if (missing.length === 0) return { inserted: 0, productIds: [] };

  const creator = actorSnapshot(actor);
  const docs = missing.map((productId) => {
    const row = byProduct.get(productId);
    return {
      partyId,
      productId,
      orderUnit: row.orderUnit,
      unitsPerOrderUnit: row.unitsPerOrderUnit,
      minOrderQty: 0,
      leadTimeDays: 0,
      isPreferred: false,
      supplierItemCode: '',
      createdBy: creator,
    };
  });

  try {
    await PartyProduct.insertMany(docs, { session: session || undefined, ordered: false });
  } catch (error) {
    /**
     * Duplicate key on a concurrent ensure is fine — the unique index means
     * the row already exists. BulkWriteError from ordered:false may put 11000
     * on writeErrors only.
     */
    const writeErrors = error?.writeErrors || [];
    const onlyDuplicates =
      error?.code === 11000 ||
      (writeErrors.length > 0 && writeErrors.every((entry) => entry.code === 11000));
    if (!onlyDuplicates) throw translateWriteError(error, 'Could not update the party catalog');
  }

  return { inserted: missing.length, productIds: missing };
}

/**
 * Removing a link does not touch purchase history. Orders keep the party and
 * product they were placed with; this row is the "deals in" mark (manual or
 * auto-created on place).
 */
export async function removePartyProduct(partyId, linkId, actor, request = null) {
  const removed = await PartyProduct.findOneAndDelete({ _id: linkId, partyId }).lean();
  if (!removed) throw new PurchasingError('Item link not found', { status: 404, code: 'NOT_FOUND' });

  await logAudit({
    actorId: actor?.userId,
    actorRole: actor?.role,
    action: 'party.product.remove',
    entityType: 'PartyProduct',
    entityId: removed._id,
    before: { partyId: String(partyId), productId: String(removed.productId) },
    request,
  });

  return { id: String(removed._id) };
}

/**
 * "Who deals in this item", preferred first. Used by the item panel in the
 * order editor and the reorder list. Rates are not included here; they come
 * from approved order lines and are checked for permission separately.
 */
export async function listPartiesForProduct(productId) {
  const rows = await PartyProduct.find({ productId })
    .sort({ isPreferred: -1, createdAt: 1 })
    .populate({ path: 'partyId', select: 'name code isActive lastOrderedAt' })
    .lean();
  return rows.map(toItemPartyRow);
}
