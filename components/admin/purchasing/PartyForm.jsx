'use client';

import { useState } from 'react';
import { Building2, Globe, Mail, MapPin, Phone, Plus, Receipt, Trash2, User } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import PartyCatalogPicker from '@/components/admin/purchasing/PartyCatalogPicker';
import {
  deriveFromGstin,
  isValidGstin,
  isValidPan,
  isValidWebsite,
  normalizeGstin,
  normalizePan,
  normalizeWebsite,
} from '@/lib/shared/partyIdentity';

const EMPTY_CONTACT = { name: '', title: '', phone: '', email: '' };
const EMPTY_ADDRESS = { label: '', line: '', city: '', state: '', pincode: '' };

/** Borderless field; the underline appears on hover and focus. */
const GHOST_FIELD =
  'border-b border-transparent bg-transparent px-0 py-1 text-sm text-gray-900 placeholder:text-gray-400 hover:border-gray-300 focus:border-black focus:outline-none';

/** Quiet line inside a grouped card, visible before the field is focused. */
const CARD_FIELD =
  'min-w-0 border-b border-gray-200 bg-transparent px-0 py-1 text-sm text-gray-900 placeholder:text-gray-400 focus:border-black focus:outline-none';

/** Borderless input for the card header. */
const GHOST_INPUT = `w-full min-w-0 ${GHOST_FIELD}`;

/**
 * Folder-style bookmark tab. Active tab overlaps the sheet’s top border by
 * 1px so the black fill covers the outline under the tab — one continuous
 * page (outline on top / left / right, open at the bottom). Do not pull the
 * panel up with -mt-px; that misaligned the top stroke into a stair-step.
 */
