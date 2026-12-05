'use client';

import { mutate } from 'swr';

/**
 * After a purchasing or party write, every open list that would show that
 * change is asked to reload. Lists nobody has open are not fetched.
 *
 * One extra read after a write is cheaper than a job that runs all day.
 */
const LIVE_PREFIXES = [
  '/api/admin/purchasing/',
  '/api/admin/parties',
  '/api/admin/notifications',
];

export function refreshAdminData() {
  return mutate(
    (key) => typeof key === 'string' && LIVE_PREFIXES.some((prefix) => key.startsWith(prefix)),
    undefined,
    { revalidate: true }
  );
}
