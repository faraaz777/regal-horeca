/**
 * Copy the live database onto another MongoDB as a dated backup database,
 * then keep only the newest backups.
 *
 * Retention (prune before the copy, then again after it finishes):
 *   - drop any backup older than --retain-days (default 30)
 *   - keep at most --keep finished backups (default 2)
 *
 * Each run writes one database named `<prefix>-YYYY-MM-DD`. Running again the
 * same day replaces that day's copy. The logic lives in
 * lib/server/backup/backupCore.mjs and is shared with the admin Backups page.
 *
 * Reads MONGODB_URI (source) and BACKUP_MONGODB_URI (target) from .env.local.
 *
 * Usage:
 *   node scripts/backupToMongo.mjs
 *   node scripts/backupToMongo.mjs --dry-run
 *   node scripts/backupToMongo.mjs --keep=2 --retain-days=30
 *   node scripts/backupToMongo.mjs --target-uri="mongodb+srv://..."
 *
 * Set BACKUP_TRIGGER=scheduled in CI so the admin page labels the run.
 */

import { existsSync, readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getBackupConfig, runBackup } from '../lib/server/backup/backupCore.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadEnvLocal() {
  const envPath = resolve(__dirname, '../.env.local');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

function parseArgs(argv) {
  const opts = { overrides: {}, dryRun: false };
  for (const arg of argv) {
    if (arg.startsWith('--source-uri=')) opts.overrides.sourceUri = arg.slice(13);
    else if (arg.startsWith('--target-uri=')) opts.overrides.targetUri = arg.slice(13);
    else if (arg.startsWith('--db=')) opts.overrides.sourceDb = arg.slice(5).trim() || null;
    else if (arg.startsWith('--prefix=')) opts.overrides.prefix = arg.slice(9).trim();
    else if (arg.startsWith('--keep=')) opts.overrides.keep = arg.slice(7);
    else if (arg.startsWith('--retain-days=')) opts.overrides.retainDays = arg.slice(14);
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
  }
  return opts;
}

loadEnvLocal();
const opts = parseArgs(process.argv.slice(2));

if (opts.help) {
  console.log(
    'Usage: node scripts/backupToMongo.mjs [--dry-run] [--keep=2] [--retain-days=30] [--prefix=regal-backup] [--db=NAME] [--source-uri=...] [--target-uri=...]'
  );
  process.exit(0);
}

const config = getBackupConfig(process.env, opts.overrides);
const trigger = process.env.BACKUP_TRIGGER === 'scheduled' ? 'scheduled' : 'manual';

try {
  console.log(`Keep ${config.keep} backups, drop anything older than ${config.retainDays} days.`);
  await runBackup(config, { dryRun: opts.dryRun, trigger, log: (line) => console.log(line) });
} catch (err) {
  console.error(`Backup failed: ${err.message}`);
  process.exit(1);
}
