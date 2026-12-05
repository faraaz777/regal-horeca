/**
 * GoodsReceipt
 *
 * One delivery against a purchase order. Written once and never edited:
 * a correction is another receipt, a return, or a short-close.
 *
 * `clientRequestId` makes a repeated submit (a double click, a retry after
 * a timeout) return this same receipt instead of posting the stock twice.
 * Quantities here are the stock unit of each item, same as the order line.
 */

import mongoose from 'mongoose';

const ActorSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, default: '' },
  },
  { _id: false }
);

const PlacementSchema = new mongoose.Schema(
  {
    locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true },
    locationPath: { type: String, default: '' },
    qty: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const ReceiptLineSchema = new mongoose.Schema(
  {
    purchaseOrderLineId: { type: mongoose.Schema.Types.ObjectId, required: true },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productTitle: { type: String, default: '' },
    sku: { type: String, default: '' },
    stockUnit: { type: String, default: 'Pcs' },
    acceptedQty: { type: Number, default: 0, min: 0 },
    rejectedQty: { type: Number, default: 0, min: 0 },
    rejectReason: { type: String, default: '' },
    placements: { type: [PlacementSchema], default: [] },
  },
  { _id: false }
);

const GoodsReceiptSchema = new mongoose.Schema(
  {
    grnNumber: { type: String, required: true, unique: true, trim: true },
    clientRequestId: { type: String, required: true, unique: true, trim: true },
    purchaseOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PurchaseOrder',
      required: true,
    },
    poNumber: { type: String, default: '' },
    partyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', default: null },
    partyName: { type: String, default: '' },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', default: null },
    branchName: { type: String, default: '' },
    notes: { type: String, trim: true, default: '' },
    lines: { type: [ReceiptLineSchema], default: [] },
    receivedBy: { type: ActorSchema, default: null },
    receivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

GoodsReceiptSchema.index({ purchaseOrderId: 1, createdAt: -1 });

const GoodsReceipt =
  mongoose.models.GoodsReceipt || mongoose.model('GoodsReceipt', GoodsReceiptSchema);

export default GoodsReceipt;
