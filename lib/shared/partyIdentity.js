/**
 * Party identity rules (safe for client and server).
 *
 * A party is a business entity. Its tax identifiers are checked here so the
 * same rule runs in the form and in the API.
 */

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/**
 * Strip spaces and uppercase. GSTINs are typed with spaces and lowercase often
 * enough that comparing raw strings would create duplicate parties.
 */
export function normalizeGstin(value) {
  return String(value || '').replace(/\s+/g, '').toUpperCase();
}

export function normalizePan(value) {
  return String(value || '').replace(/\s+/g, '').toUpperCase();
}

/**
 * Empty is allowed: many small suppliers have no GST registration. A value that
 * is present must match the 15-character GSTIN layout.
 */
export function isValidGstin(value) {
  const normalized = normalizeGstin(value);
  if (!normalized) return true;
  return normalized.length === 15 && GSTIN_PATTERN.test(normalized);
}

export function isValidPan(value) {
  const normalized = normalizePan(value);
  if (!normalized) return true;
  return PAN_PATTERN.test(normalized);
}

/**
 * GST state codes (the first two digits of a GSTIN). The registered state is
 * part of the number itself, so the form can fill it without any lookup
 * service. Names match what India Post returns for a pincode.
 */
const GST_STATE_NAMES = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

/**
 * Characters 3-12 of a GSTIN are the holder's PAN and the first two digits
 * are the state code. Returns nothing unless the GSTIN is complete and valid,
 * so half-typed input never fills a wrong PAN.
 */
export function deriveFromGstin(value) {
  const gstin = normalizeGstin(value);
  if (gstin.length !== 15 || !GSTIN_PATTERN.test(gstin)) return null;
  return { pan: gstin.slice(2, 12), state: GST_STATE_NAMES[gstin.slice(0, 2)] || '' };
}

/**
 * Staff paste "www.pistahouse.in" as often as a full URL. Storing a bare host
 * would render as a relative link, so a scheme is added when missing.
 */
export function normalizeWebsite(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function isValidWebsite(value) {
  const normalized = normalizeWebsite(value);
  if (!normalized) return true;
  try {
    const url = new URL(normalized);
    return url.hostname.includes('.');
  } catch {
    return false;
  }
}

/**
 * Text the party search box matches against. Built once on write so the list
 * query never joins contacts at read time.
 *
 * Lowercased and space-joined. Contacts are included so a buyer can find a
 * supplier by the person they usually talk to.
 */
export function buildPartySearchText({ code = '', name = '', legalName = '', gstin = '', contacts = [] }) {
  const parts = [
    code,
    name,
    legalName,
    normalizeGstin(gstin),
    ...contacts.flatMap((contact) => [contact?.name, contact?.phone, contact?.email]),
  ];
  return parts
    .map((part) => String(part || '').trim().toLowerCase())
    .filter(Boolean)
    .join(' ');
}
