import 'server-only';

import mongoose from 'mongoose';
import User from '@/lib/server/models/User';
import Notification from '@/lib/models/Notification';
import { hasPermission, ROLE_PERMISSIONS } from '@/lib/shared/permissions';

/**
 * Notification Service
 *
 * Writes an inbox row for each person who should see an event. It does not
 * decide purchasing rules. Callers choose the permission, the text, and a
 * dedupe key. A repeat with the same key for the same person is ignored.
 *
 * Failures are swallowed by notifyPermission so a missed notice cannot roll
 * back an order or a receipt.
 */

const MAX_RECIPIENTS = 200;

export function rolesWithPermission(permission) {
  return Object.keys(ROLE_PERMISSIONS).filter((role) => hasPermission(role, permission));
}

export async function userIdsWithPermission(permission) {
  const roles = rolesWithPermission(permission);
  if (!roles.length) return [];
  const users = await User.find({ role: { $in: roles }, isActive: true })
    .select('_id')
    .limit(MAX_RECIPIENTS)
    .lean();
  return users.map((user) => user._id);
}

/**
 * Insert one notice per user. Returns how many were new.
 * The unique key is (user, dedupeKey), so a second run does not duplicate.
 */
export async function notifyUsers(userIds, { type, title, body = '', link = '', dedupeKey }) {
  const ids = [];
  const seen = new Set();
  for (const id of userIds || []) {
    const key = String(id);
    if (!mongoose.isValidObjectId(key) || seen.has(key)) continue;
    seen.add(key);
    ids.push(new mongoose.Types.ObjectId(key));
  }
  if (!ids.length || !dedupeKey || !title) return 0;

  const result = await Notification.bulkWrite(
    ids.map((userId) => ({
      updateOne: {
        filter: { userId, dedupeKey },
        update: {
          $setOnInsert: {
            userId,
            type,
            title,
            body,
            link,
            dedupeKey,
            readAt: null,
          },
        },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  return result.upsertedCount || 0;
}

export async function notifyPermission({ permission, type, title, body, link, dedupeKey }) {
  try {
    const userIds = await userIdsWithPermission(permission);
    return await notifyUsers(userIds, { type, title, body, link, dedupeKey });
  } catch (error) {
    console.error('Notification failed', { type, dedupeKey, message: error?.message });
    return 0;
  }
}

export async function listNotifications(userId, { page = 1, limit = 20 } = {}) {
  if (!mongoose.isValidObjectId(userId)) return { rows: [], total: 0, unread: 0 };
  const filter = { userId };
  const [rows, total, unread] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('type title body link readAt createdAt')
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId, readAt: null }),
  ]);
  return { rows, total, unread };
}

export async function markNotificationRead(userId, id) {
  if (!mongoose.isValidObjectId(userId)) return null;
  const row = await Notification.findOneAndUpdate(
    { _id: id, userId, readAt: null },
    { $set: { readAt: new Date() } },
    { new: true }
  ).lean();
  if (row) return row;
  return Notification.findOne({ _id: id, userId }).select('type title body link readAt createdAt').lean();
}

export async function markAllNotificationsRead(userId) {
  if (!mongoose.isValidObjectId(userId)) return 0;
  const result = await Notification.updateMany(
    { userId, readAt: null },
    { $set: { readAt: new Date() } }
  );
  return result.modifiedCount || 0;
}
