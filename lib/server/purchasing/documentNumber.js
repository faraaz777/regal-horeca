import 'server-only';

import Counter from '@/lib/models/Counter';

/**
 * Document numbering
 *
 * Numbers are assigned with a single atomic increment on the Counter row for
 * the prefix and year. They are never reused, even when a draft is deleted,
 * because an auditor expects a gap-free-looking sequence to mean "a number
 * was issued", not "a surviving document exists".
 *
 * Pass the transaction session when the number is taken inside a write that
 * might roll back. The increment then rolls back too, so a failed receipt
 * does not burn a GRN number.
 */
export async function nextDocumentNumber(prefix, { session = null, now = new Date() } = {}) {
  const year = now.getFullYear();
  const key = `${prefix}:${year}`;

  const doc = await Counter.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session, lean: true }
  );

  return `${prefix}-${year}-${String(doc.seq).padStart(4, '0')}`;
}
