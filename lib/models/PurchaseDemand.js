/**
 * PurchaseDemand
 *
 * A request to buy a quantity of an item, raised by sales, inventory, or
 * purchasing. It is not an order. Coverage is the sum of the quantities on
 * purchase-order lines (`allocatedQty`). Receipts move `receivedQty`.
 *
 * Department and brand are copied at creation so the inbox can filter
 * without reading the product. Users have no department; the requester's
 * role is stored instead.
 *
 * A free-text row is an item that is not in the catalog yet. It can be
 * reviewed, and it cannot be placed on an order until it has a product.
 */

import mongoose from 'mongoose';
import { DEMAND_STATUSES } from '@/lib/shared/purchasingConstants';

const ActorSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, default: '' },
    role: { type: String, default: '' },
  },
  { _id: false }
);

const PurchaseDemandSchema = new mongoose.Schema(
  {
    demandNumber: { type: String, required: true, unique: true, trim: true },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    productTitle: { type: String, required: true, trim: true },
    sku: { type: String, default: '' },
    stockUnit: { type: String, default: 'Pcs' },
    brand: { type: String, default: '' },
    departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    departmentName: { type: String, default: '' },
    /** Stock units asked for. */
    qty: { type: Number, required: true, min: 1 },
    /** Stock units currently covered by order lines. */
    allocatedQty: { type: Number, default: 0, min: 0 },
    /** Stock units accepted against that cover and not returned for good. */
    receivedQty: { type: Number, default: 0, min: 0 },
    reason: { type: String, trim: true, default: '' },
    status: { type: String, enum: DEMAND_STATUSES, default: 'open', index: true },
    requester: { type: ActorSchema, default: null },
    reviewNote: { type: String, trim: true, default: '' },
    reviewedBy: { type: ActorSchema, default: null },
    reviewedAt: { type: Date, default: null },
    searchText: { type: String, default: '' },
  },
  { timestamps: true }
);

PurchaseDemandSchema.index({ status: 1, productId: 1 });
PurchaseDemandSchema.index({ status: 1, departmentId: 1 });
PurchaseDemandSchema.index({ status: 1, createdAt: -1 });
PurchaseDemandSchema.index({ 'requester.userId': 1, createdAt: -1 });
PurchaseDemandSchema.index({ searchText: 1 });

const PurchaseDemand =
  mongoose.models.PurchaseDemand || mongoose.model('PurchaseDemand', PurchaseDemandSchema);

export default PurchaseDemand;
