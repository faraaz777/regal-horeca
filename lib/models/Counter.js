/**
 * Counter
 *
 * Atomic sequence per document series (e.g. `PO:2026`). One document per
 * series, bumped with $inc so two creators can never be handed the same
 * number. Replaces "find the last number and add one", which races under
 * concurrent creates and then depends on duplicate-key retries.
 *
 * Keys are `${prefix}:${year}`, so numbering restarts each calendar year
 * without a yearly job.
 */

import mongoose from 'mongoose';

const CounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0, min: 0 },
  },
  { versionKey: false }
);

const Counter = mongoose.models.Counter || mongoose.model('Counter', CounterSchema);

export default Counter;
