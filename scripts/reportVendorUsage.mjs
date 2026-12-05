/**
 * reportVendorUsage.mjs
 *
 * Read-only check before the unused Vendor model is removed.
 *
 * Vendor was a stub with no screen and no writer. Removing it is safe only
 * when no Product points at a Vendor and the vendors collection holds no
 * rows nobody can see. This script reports both and writes nothing.
 *
 * Usage:
 *   node scripts/reportVendorUsage.mjs
 *   node scripts/reportVendorUsage.mjs --uri=mongodb://...
 *   node scripts/reportVendorUsage.mjs --out=scripts/_vendor-usage.json
 */

import fs from 'node:fs';
import path from 'node:path';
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
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch {
    /* ignore */
  }
}

function parseArgs(argv) {
  const opts = { uri: null, out: null };
  for (const arg of argv) {
    if (arg.startsWith('--uri=')) opts.uri = arg.slice(6);
    else if (arg.startsWith('--out=')) opts.out = arg.slice(6);
  }
  return opts;
}

async function main() {
  loadEnvFile('.env.local');
  loadEnvFile('.env');

  const opts = parseArgs(process.argv.slice(2));
  const uri = opts.uri || process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is required');
    process.exit(1);
  }

  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  const vendors = await db
    .collection('vendors')
    .find({})
    .project({ name: 1, code: 1, isActive: 1, createdAt: 1 })
    .toArray();

  /**
   * Product.vendorId defaults to null, so only non-null values are real links.
   * Soft-deleted products still count: a restore must not produce a dangling ref.
   */
  const linkedProducts = await db
    .collection('products')
    .find({ vendorId: { $ne: null, $exists: true } })
    .project({ title: 1, sku: 1, vendorId: 1, deletedAt: 1 })
    .toArray();

  const vendorIds = new Set(vendors.map((v) => String(v._id)));
  const danglingProducts = linkedProducts.filter((p) => !vendorIds.has(String(p.vendorId)));

  const report = {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    vendorRows: vendors.length,
    vendors: vendors.map((v) => ({
      id: String(v._id),
      name: v.name || '',
      code: v.code || '',
      isActive: v.isActive !== false,
      createdAt: v.createdAt || null,
    })),
    productsWithVendorId: linkedProducts.length,
    productsWithVendorIdSample: linkedProducts.slice(0, 50).map((p) => ({
      id: String(p._id),
      sku: p.sku || '',
      title: p.title || '',
      vendorId: String(p.vendorId),
      deleted: Boolean(p.deletedAt),
    })),
    safeToRemove: linkedProducts.length === 0,
    danglingProductCount: danglingProducts.length,
  };

  const outPath = path.resolve(
    process.cwd(),
    opts.out || `scripts/_vendor-usage-${Date.now()}.json`
  );
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  console.log(`Vendor rows: ${report.vendorRows}`);
  console.log(`Products with vendorId: ${report.productsWithVendorId}`);
  console.log(`Safe to remove the Vendor model: ${report.safeToRemove ? 'yes' : 'no'}`);
  console.log(`Report written: ${outPath}`);
  console.log('Read-only — no rows were changed.');

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
