/**
 * Mongo backup core — shared by `scripts/backupToMongo.mjs` (CLI / GitHub
 * Actions) and the admin Backups API.
 *
 * Plain ESM with no `@/` aliases or `server-only`, so plain Node can import it.
 *
 * Model: one backup = one database on the backup cluster named
 * `<prefix>-YYYY-MM-DD`. A `_backup_meta` document is written last, so a
 * database without it is an unfinished copy and is never counted as a backup.
 */

import { MongoClient } from 'mongodb';

export const BACKUP_DEFAULTS = Object.freeze({
  prefix: 'regal-backup',
  keep: 2,
  retainDays: 30,
  timeZone: 'Asia/Kolkata',
});

export const META_COLLECTION = '_backup_meta';

/**
 * Compress traffic between this process and each cluster. Product documents
 * are mostly text, so this cuts transfer time a lot on a slow connection.
 * zlib is built into Node, so no extra package is needed.
 */
const CLIENT_OPTIONS = Object.freeze({ compressors: ['zlib'] });

function mongoClient(uri, extra = {}) {
  return new MongoClient(uri, { ...CLIENT_OPTIONS, ...extra });
}
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

function positiveInt(value, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : fallback;
}

/** Resolve backup settings from env vars, with optional overrides. */
export function getBackupConfig(env = process.env, overrides = {}) {
  return {
    sourceUri: overrides.sourceUri || env.MONGODB_URI || '',
    targetUri: overrides.targetUri || env.BACKUP_MONGODB_URI || '',
    sourceDb: overrides.sourceDb || env.BACKUP_SOURCE_DB || null,
    prefix: overrides.prefix || env.BACKUP_PREFIX || BACKUP_DEFAULTS.prefix,
    keep: positiveInt(overrides.keep ?? env.BACKUP_KEEP, BACKUP_DEFAULTS.keep),
    retainDays: positiveInt(overrides.retainDays ?? env.BACKUP_RETAIN_DAYS, BACKUP_DEFAULTS.retainDays),
    timeZone: overrides.timeZone || env.BACKUP_TIMEZONE || BACKUP_DEFAULTS.timeZone,
  };
}

/** Host only — never expose credentials or the full URI. */
export function uriHost(uri) {
  try {
    const normalized = String(uri).replace('mongodb+srv://', 'https://').replace('mongodb://', 'http://');
    return new URL(normalized).host;
  } catch {
    return '';
  }
}

/* ------------------------------------------------------------------ */
/* Dates (backup names use a calendar date in a fixed time zone)       */
/* ------------------------------------------------------------------ */

export function dateStamp(date = new Date(), timeZone = BACKUP_DEFAULTS.timeZone) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function addDays(stamp, days) {
  const match = DATE_RE.exec(stamp);
  if (!match) return null;
  const t = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days);
  return new Date(t).toISOString().slice(0, 10);
}

