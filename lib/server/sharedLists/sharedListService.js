import 'server-only';

import crypto from 'crypto';
import SharedList from '@/lib/models/SharedList';

function makeShareId() {
  return crypto.randomBytes(6).toString('base64url');
}

function normalizeItems(items) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of items) {
    const productId = String(raw?.productId || '').trim();
    if (!productId || seen.has(productId)) continue;
    seen.add(productId);
    out.push({
      productId,
      title: String(raw?.title || '').trim(),
      sku: String(raw?.sku || '').trim(),
      barcode: String(raw?.barcode || '').trim(),
      heroImage: String(raw?.heroImage || '').trim(),
      mrp:
        raw?.mrp == null || Number.isNaN(Number(raw.mrp)) ? null : Number(raw.mrp),
    });
  }
  return out;
}

export function publicSharedListUrl(shareId, origin = 'https://www.regalhoreca.com') {
  const base = String(origin || 'https://www.regalhoreca.com').replace(/\/$/, '');
  return `${base}/list/${shareId}`;
}

export function presentSharedList(doc, origin) {
  if (!doc) return null;
  const shareId = doc.shareId;
  return {
    shareId,
    title: doc.title || '',
    description: doc.description || '',
    coverUrl: doc.coverUrl || '',
    items: doc.items || [],
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    url: publicSharedListUrl(shareId, origin),
  };
}

export async function createSharedList({ title, description, coverUrl, items, userId, origin }) {
  const trimmed = String(title || '').trim();
  if (!trimmed) throw new Error('Title is required');
  const normalized = normalizeItems(items);
  if (!normalized.length) throw new Error('At least one product is required');

  let shareId = makeShareId();
  for (let i = 0; i < 5; i++) {
    const exists = await SharedList.exists({ shareId });
    if (!exists) break;
    shareId = makeShareId();
  }

  const cover =
    String(coverUrl || '').trim() ||
    normalized.find((item) => item.heroImage)?.heroImage ||
    '';

  const doc = await SharedList.create({
    shareId,
    title: trimmed,
    description: String(description || '').trim(),
    coverUrl: cover,
    items: normalized,
    createdBy: userId || null,
  });

  return presentSharedList(doc, origin);
}

export async function updateSharedList(shareId, { title, description, coverUrl, items, userId, origin }) {
  const doc = await SharedList.findOne({ shareId: String(shareId || '').trim() });
  if (!doc) throw new Error('Shared list not found');
  if (userId && doc.createdBy && String(doc.createdBy) !== String(userId)) {
    throw new Error('Forbidden');
  }

  const trimmed = String(title || doc.title || '').trim();
  if (!trimmed) throw new Error('Title is required');
  const normalized = normalizeItems(items);
  if (!normalized.length) throw new Error('At least one product is required');

  doc.title = trimmed;
  doc.description = String(description ?? doc.description ?? '').trim();
  doc.coverUrl =
    String(coverUrl || '').trim() ||
    normalized.find((item) => item.heroImage)?.heroImage ||
    doc.coverUrl ||
    '';
  doc.items = normalized;
  await doc.save();
  return presentSharedList(doc, origin);
}

export async function getSharedListByShareId(shareId, origin) {
  const doc = await SharedList.findOne({ shareId: String(shareId || '').trim() }).lean();
  return presentSharedList(doc, origin);
}
