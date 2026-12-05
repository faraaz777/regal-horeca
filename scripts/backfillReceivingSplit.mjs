/**
 * backfillReceivingSplit.mjs
 *
 * One-shot, safe to re-run. Brings existing purchase data in line with the
 * receiving / put-away split. Two things, both derived from numbers already
 * stored, nothing is guessed:
 *
 * 1. Order lines with no `takenQty`: set it to accepted - returned and
 *    `waitingQty` to 0. Receipts before the split posted stock directly, so
 *    everything accepted (less what went back) is already on racks. Without
 *    this the app still treats a missing value as "already stocked", so this
 *    makes the data explicit rather than fixing behavior.
 *
 * 2. Orders whose `returnedStockQty` disagrees with the sum of their lines'
 *    `returnedQty` (orders returned against before the field existed): set it.
 *    The order list reads this to show net received.
 *
 * No document is removed and no stock row or ledger entry is touched.
 *
 * Flags:
 *   --dry-run   Report what would change; no writes.
 *
 * Usage:
 *   node scripts/backfillReceivingSplit.mjs --dry-run
 *   node scripts/backfillReceivingSplit.mjs
 */

import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';

function loadEnvFile(name) {
  try {
    const p = path.resolve(process.cwd(), name);
    if (!fs.existsSync(p)) return;
    const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch {
    // Best effort: a missing env file falls back to the shell environment.
  }
}

loadEnvFile('.env.local');
loadEnvFile('.env');

const DRY_RUN = process.argv.includes('--dry-run');
const URI = process.env.MONGODB_URI || '';

if (!URI) {
  console.error('MONGODB_URI is required (set it in .env or .env.local)');
  process.exit(1);
}

async function backfillLines(lines) {
  const filter = { takenQty: { $exists: false } };
  const count = await lines.countDocuments(filter);
  console.log(`Lines without takenQty: ${count}`);
  if (!count || DRY_RUN) return;

  // One pipeline update for every line, not one write per line.
  const result = await lines.updateMany(filter, [
    {
      $set: {
        takenQty: {
          $max: [0, { $subtract: [{ $ifNull: ['$acceptedQty', 0] }, { $ifNull: ['$returnedQty', 0] }] }],
        },
        waitingQty: 0,
      },
    },
  ]);
  console.log(`Lines updated: ${result.modifiedCount}`);
}

async function backfillOrders(orders, lines) {
  const sums = await lines
    .aggregate([{ $group: { _id: '$purchaseOrderId', returned: { $sum: { $ifNull: ['$returnedQty', 0] } } } }])
    .toArray();
  const byOrder = new Map(sums.map((row) => [String(row._id), row.returned]));

  const stale = [];
  const cursor = orders.find({}, { projection: { returnedStockQty: 1 } });
  for await (const order of cursor) {
    const expected = byOrder.get(String(order._id)) || 0;
    if ((Number(order.returnedStockQty) || 0) !== expected) {
      stale.push({ id: order._id, from: Number(order.returnedStockQty) || 0, to: expected });
    }
  }
  console.log(`Orders with a wrong returnedStockQty: ${stale.length}`);
  for (const item of stale) console.log(`  ${item.id}: ${item.from} -> ${item.to}`);
  if (!stale.length || DRY_RUN) return;

  const result = await orders.bulkWrite(
    stale.map((item) => ({
      updateOne: { filter: { _id: item.id }, update: { $set: { returnedStockQty: item.to } } },
    }))
  );
  console.log(`Orders updated: ${result.modifiedCount}`);
}

async function main() {
  await mongoose.connect(URI);
  const db = mongoose.connection.db;
  if (DRY_RUN) console.log('Dry run: no writes will be made.');
  await backfillLines(db.collection('purchaseorderlines'));
  await backfillOrders(db.collection('purchaseorders'), db.collection('purchaseorderlines'));
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('Backfill failed:', error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
