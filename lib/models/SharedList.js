/**
 * Public share snapshots for Regal Scanner lists (WhatsApp / deep links).
 * Catalog fields only — no stock or locations.
 */

import mongoose from 'mongoose';

const SharedListItemSchema = new mongoose.Schema(
  {
    productId: { type: String, required: true, trim: true },
    title: { type: String, trim: true, default: '' },
    sku: { type: String, trim: true, default: '' },
    barcode: { type: String, trim: true, default: '' },
    heroImage: { type: String, trim: true, default: '' },
    mrp: { type: Number, default: null },
  },
  { _id: false }
);

const SharedListSchema = new mongoose.Schema(
  {
    shareId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    coverUrl: { type: String, trim: true, default: '' },
    items: { type: [SharedListItemSchema], default: [] },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

export default mongoose.models.SharedList || mongoose.model('SharedList', SharedListSchema);
