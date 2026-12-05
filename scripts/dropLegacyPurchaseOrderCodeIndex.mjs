/**
 * dropLegacyPurchaseOrderCodeIndex.mjs
 *
 * One-shot repair: drop the leftover unique index `code_1` on `purchaseorders`.
 *
 * Why this exists: purchase orders once had a `code` field (for example
 * `PO00001`). The current PurchaseOrder model uses `poNumber` and has no
 * `code`, but Mongo keeps indexes that a schema no longer declares. With the
 * unique index still there, a new order is stored with no `code`, which is
 * null in the index. Mongo allows only one null, so the first new order
 * saved and every order after it failed with a duplicate key, shown in the
 * app as "Could not assign an order number".
 *
 * Only the index is dropped. No document is changed or removed. Mongoose
 * does not recreate it, because no current model declares it.
 *
 * Flags:
 *   --dry-run   Show whether the index is present; no writes.
 *
 * Usage:
 *   node scripts/dropLegacyPurchaseOrderCodeIndex.mjs --dry-run
 *   node scripts/dropLegacyPurchaseOrderCodeIndex.mjs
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
const COLLECTION = 'purchaseorders';
const INDEX_NAME = 'code_1';

if (!URI) {
  console.error('MONGODB_URI is required (set it in .env or .env.local)');
  process.exit(1);
}

async function main() {
  await mongoose.connect(URI);
  const col = mongoose.connection.db.collection(COLLECTION);
  const indexes = await col.indexes();
  const legacy = indexes.find((index) => index.name === INDEX_NAME);

  if (!legacy) {
    console.log(`No ${INDEX_NAME} index on ${COLLECTION}. Nothing to drop.`);
  } else if (!legacy.unique || JSON.stringify(legacy.key) !== JSON.stringify({ code: 1 })) {
    // Only the exact leftover index is dropped. Anything else is reported and left alone.
    console.log(`Index ${INDEX_NAME} is not the expected unique {code:1}. Left alone:`, legacy);
  } else if (DRY_RUN) {
    console.log(`Dry run: ${INDEX_NAME} (unique, {code:1}) is present on ${COLLECTION} and would be dropped. No writes made.`);
  } else {
    await col.dropIndex(INDEX_NAME);
    console.log(`Dropped ${INDEX_NAME} from ${COLLECTION}.`);
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('Drop failed:', error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
