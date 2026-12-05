/**
 * SWR Configuration for admin — cookie auth.
 */

'use client';

import { SWRConfig } from 'swr';
import { adminJson } from '@/lib/client/adminFetch';

const fetcher = async (url) => adminJson(url);

export const swrConfig = {
  fetcher,
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  revalidateIfStale: false,
  dedupingInterval: 5000,
  errorRetryCount: 2,
  errorRetryInterval: 10000,
  onError: (error, key) => {
    console.error('SWR Error:', error, 'Key:', key);
  },
};

/**
 * Admin screens only. The public shop stays on the quiet defaults above.
 *
 * A tab you come back to, or a list you open after a change, loads again.
 * Hidden tabs do not poll. Search boxes do not get an interval.
 */
export const adminLiveConfig = {
  revalidateOnFocus: true,
  revalidateOnReconnect: true,
  revalidateIfStale: true,
  dedupingInterval: 2000,
  focusThrottleInterval: 5000,
};

/** A list that stays on screen. Keeps the last rows while the next page loads. */
export const liveList = {
  refreshInterval: 20000,
  keepPreviousData: true,
};

/** One record. No previous-row hold, so opening another order does not flash the last one. */
export const liveRecord = {
  refreshInterval: 20000,
};

export function SWRProvider({ children }) {
  return <SWRConfig value={swrConfig}>{children}</SWRConfig>;
}
