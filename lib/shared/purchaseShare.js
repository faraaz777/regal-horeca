/**
 * Text a buyer sends to a supplier on WhatsApp.
 *
 * Rates are included only when the caller already knows the viewer may see
 * them. This file does not check permissions.
 */

import { formatPaise } from './formatMoney.js';

/**
 * Indian mobiles are stored as 10 digits. Prefix 91 so wa.me opens the chat
 * instead of a search. Numbers that already include a country code are left
 * as digits.
 */
export function whatsAppPhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

export function purchaseOrderShareText(order, { includeRates = false } = {}) {
  const lines = (order.lines || []).map((line) => {
    const qty = `${line.orderQty} ${line.orderUnit}`;
    const name = line.productTitle || 'Item';
    if (!includeRates || line.ratePerOrderUnitPaise == null) return `${name} — ${qty}`;
    return `${name} — ${qty} @ ${formatPaise(line.ratePerOrderUnitPaise)}`;
  });

  const header = [`Purchase order ${order.poNumber || ''}`.trim()];
  if (order.partyName) header.push(order.partyName);

  const parts = [...header, '', ...lines];
  if (includeRates && order.totalPaise != null) {
    parts.push('', `Total ${formatPaise(order.totalPaise)}`);
  }
  return parts.join('\n');
}

export function whatsAppUrl(phone, text) {
  const digits = whatsAppPhone(phone);
  const base = digits ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}