export function backupNamePattern(prefix) {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}-(\\d{4}-\\d{2}-\\d{2})$`);
}

/* ------------------------------------------------------------------ */
/* Reading backups                                                     */
/* ------------------------------------------------------------------ */

/**
 * All backup databases on the target, newest first.
 * `complete` is false for a copy that never finished.
 */
export async function listBackups(targetClient, prefix) {
  const pattern = backupNamePattern(prefix);
  const { databases } = await targetClient.db().admin().listDatabases();
  const out = [];
  for (const db of databases) {
    const match = pattern.exec(db.name);
    if (!match) continue;
    const meta = await targetClient
      .db(db.name)
      .collection(META_COLLECTION)
      .findOne({ complete: true });
    const collections = Array.isArray(meta?.collections) ? meta.collections : [];
    out.push({
      name: db.name,
      date: match[1],
      complete: Boolean(meta),
      sizeOnDisk: db.sizeOnDisk || 0,
      startedAt: meta?.startedAt || null,
      finishedAt: meta?.finishedAt || null,
      durationMs: meta?.durationMs ?? null,
      trigger: meta?.trigger || null,
      sourceDatabase: meta?.sourceDatabase || null,
      collections,
      collectionCount: collections.length || (typeof meta?.collections === 'number' ? meta.collections : 0),
      totalDocs: meta?.totalDocs ?? collections.reduce((sum, c) => sum + (c.count || 0), 0),
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/* ------------------------------------------------------------------ */
/* Retention                                                           */
/* ------------------------------------------------------------------ */

/**
 * Which backups should be dropped.
 * - Unfinished copies are always dropped.
 * - Of finished copies, keep the newest `keep` that are inside `retainDays`.
 */
export function planRetention(backups, { keep, retainDays, today }) {
  const cutoff = addDays(today, -retainDays);
  const complete = backups
    .filter((b) => b.complete)
    .sort((a, b) => b.date.localeCompare(a.date));
  const inWindow = complete.filter((b) => b.date >= cutoff);
  const kept = new Set(inWindow.slice(0, Math.max(0, keep)).map((b) => b.name));
  return [...backups.filter((b) => !b.complete), ...complete.filter((b) => !kept.has(b.name))];
}

async function dropBackupDbs(target, drops, log) {
  for (const item of drops) {
    log(`Dropping ${item.name}`);
    await target.db(item.name).dropDatabase();
  }
}

/* ------------------------------------------------------------------ */
/* Copy                                                                */
/* ------------------------------------------------------------------ */

async function copyCollection(src, dst) {
  let copied = 0;
  let batch = [];
  const flush = async () => {
    if (!batch.length) return;
    await dst.insertMany(batch, { ordered: false });
    copied += batch.length;
    batch = [];
  };
  for await (const doc of src.find({}).batchSize(500)) {
    batch.push(doc);
    if (batch.length >= 500) await flush();
  }
  await flush();

  const indexes = await src.listIndexes().toArray();
  const specs = indexes
    .filter((index) => index.name !== '_id_')
    .map((index) => {
      const spec = { key: index.key, name: index.name };
      for (const key of ['unique', 'sparse', 'expireAfterSeconds', 'partialFilterExpression']) {
        if (index[key] != null) spec[key] = index[key];
      }
      return spec;
    });
  if (specs.length) {
    try {
      await dst.createIndexes(specs);
    } catch {
      /* indexes are a convenience on a backup; the data is what matters */
    }
  }
  return copied;
}

function assertConfigured(config) {
  if (!config.sourceUri || !config.targetUri) {
    throw new Error('MONGODB_URI and BACKUP_MONGODB_URI must both be set.');
  }
  if (config.sourceUri === config.targetUri) {
    throw new Error('Source and backup URIs are identical. Point BACKUP_MONGODB_URI at a different cluster.');
  }
}

/**
 * Copy the live database into `<prefix>-<today>` and prune old backups.
 * `dryRun` reports what would happen without writing anything.
 */
export async function runBackup(config, { dryRun = false, trigger = 'manual', log = () => {} } = {}) {
  assertConfigured(config);
  const startedAt = new Date();
  const today = dateStamp(startedAt, config.timeZone);
  const backupName = `${config.prefix}-${today}`;

  const source = mongoClient(config.sourceUri);
  const target = mongoClient(config.targetUri);
  try {
    await source.connect();
    await target.connect();
    const sourceDb = source.db(config.sourceDb || undefined);
    const sourceName = sourceDb.databaseName;
    if (backupNamePattern(config.prefix).test(sourceName)) {
      throw new Error(`Refusing to back up a database that already looks like a backup: ${sourceName}`);
    }

    log(`Source: ${uriHost(config.sourceUri)} / ${sourceName}`);
    log(`Target: ${uriHost(config.targetUri)} / ${backupName}`);

    const listed = await sourceDb.listCollections({}, { nameOnly: false }).toArray();
    const names = listed
      .filter((entry) => entry.type !== 'view' && !entry.name.startsWith('system.'))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));

    const existing = await listBackups(target, config.prefix);
    const todayExists = existing.some((b) => b.name === backupName);

    if (dryRun) {
      const withoutToday = existing.filter((b) => b.name !== backupName);
      const preDrops = planRetention(withoutToday, {
        keep: Math.max(config.keep - 1, 0),
        retainDays: config.retainDays,
        today,
      });
      const planned = withoutToday.filter((b) => !preDrops.some((d) => d.name === b.name));
      planned.push({ name: backupName, date: today, complete: true });
      const drops = [
        ...preDrops,
        ...planRetention(planned, { keep: config.keep, retainDays: config.retainDays, today }),
      ];
      log(`Would copy ${names.length} collections into ${backupName}.`);
      log(drops.length ? `Would drop: ${drops.map((d) => d.name).join(', ')}` : 'Would not drop any backups.');
      return { dryRun: true, backupName, collections: names.length, dropped: drops.map((d) => d.name) };
    }

    const targetDb = target.db(backupName);
    if (todayExists) {
      log(`Replacing existing ${backupName}`);
      await targetDb.dropDatabase();
    }

    // Free space before the new copy so the cluster never holds keep+1 databases.
    const preDrops = planRetention(
      (await listBackups(target, config.prefix)).filter((b) => b.name !== backupName),
      {
        keep: Math.max(config.keep - 1, 0),
        retainDays: config.retainDays,
        today,
      }
    );
    await dropBackupDbs(target, preDrops, log);

    const collections = [];
    try {
      for (const name of names) {
        const count = await copyCollection(sourceDb.collection(name), targetDb.collection(name));
        collections.push({ name, count });
        log(`${name}: ${count} docs`);
      }
    } catch (err) {
      await targetDb.dropDatabase().catch(() => {});
      throw err;
    }

    const finishedAt = new Date();
    const totalDocs = collections.reduce((sum, c) => sum + c.count, 0);
    await targetDb.collection(META_COLLECTION).insertOne({
      complete: true,
      startedAt,
      finishedAt,
      durationMs: finishedAt - startedAt,
      trigger,
      sourceDatabase: sourceName,
      collections,
      totalDocs,
    });

    const drops = planRetention(await listBackups(target, config.prefix), {
      keep: config.keep,
      retainDays: config.retainDays,
      today,
    });
    await dropBackupDbs(target, drops, log);
    log('Backup finished.');
    return {
      dryRun: false,
      backupName,
      collections: collections.length,
      totalDocs,
      durationMs: finishedAt - startedAt,
      dropped: [...preDrops, ...drops].map((d) => d.name),
    };
  } finally {
    await source.close().catch(() => {});
    await target.close().catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* Delete / verify                                                     */
/* ------------------------------------------------------------------ */

export async function deleteBackup(config, name) {
  if (!config.targetUri) throw new Error('BACKUP_MONGODB_URI is not set.');
  if (!backupNamePattern(config.prefix).test(String(name))) {
    throw new Error('Not a backup database name.');
  }
  const target = mongoClient(config.targetUri);
  try {
    await target.connect();
    await target.db(name).dropDatabase();
  } finally {
    await target.close().catch(() => {});
  }
}

/**
 * Two separate questions:
 *  - integrity: do the stored copies still have the counts recorded when the backup finished?
 *  - drift: how much has the live database changed since?
 */
export async function verifyBackup(config, name) {
  assertConfigured(config);
  if (!backupNamePattern(config.prefix).test(String(name))) {
    throw new Error('Not a backup database name.');
  }
  const source = mongoClient(config.sourceUri);
  const target = mongoClient(config.targetUri);
  try {
    await source.connect();
    await target.connect();
    const backupDb = target.db(name);
    const liveDb = source.db(config.sourceDb || undefined);

    const meta = await backupDb.collection(META_COLLECTION).findOne({ complete: true });
    if (!meta) throw new Error('This backup is unfinished and cannot be verified.');

    const recorded = new Map((Array.isArray(meta.collections) ? meta.collections : []).map((c) => [c.name, c.count]));
    const backupNames = (await backupDb.listCollections().toArray())
      .map((c) => c.name)
      .filter((n) => n !== META_COLLECTION && !n.startsWith('system.'));
    const liveNames = new Set(
      (await liveDb.listCollections().toArray()).filter((c) => !c.name.startsWith('system.')).map((c) => c.name)
    );
    const all = [...new Set([...backupNames, ...recorded.keys(), ...liveNames])].sort((a, b) => a.localeCompare(b));

    const rows = [];
    for (const n of all) {
      const inBackup = backupNames.includes(n);
      const backupCount = inBackup ? await backupDb.collection(n).countDocuments() : 0;
      const liveCount = liveNames.has(n) ? await liveDb.collection(n).countDocuments() : 0;
      const recordedCount = recorded.has(n) ? recorded.get(n) : null;
      rows.push({
        name: n,
        backup: backupCount,
        live: liveCount,
        recorded: recordedCount,
        intact: recordedCount == null ? inBackup : recordedCount === backupCount,
        drift: liveCount - backupCount,
      });
    }

    return {
      name,
      verifiedAt: new Date(),
      integrityOk: rows.every((r) => r.intact),
      collections: rows,
      totals: {
        backup: rows.reduce((s, r) => s + r.backup, 0),
        live: rows.reduce((s, r) => s + r.live, 0),
      },
    };
  } finally {
    await source.close().catch(() => {});
    await target.close().catch(() => {});
  }
}

/** Open a client to the backup cluster (callers close it). */
export async function connectTarget(config) {
  if (!config.targetUri) throw new Error('BACKUP_MONGODB_URI is not set.');
  const client = mongoClient(config.targetUri, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  return client;
}
