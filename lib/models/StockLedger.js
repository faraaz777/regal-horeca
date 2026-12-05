/**
 * Append-only stock movement ledger.
 * Stock summary rows are always derived from this collection — never edited directly.
 */

import mongoose from 'mongoose';
import {
  LEDGER_TYPES,
  STATUS_BUCKETS,
  OPENING_REASONS,
  MOVEMENT_REASONS,
} from '@/lib/shared/inventoryConstants';

/**
 * `purchase_return` is written only by purchasing. It is not in
 * MOVEMENT_REASONS, so the stock modal cannot post it as a manual minus.
 */
const LEDGER_REASONS = [...OPENING_REASONS, ...MOVEMENT_REASONS, 'transfer', 'purchase_return'];

const StockLedgerSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true,
    },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: LEDGER_TYPES,
      required: true,
    },
    statusBucket: {
      type: String,
      enum: STATUS_BUCKETS,
      required: true,
    },
    /** Signed quantity — positive increases bucket qty, negative decreases. */
    qty: { type: Number, required: true },
    reason: {
      type: String,
      enum: LEDGER_REASONS,
      default: 'manual_adjustment',
    },
    remark: { type: String, trim: true, default: '' },
    /** External reference — PO number, request number, etc. */
    ref: { type: String, trim: true, default: '' },
    /** Purchase / opening rate in paise (optional except when reason = purchase). */
    ratePaise: { type: Number, min: 0, default: null },
    /** Opening/intake flag — not selling up to the dead-stock target. Stock stays sellable. */
    deadStockMarked: { type: Boolean, default: false },
    /** Who entered the movement. Not necessarily whose sale it is. */
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    /**
     * Whose sale this is — the staff member it is credited to, which is
     * usually not the person who entered it. Set only on `sale_fulfill` rows,
     * because that row is the sale itself: a reservation can still be
     * released, and crediting it would report a sale that never happened.
     */
    soldForUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    /**
     * Name captured when the sale was recorded, so old rows keep reading
     * correctly after that user is renamed or deactivated.
     */
    soldForName: { type: String, trim: true, default: '' },
    /**
     * Set on purchasing rows so a receipt or return can be found without
     * scanning every movement. Manual inventory rows leave both empty.
     */
    sourceType: {
      type: String,
      enum: ['goods_receipt', 'purchase_return', 'purchase_putaway'],
    },
    sourceId: { type: mongoose.Schema.Types.ObjectId, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

StockLedgerSchema.index({ productId: 1, createdAt: 1 });
StockLedgerSchema.index({ type: 1, createdAt: -1 });
StockLedgerSchema.index({ productId: 1, locationId: 1, statusBucket: 1 });
StockLedgerSchema.index({ locationId: 1, createdAt: -1 });
StockLedgerSchema.index({ ref: 1 });
/** Sold-by-staff reporting and the salesman's own sales list. */
StockLedgerSchema.index({ soldForUserId: 1, createdAt: -1 });
StockLedgerSchema.index(
  { sourceType: 1, sourceId: 1 },
  { partialFilterExpression: { sourceType: { $type: 'string' } } }
);

if (mongoose.models.StockLedger) delete mongoose.models.StockLedger;

export default mongoose.model('StockLedger', StockLedgerSchema);
