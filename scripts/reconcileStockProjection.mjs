/**
 * reconcileStockProjection.mjs
 *
 * Compares each product's Stock rows with a replay of its StockLedger.
 * The replay matches recomputeStockProjection in
 * lib/server/inventory/stockLedgerService.js: dead_stock folds into sellable,
 * other unknown buckets are skipped, and a net of zero is not stored.
 *
 * Default is a dry report. --apply rebuilds only the products that differ,
 * one transaction each, using that same replay. Run it when a receipt and a
 * manual stock edit may have raced.
 *
 * Usage:
 *   node scripts/reconcileStockProjection.mjs
 *   node scripts/reconcileStockProjection.mjs --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';

const BUCKETS = new Set(['sellable', 'sold']);

function loadEnvFile(name) {
  try {
    const filePath = path.resolve(process.cwd(), name);
    if (!fs.existsSync(filePath)) return;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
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
    /* ignore */
  }
}

function bucketOf(entry) {
  if (entry.statusBucket === 'dead_stock') return 'sellable';
  return BUCKETS.has(entry.statusBucket) ? entry.statusBucket : null;
}

/**
 * Same fold as recomputeStockProjection. If that function changes, change
 * this too, or the repair will "fix" stock to a different number.
 */
function project(entries) {
  const totals = new Map();
  let lastLedgerAt = null;
  for (const entry of entries) {
    const bucket = bucketOf(entry);
    if (!bucket) continue;
    const key = `${String(entry.locationId)}|${bucket}`;
    totals.set(key, (totals.get(key) || 0) + Number(entry.qty || 0));
    if (!lastLedgerAt || entry.createdAt > lastLedgerAt) lastLedgerAt = entry.createdAt;
  }
  const rows = [];
  for (const [key, raw] of totals) {
    const qty = Math.max(0, raw);
    if (qty === 0) continue;
    const [locationId, statusBucket] = key.split('|');
    rows.push({ locationId, statusBucket, qty, lastLedgerAt });
  }
  return rows;
}

function cascade(locationId, byId) {
  const chain = [];
  let current = byId.get(String(locationId));
  const seen = new Set();
  while (current && !seen.has(String(current._id))) {
    seen.add(String(current._id));
    chain.unshift(current);
    if (!current.parentLocationId) break;
    current = byId.get(String(current.parentLocationId));
  }
  const loc = byId.get(String(locationId));
  const branch = chain.find((row) => row.level === 'branch');
  const floor = chain.find((row) => row.level === 'floor');
  const rack = loc?.level === 'rack' ? loc : chain.find((row) => row.level === 'rack');
  return {
    branchId: branch?._id || null,
    floorId: floor?._id || null,
    rackId: rack?._id || null,
  };
}

function diff(expected, actual) {
  const actualMap = new Map(actual.map((row) => [`${String(row.locationId)}|${row.statusBucket}`, row.qty]));
  const expectedMap = new Map(expected.map((row) => [`${row.locationId}|${row.statusBucket}`, row.qty]));
  const keys = new Set([...actualMap.keys(), ...expectedMap.keys()]);
  const changes = [];
  for (const key of keys) {
    const from = actualMap.get(key) || 0;
    const to = expectedMap.get(key) || 0;
    if (from !== to) changes.push({ key, from, to });
  }
  return changes;
}

async function main() {
  loadEnvFile('.env.local');
  loadEnvFile('.env');
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is required');
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.error('Connected. Counting products…');
  const db = mongoose.connection.db;
  const ledger = db.collection('stockledgers');
  const stock = db.collection('stocks');
  const locations = await db.collection('locations').find({}).project({ level: 1, parentLocationId: 1 }).toArray();
  const byId = new Map(locations.map((row) => [String(row._id), row]));

  const ids = new Set([
    ...(await ledger.distinct('productId')).map(String),
    ...(await stock.distinct('productId')).map(String),
  ]);

  console.error(`Scanning ${ids.size} products (${apply ? 'apply' : 'dry'})`);
  let drifted = 0;
  const samples = [];
  for (const id of ids) {
    const productId = new mongoose.Types.ObjectId(id);
    const entries = await ledger.find({ productId }).sort({ createdAt: 1 }).toArray();
    const actual = await stock.find({ productId }).project({ locationId: 1, statusBucket: 1, qty: 1 }).toArray();
    const expected = project(entries);
    const changes = diff(expected, actual);
    if (!changes.length) continue;
    drifted += 1;
    if (samples.length < 20) samples.push({ productId: id, changes: changes.slice(0, 5) });

    if (!apply) continue;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await stock.deleteMany({ productId }, { session });
        if (!expected.length) return;
        await stock.insertMany(
          expected.map((row) => {
            const place = cascade(row.locationId, byId);
            return {
              productId,
              locationId: new mongoose.Types.ObjectId(row.locationId),
              statusBucket: row.statusBucket,
              qty: row.qty,
              lastLedgerAt: row.lastLedgerAt,
              branchId: place.branchId,
              floorId: place.floorId,
              rackId: place.rackId,
              createdAt: new Date(),
              updatedAt: new Date(),
            };
          }),
          { session }
        );
      });
    } finally {
      await session.endSession();
    }
  }

  console.log(JSON.stringify({
    products: ids.size,
    drifted,
    mode: apply ? 'apply' : 'dry',
    samples,
  }, null, 2));
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
