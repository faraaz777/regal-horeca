/**
 * PartyProduct
 *
 * "This party deals in this item." Rows are created:
 * - Manually (party create / Add item), before any order, or
 * - Automatically when a PO is placed with that party (insert-only; existing
 *   terms are never overwritten).
 *
 * Rates and last-order facts are read from placed order lines, not stored
 * here, so the catalog cannot drift from what was actually paid.
 *
 * Business rules:
 * - One row per party and product. Re-adding the same pair updates it.
 * - At most one row per product has `isPreferred`. Setting a new preferred
 *   party clears the old one in the same transaction (see partyService).
 * - `minOrderQty` and `unitsPerOrderUnit` are in the order unit the supplier
 *   sells in (cartons, dozens, pieces). Receiving always uses the stock unit.
 * - Removing a link does not change purchase history.
 */

import mongoose from 'mongoose';
import { STOCK_UNITS } from '@/lib/shared/inventoryConstants';
import { MAX_UNITS_PER_ORDER_UNIT } from '@/lib/shared/purchasingConstants';

const PartyProductSchema = new mongoose.Schema(
  {
    partyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', required: true },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    /** The supplier's own code for the item, printed on their invoice. */
    supplierItemCode: { type: String, trim: true, default: '' },
    orderUnit: { type: String, enum: STOCK_UNITS, default: 'Pcs' },
    /** Stock units in one order unit. 1 means the order is in the stock unit. */
    unitsPerOrderUnit: {
      type: Number,
      default: 1,
      min: 1,
      max: MAX_UNITS_PER_ORDER_UNIT,
      validate: { validator: Number.isInteger, message: 'Units per order unit must be a whole number' },
    },
    minOrderQty: { type: Number, default: 0, min: 0 },
    leadTimeDays: { type: Number, default: 0, min: 0, max: 365 },
    isPreferred: { type: Boolean, default: false },
    createdBy: {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      name: { type: String, default: '' },
    },
  },
  { timestamps: true }
);

PartyProductSchema.index({ partyId: 1, productId: 1 }, { unique: true });
/** Item panel: "who deals in this item, preferred first". */
PartyProductSchema.index({ productId: 1, isPreferred: -1 });

const PartyProduct =
  mongoose.models.PartyProduct || mongoose.model('PartyProduct', PartyProductSchema);

export default PartyProduct;