function SheetTab({ id, label, count, active, onSelect, follow = false }) {
  return (
    <button
      type="button"
      role="tab"
      id={`party-tab-${id}`}
      aria-selected={active}
      aria-controls={active ? `party-sheet-${id}` : undefined}
      onClick={() => onSelect(id)}
      className={`relative flex items-center gap-2 py-2 pr-6 text-xs font-semibold uppercase leading-none tracking-wide ${
        follow ? '-ml-3 pl-6' : 'pl-4'
      } ${
        active
          ? 'z-10 mb-[-1px] bg-gray-950 text-white'
          : 'z-0 bg-gray-100 text-gray-500 hover:bg-gray-200 hover:text-gray-800'
      }`}
      style={{
        clipPath: `polygon(${follow ? '16px' : '0'} 0, calc(100% - 16px) 0, 100% 100%, 0 100%)`,
      }}
    >
      {label}
      {count > 0 ? (
        <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums leading-none ${active ? 'bg-white/20' : 'bg-white text-gray-600'}`}>
          {count}
        </span>
      ) : null}
    </button>
  );
}

/** Active sheet: thin black outline on top / left / right, open at the bottom. */
const SHEET_PANEL =
  'relative z-0 space-y-2.5 rounded-tr-lg border-x border-t border-b-0 border-gray-950 bg-white p-4';

/**
 * Browser autofill is switched off on the business fields. It would offer the
 * logged-in user's own email, phone, and address, and one stray click would
 * save them as the supplier's.
 */
const NO_AUTOFILL = { autoComplete: 'off' };

function fromParty(party) {
  const addresses = (party?.addresses || []).map(({ label, line, city, state, pincode }) => ({
    label,
    line,
    city,
    state,
    pincode,
  }));
  return {
    name: party?.name || '',
    legalName: party?.legalName || '',
    gstin: party?.gstin || '',
    pan: party?.pan || '',
    phone: party?.phone || '',
    email: party?.email || '',
    website: party?.website || '',
    notes: party?.notes || '',
    isActive: party ? party.isActive !== false : true,
    contacts: (party?.contacts || []).map(({ name, title, phone, email }) => ({ name, title, phone, email })),
    /**
     * The form edits one address, the first. An empty row is kept so it has
     * inputs; it is dropped on save if left blank. Any further addresses a
     * party already has are not shown but stay in this list, so saving never
     * deletes them.
     */
    addresses: addresses.length ? addresses : [{ ...EMPTY_ADDRESS }],
  };
}

function hasText(row) {
  return Object.values(row).some((value) => String(value || '').trim());
}

/**
 * Blank contact or address rows are dropped before saving. A row with only a
 * label typed would otherwise save as an empty contact card.
 */
export function payloadFromPartyForm(form, { includeStatus = false } = {}) {
  const payload = {
    name: form.name.trim(),
    legalName: form.legalName.trim(),
    gstin: normalizeGstin(form.gstin),
    pan: normalizePan(form.pan),
    phone: form.phone.trim(),
    email: form.email.trim(),
    website: normalizeWebsite(form.website),
    notes: form.notes.trim(),
    contacts: form.contacts.filter(hasText).map((c) => ({
      name: c.name.trim(),
      title: c.title.trim(),
      phone: c.phone.trim(),
      email: c.email.trim(),
    })),
    addresses: form.addresses.filter(hasText).map((a) => ({
      label: a.label.trim(),
      line: a.line.trim(),
      city: a.city.trim(),
      state: a.state.trim(),
      pincode: a.pincode.trim(),
    })),
  };
  if (includeStatus) payload.isActive = form.isActive;
  return payload;
}

export function validatePartyForm(form) {
  if (!form.name.trim()) return 'Enter the business name.';
  if (!isValidGstin(form.gstin)) return 'GSTIN must be 15 characters in the GST format.';
  if (!isValidPan(form.pan)) return 'PAN must be 10 characters in the PAN format.';
  if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) return 'Enter a valid email address.';
  if (!isValidWebsite(form.website)) return 'Enter a valid website address.';
  return '';
}

function initialsOf(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  return words
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

/**
 * One form for creating and editing a party, laid out as a profile card. A
 * party is a business, so the card describes the company; people at the
 * company go under Contacts.
 *
 * Two entries are filled in for the user, both without any paid service:
 * - GSTIN: the PAN and state are part of the number.
 * - Pincode: city and state come from a server-side India Post lookup.
 * Neither overwrites something the user already typed.
 */
export default function PartyForm({ party = null, submitting = false, submitLabel = 'Save', onSubmit, onCancel }) {
  const [form, setForm] = useState(() => fromParty(party));
  const [error, setError] = useState('');
  /**
   * Catalog items are picked only while creating. After that the party's
   * Products tab owns the list, with its terms, so editing here would
   * duplicate it.
   */
  const [catalog, setCatalog] = useState([]);
  /**
   * Contacts and catalog sit in the right-hand sheet pane on wide screens.
   * Starting on Contacts keeps the pane populated; clicking an active tab
   * collapses it again on narrow screens.
   */
  const [sheet, setSheet] = useState('contacts');
  const selectSheet = (id) => setSheet((current) => (current === id ? null : id));

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const setRow = (listKey, index, key) => (event) =>
    setForm((prev) => {
      const rows = prev[listKey].map((row, i) => (i === index ? { ...row, [key]: event.target.value } : row));
      return { ...prev, [listKey]: rows };
    });

  const addRow = (listKey, empty) =>
    setForm((prev) => ({ ...prev, [listKey]: [...prev[listKey], { ...empty }] }));

  const removeRow = (listKey, index) =>
    setForm((prev) => ({ ...prev, [listKey]: prev[listKey].filter((_, i) => i !== index) }));

  function handleGstinChange(event) {
    const value = event.target.value.toUpperCase();
    setForm((prev) => {
      const derived = deriveFromGstin(value);
      const previous = deriveFromGstin(prev.gstin);
      const next = { ...prev, gstin: value };
      if (!derived) return next;

      // PAN is replaced only when empty or when it was the one derived from the
      // previous GSTIN, so a PAN the user typed on purpose is never overwritten.
      if (!prev.pan.trim() || prev.pan.trim().toUpperCase() === previous?.pan) next.pan = derived.pan;

      if (derived.state && !prev.addresses[0]?.state.trim()) {
        next.addresses = prev.addresses.map((row, i) => (i === 0 ? { ...row, state: derived.state } : row));
      }
      return next;
    });
  }

  async function lookupPincode(index, pincode) {
    try {
      const res = await adminJson(`/api/admin/parties/lookup-pincode?pincode=${pincode}`);
      const { city = '', state = '' } = res?.data || {};
      if (!city && !state) return;
      setForm((prev) => {
        const row = prev.addresses[index];
        // The user may have kept typing while the lookup ran.
        if (!row || row.pincode.trim() !== pincode) return prev;
        const filled = { ...row, city: row.city.trim() || city, state: row.state.trim() || state };
        return { ...prev, addresses: prev.addresses.map((r, i) => (i === index ? filled : r)) };
      });
    } catch {
      // Lookup is only a shortcut; the fields stay editable by hand.
    }
  }

  function handlePincodeChange(index) {
    return (event) => {
      const pincode = event.target.value.replace(/\D/g, '').slice(0, 6);
      setForm((prev) => ({
        ...prev,
        addresses: prev.addresses.map((row, i) => (i === index ? { ...row, pincode } : row)),
      }));
      if (pincode.length === 6) lookupPincode(index, pincode);
    };
  }

  function handleSubmit(event) {
    event.preventDefault();
    const message = validatePartyForm(form);
    setError(message);
    if (message) return;
    const payload = payloadFromPartyForm(form, { includeStatus: Boolean(party) });
    if (!party && catalog.length) payload.catalogProductIds = catalog.map((item) => item.id);
    onSubmit(payload);
  }

  const initials = initialsOf(form.name);
  const main = form.addresses[0] || EMPTY_ADDRESS;
  return (
    <form onSubmit={handleSubmit} className="party-form-body flex min-h-0 flex-1 flex-col">
      <div className="party-form-layout">
        <div className="party-form-pane flex flex-col">
          <div className="flex items-stretch gap-5 border-b border-gray-200 bg-gray-50 px-6 py-5 pr-10">
            <div
              aria-hidden="true"
              className="flex w-28 shrink-0 items-center justify-center rounded-xl bg-gray-900 text-3xl font-semibold text-white"
            >
              {initials || <Building2 size={40} />}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
          <input
            aria-label="Name"
            className="w-full border-b border-transparent bg-transparent px-0 py-0.5 text-2xl font-bold text-gray-900 placeholder:font-normal placeholder:text-gray-300 hover:border-gray-300 focus:border-black focus:outline-none"
            placeholder="Business name"
            value={form.name}
            onChange={set('name')}
            maxLength={160}
            autoFocus
            {...NO_AUTOFILL}
          />
          <input
            aria-label="Legal name"
            className={`${GHOST_INPUT} text-gray-500`}
            placeholder="Legal name, as on the GST certificate (optional)"
            value={form.legalName}
            onChange={set('legalName')}
            maxLength={200}
            {...NO_AUTOFILL}
          />
          <div className="space-y-0.5 pt-1.5">
            <div className="flex items-center gap-2.5">
              <Mail size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
              <input
                aria-label="Email"
                type="email"
                inputMode="email"
                className={GHOST_INPUT}
                placeholder="Email"
                value={form.email}
                onChange={set('email')}
                {...NO_AUTOFILL}
              />
            </div>
            <div className="flex items-center gap-2.5">
              <Phone size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
              <input
                aria-label="Phone"
                type="tel"
                inputMode="tel"
                className={GHOST_INPUT}
                placeholder="Phone"
                value={form.phone}
                onChange={set('phone')}
                {...NO_AUTOFILL}
              />
            </div>
            <div className="flex items-center gap-2.5">
              <Globe size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
              <input
                aria-label="Website"
                type="text"
                inputMode="url"
                className={GHOST_INPUT}
                placeholder="Website (www.example.com)"
                value={form.website}
                onChange={set('website')}
                {...NO_AUTOFILL}
              />
            </div>
          </div>
        </div>
          </div>

          <div className="space-y-5 px-6 py-5">
            <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400">Address</h3>
            {/*
              Written the way an Indian address is read: the street, then
              city, state, and the pincode last. The pincode stays a short
              field so it does not take a box as wide as the street.
            */}
            <div className="rounded-lg border border-gray-200 px-3 py-2 transition-shadow focus-within:border-gray-400 focus-within:ring-2 focus-within:ring-black/5">
              <div className="flex items-center gap-2.5">
                <MapPin size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
                <input
                  id="party-line"
                  aria-label="Street, area"
                  className={`w-full ${CARD_FIELD}`}
                  placeholder="Street, building, area"
                  value={main.line}
                  onChange={setRow('addresses', 0, 'line')}
                  maxLength={300}
                  {...NO_AUTOFILL}
                />
              </div>
              <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.35fr)_auto_5.25rem] items-baseline gap-x-2">
                <input
                  id="party-city"
                  aria-label="City"
                  className={CARD_FIELD}
                  placeholder="City"
                  value={main.city}
                  onChange={setRow('addresses', 0, 'city')}
                  {...NO_AUTOFILL}
                />
                <span className="text-gray-300" aria-hidden="true">·</span>
                <input
                  id="party-state"
                  aria-label="State"
                  className={CARD_FIELD}
                  placeholder="State"
                  value={main.state}
                  onChange={setRow('addresses', 0, 'state')}
                  {...NO_AUTOFILL}
                />
                <span className="text-gray-300" aria-hidden="true">·</span>
                <input
                  id="party-pincode"
                  aria-label="Pincode"
                  inputMode="numeric"
                  className={`${CARD_FIELD} tabular-nums`}
                  placeholder="Pincode"
                  value={main.pincode}
                  onChange={handlePincodeChange(0)}
                  {...NO_AUTOFILL}
                />
              </div>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400">Tax and notes</h3>
            {/*
              Same grouped card as the address. GSTIN is the source, so it
              leads and the PAN it fills sits beside it instead of in a
              second box.
            */}
            <div className="rounded-lg border border-gray-200 px-3 py-2 transition-shadow focus-within:border-gray-400 focus-within:ring-2 focus-within:ring-black/5">
              <div className="flex items-center gap-2.5">
                <Receipt size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
                <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1.5fr)_auto_minmax(0,1fr)] items-baseline gap-x-2">
                  <input
                    id="party-gstin"
                    aria-label="GSTIN"
                    className={`${CARD_FIELD} font-mono uppercase`}
                    value={form.gstin}
                    onChange={handleGstinChange}
                    placeholder="GSTIN"
                    maxLength={20}
                    {...NO_AUTOFILL}
                  />
                  <span className="text-gray-300" aria-hidden="true">·</span>
                  <input
                    id="party-pan"
                    aria-label="PAN"
                    className={`${CARD_FIELD} font-mono uppercase`}
                    value={form.pan}
                    onChange={set('pan')}
                    placeholder="PAN"
                    maxLength={10}
                    {...NO_AUTOFILL}
                  />
                </div>
              </div>
              <textarea
                id="party-notes"
                aria-label="Notes"
                rows={2}
                className={`mt-1 w-full resize-y ${CARD_FIELD}`}
                placeholder="Notes"
                value={form.notes}
                onChange={set('notes')}
                maxLength={2000}
              />
            </div>
            {party ? (
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(event) => setForm((prev) => ({ ...prev, isActive: event.target.checked }))}
                  className="h-4 w-4 rounded border-gray-300"
                />
                Active (uncheck to stop using this party for new orders)
              </label>
            ) : null}
          </section>
          </div>
        </div>

        <div className="party-form-pane party-form-sheets bg-gray-50/40 px-6 py-5">
          {/* One column, no gap — tab bottoms must sit flush on the sheet stroke. */}
          <div className="flex flex-col">
          <div role="tablist" aria-label="More about this party" className="relative z-10 flex items-end pr-8">
            <SheetTab
              id="contacts"
              label="Contacts"
              count={form.contacts.length}
              active={sheet === 'contacts'}
              onSelect={selectSheet}
            />
            {party ? null : (
              <SheetTab
                id="catalog"
                label="Catalog"
                count={catalog.length}
                active={sheet === 'catalog'}
                onSelect={selectSheet}
                follow
              />
            )}
          </div>

          {sheet === 'contacts' ? (
            <div
              role="tabpanel"
              id="party-sheet-contacts"
              aria-labelledby="party-tab-contacts"
              className={SHEET_PANEL}
            >
              {form.contacts.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-gray-200 px-4 py-7 text-center">
                  <User size={18} className="text-gray-300" aria-hidden="true" />
                  <p className="text-xs text-gray-500">No contact people yet.</p>
                  <button
                    type="button"
                    onClick={() => addRow('contacts', EMPTY_CONTACT)}
                    className="mt-1 inline-flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:border-gray-300 hover:bg-gray-50 hover:text-black"
                  >
                    <Plus size={13} /> Add contact
                  </button>
                </div>
              ) : (
                <>
                  {form.contacts.map((row, index) => (
                    <div
                      key={index}
                      className="rounded-lg border border-gray-200 px-3 py-2 transition-shadow focus-within:border-gray-400 focus-within:ring-2 focus-within:ring-black/5"
                    >
                      <div className="flex items-center gap-2">
                        <User size={14} className="shrink-0 text-gray-400" aria-hidden="true" />
                        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1.2fr)_auto_minmax(0,1fr)] items-baseline gap-x-2">
                          <input
                            aria-label="Contact name"
                            className={`${CARD_FIELD} font-medium`}
                            placeholder="Name"
                            value={row.name}
                            onChange={setRow('contacts', index, 'name')}
                            {...NO_AUTOFILL}
                          />
                          <span className="text-gray-300" aria-hidden="true">·</span>
                          <input
                            aria-label="Contact role"
                            className={CARD_FIELD}
                            placeholder="Role (e.g. Sales)"
                            value={row.title}
                            onChange={setRow('contacts', index, 'title')}
                            {...NO_AUTOFILL}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => removeRow('contacts', index)}
                          className="shrink-0 rounded-md p-1 text-gray-300 hover:bg-gray-100 hover:text-red-600"
                          aria-label="Remove contact"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <div className="mt-1 grid grid-cols-[minmax(0,0.9fr)_auto_minmax(0,1.3fr)] items-baseline gap-x-2 pl-[22px]">
                        <input
                          aria-label="Contact phone"
                          type="tel"
                          inputMode="tel"
                          className={CARD_FIELD}
                          placeholder="Phone"
                          value={row.phone}
                          onChange={setRow('contacts', index, 'phone')}
                          {...NO_AUTOFILL}
                        />
                        <span className="text-gray-300" aria-hidden="true">·</span>
                        <input
                          aria-label="Contact email"
                          type="email"
                          inputMode="email"
                          className={CARD_FIELD}
                          placeholder="Email"
                          value={row.email}
                          onChange={setRow('contacts', index, 'email')}
                          {...NO_AUTOFILL}
                        />
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => addRow('contacts', EMPTY_CONTACT)}
                    className="inline-flex items-center gap-1 pt-0.5 text-xs font-medium text-gray-500 hover:text-black"
                  >
                    <Plus size={13} /> Add another contact
                  </button>
                </>
              )}
            </div>
          ) : null}

          {sheet === 'catalog' && !party ? (
            <div
              role="tabpanel"
              id="party-sheet-catalog"
              aria-labelledby="party-tab-catalog"
              className={SHEET_PANEL}
            >
              <PartyCatalogPicker items={catalog} onChange={setCatalog} />
            </div>
          ) : null}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-gray-200 bg-white px-6 py-3">
        <p role="alert" className="text-sm text-red-600">{error}</p>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
          >
            {submitting ? 'Saving…' : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
