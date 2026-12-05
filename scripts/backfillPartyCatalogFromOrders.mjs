/**
 * backfillPartyCatalogFromOrders.mjs
 *
 * One-shot, safe to re-run. For every distinct (partyId, productId) that has a
 * placed order line (`orderedAt` set), ensures a PartyProduct catalog row
 * exists. Unit and pack come from the newest placed line for that pair.
 *
 * Existing catalog rows are never overwritten (min, lead, preferred, hand-
 * tuned unit/pack stay as they are). Rates are not written onto the catalog.
 *
 * Flags:
 *   --dry-run   Report what would be inserted; no writes.
 *
 * Usage:
 *   node scripts/backfillPartyCatalogFromOrders.mjs --dry-run
 *   node scripts/backfillPartyCatalogFromOrders.mjs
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

async function main() {
  await mongoose.connect(URI);
  const lines = mongoose.connection.collection('purchaseorderlines');
  const catalog = mongoose.connection.collection('partyproducts');

  /**
   * Newest placed line per party+product. orderedAt is set only when the
   * order is placed (or was migrated from the old approve-as-place path).
   */
  const pairs = await lines
    .aggregate([
      { $match: { orderedAt: { $ne: null }, partyId: { $ne: null }, productId: { $ne: null } } },
      { $sort: { orderedAt: -1 } },
      {
        $group: {
          _id: { partyId: '$partyId', productId: '$productId' },
          orderUnit: { $first: '$orderUnit' },
          unitsPerOrderUnit: { $first: '$unitsPerOrderUnit' },
        },
      },
    ])
    .toArray();

  console.log(`Placed party×product pairs: ${pairs.length}`);

  let wouldInsert = 0;
  let inserted = 0;
  let skipped = 0;

  for (const row of pairs) {
    const partyId = row._id.partyId;
    const productId = row._id.productId;
    const existing = await catalog.findOne(
      { partyId, productId },
      { projection: { _id: 1 } }
    );
    if (existing) {
      skipped += 1;
      continue;
    }

    wouldInsert += 1;
    if (DRY_RUN) continue;

    const pack = Math.max(1, Math.floor(Number(row.unitsPerOrderUnit) || 1));
    try {
      await catalog.insertOne({
        partyId,
        productId,
        orderUnit: row.orderUnit || 'Pcs',
        unitsPerOrderUnit: pack,
        minOrderQty: 0,
        leadTimeDays: 0,
        isPreferred: false,
        supplierItemCode: '',
        createdBy: { userId: null, name: 'backfillPartyCatalogFromOrders' },
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      inserted += 1;
    } catch (error) {
      if (error?.code === 11000) {
        skipped += 1;
        continue;
      }
      throw error;
    }
  }

  if (DRY_RUN) {
    console.log(`Dry run: would insert ${wouldInsert}, already present ${skipped}`);
  } else {
    console.log(`Inserted ${inserted}, already present ${skipped}`);
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});
