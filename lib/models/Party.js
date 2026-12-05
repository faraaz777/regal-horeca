/**
 * Party
 *
 * A business entity: a supplier, a buyer, or both over time. There is no
 * supplier or customer flag. A party becomes a supplier when an approved
 * purchase order names it, and it shows under "Suppliers" because of that
 * history. Sales documents will make it a customer later the same way.
 *
 * Individual people stay in Customer. A contact person here is a name and
 * phone for the business; it is not a Customer row.
 *
 * Business rule: `lastOrderedAt` is set only when a purchase order is
 * approved, never on draft or submission. The Suppliers filter reads it, so
 * an unapproved draft must not make a party look like a supplier.
 */

import mongoose from 'mongoose';

const ContactSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    title: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
  },
  { _id: true }
);

const AddressSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, default: '' },
    line: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    pincode: { type: String, trim: true, default: '' },
  },
  { _id: true }
);

const PartySchema = new mongoose.Schema(
  {
    /** Human number, e.g. PTY-2026-0001. Never reused. */
    code: { type: String, required: true, trim: true, unique: true },
    name: { type: String, required: true, trim: true },
    legalName: { type: String, trim: true, default: '' },
    /**
     * Stored normalized (no spaces, uppercase). Partial unique index below
     * means only non-empty GSTINs must be unique, so many unregistered
     * suppliers can coexist.
     */
    gstin: { type: String, trim: true, uppercase: true, default: '' },
    pan: { type: String, trim: true, uppercase: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    website: { type: String, trim: true, default: '' },
    contacts: { type: [ContactSchema], default: [] },
    addresses: { type: [AddressSchema], default: [] },
    /** Group parent (e.g. a holding company that owns several trading names). */
    parentPartyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', default: null },
    notes: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, default: true },
    /**
     * Lowercased search text built by buildPartySearchText on every write.
     * Read by the list search; never recalculated per request.
     */
    searchText: { type: String, default: '' },
    /** Set on purchase order approval. Drives the Suppliers filter. */
    lastOrderedAt: { type: Date, default: null },
    createdBy: {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      name: { type: String, default: '' },
    },
    updatedBy: {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      name: { type: String, default: '' },
    },
  },
  { timestamps: true }
);

PartySchema.index(
  { gstin: 1 },
  { unique: true, partialFilterExpression: { gstin: { $gt: '' } } }
);
/**
 * Default party list: active parties sorted by name. Supplier filter uses
 * lastOrderedAt; both indexes keep the page query off a collection scan.
 */
PartySchema.index({ isActive: 1, name: 1 });
PartySchema.index({ lastOrderedAt: -1 });
PartySchema.index({ searchText: 1 });

const Party = mongoose.models.Party || mongoose.model('Party', PartySchema);

export default Party;
