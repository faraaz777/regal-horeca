import 'server-only';

import { NextResponse } from 'next/server';

/**
 * Response envelope for the purchasing and party APIs.
 *
 * AGENTS.md asks every API to return `{ success, data, meta }`. Errors keep
 * an `error` string because `adminJson` in lib/client/adminFetch.js reads
 * that key to show a toast; dropping it would blank every error message.
 *
 * Older admin routes return other shapes. They are left alone; only new
 * purchasing routes use this helper.
 */
export function apiOk(data, { status = 200, meta = null } = {}) {
  return NextResponse.json({ success: true, data, meta }, { status });
}

export function apiError(message, { status = 400, code = null, details = null } = {}) {
  const body = { success: false, error: message };
  if (code) body.code = code;
  if (details) body.details = details;
  return NextResponse.json(body, { status });
}

/**
 * Pagination meta. Limits are clamped by the caller (never trust the query)
 * and this function only reports them back.
 */
export function pageMeta({ page, limit, total }) {
  return { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) };
}
