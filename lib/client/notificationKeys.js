/**
 * SWR keys for the Super Admin task list. The sidebar badge and the
 * Notifications page share the summary key, so deciding an order on the page
 * updates the badge at once instead of waiting for the next poll.
 */
export const TASKS_SUMMARY_KEY = '/api/admin/notifications/tasks?summary=1';
export const TASKS_KEY = '/api/admin/notifications/tasks';
