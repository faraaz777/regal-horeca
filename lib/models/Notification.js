/**
 * Notification
 *
 * One row per person. Purchasing does not keep a second activity log:
 * the audit log still records what happened, and this collection is only
 * the inbox.
 *
 * `dedupeKey` plus the user stops a daily job, or a double submit, from
 * writing the same notice again. Rows expire after 90 days.
 */

import mongoose from 'mongoose';
import { NOTIFICATION_TTL_SECONDS } from '@/lib/shared/purchasingConstants';

const NotificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    body: { type: String, trim: true, default: '' },
    link: { type: String, trim: true, default: '' },
    readAt: { type: Date, default: null },
    dedupeKey: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

NotificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true });
NotificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
NotificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: NOTIFICATION_TTL_SECONDS });

const Notification =
  mongoose.models.Notification || mongoose.model('Notification', NotificationSchema);

export default Notification;
