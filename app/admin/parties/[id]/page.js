'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import { liveRecord } from '@/lib/hooks/useSWRConfig';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  Building2,
  Calendar,
  CreditCard,
  Globe,
  Mail,
  MapPin,
  Package,
  Pencil,
  Phone,
  Plus,
  Receipt,
  Star,
  Trash2,
} from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import PartyForm from '@/components/admin/purchasing/PartyForm';
import PartyDialog from '@/components/admin/purchasing/PartyDialog';
import PartyProductPanel from '@/components/admin/purchasing/PartyProductPanel';
import PartyHistory from '@/components/admin/purchasing/PartyHistory';
import PartyPriceHistory from '@/components/admin/purchasing/PartyPriceHistory';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { formatDay } from '@/components/admin/purchasing/format';
import { formatPaise } from '@/lib/shared/formatMoney';

const fetcher = (url) => adminJson(url);

/**
 * Party profile
 *
 * Overview holds the business details. Products lists the items this party is
 * marked as dealing in. Purchases and price history list approved orders only.
 */
const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'products', label: 'Products' },
  { value: 'purchases', label: 'Purchases' },
  { value: 'prices', label: 'Price history' },
];

export default function PartyDetailPage({ params }) {
  const { id } = params;
  const router = useRouter();
  const { canReadParties, canWriteParties, canDeleteParties, canReadOrders, canReadRates } = usePurchasingAccess();

  const [tab, setTab] = useState('overview');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [linkPanel, setLinkPanel] = useState(null);

  const partyUrl = canReadParties ? `/api/admin/parties/${id}` : null;
  const linksUrl = canReadParties ? `/api/admin/parties/${id}/products` : null;

  const { data, error, mutate } = useSWR(partyUrl, fetcher, liveRecord);
  const { data: linksData, mutate: mutateLinks } = useSWR(linksUrl, fetcher, liveRecord);

  const party = data?.data;
  const links = linksData?.data || [];

  async function handleSave(payload) {
    setSaving(true);
    try {
      const res = await adminJson(`/api/admin/parties/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await mutate({ success: true, data: res.data }, { revalidate: false });
      refreshAdminData();
      toast.success('Party saved');
      setEditing(false);
    } catch (err) {
      toast.error(err.message || 'Could not save the party');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteParty() {
    const message = `Permanently delete ${party.name} (${party.code}) and its catalog items? This cannot be undone.`;
    if (!window.confirm(message)) return;
    setDeleting(true);
    try {
      await adminJson(`/api/admin/parties/${id}`, { method: 'DELETE' });
      toast.success(`Party ${party.code} deleted`);
      refreshAdminData();
      router.push('/admin/parties');
    } catch (err) {
      // A party with orders or receipts is refused by the server with the reason.
      toast.error(err.message || 'Could not delete the party');
      setDeleting(false);
    }
  }

  async function handleRemoveLink(link) {
    if (!window.confirm(`Remove ${link.productTitle} from this party? Past orders are not affected.`)) return;
    try {
      await adminJson(`/api/admin/parties/${id}/products/${link.id}`, { method: 'DELETE' });
      toast.success('Item removed');
      refreshAdminData();
      mutateLinks();
    } catch (err) {
      toast.error(err.message || 'Could not remove the item');
    }
  }

  if (!canReadParties) {
    return <p className="text-sm text-gray-600">You do not have access to parties.</p>;
  }

  if (error) {
    return (
      <div className="space-y-3">
        <Link href="/admin/parties" className="text-sm text-gray-600 hover:text-gray-900">
          ← Parties
        </Link>
        <p className="text-sm text-red-600">{error.message || 'Could not load this party.'}</p>
      </div>
    );
  }

  if (!party) {
    return <p className="text-sm text-gray-500">Loading…</p>;
  }

  return (
    <div className="space-y-5">
      <div>
        <Link href="/admin/parties" className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
          <ArrowLeft size={14} /> Parties
        </Link>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gray-900 text-lg font-semibold text-white"
          >
            {party.name
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((word) => word[0])
              .join('')
              .toUpperCase()}
          </div>
          <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-gray-900">{party.name}</h1>
            <span className="rounded-md bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-600">{party.code}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                party.isActive ? 'bg-green-100 text-green-900' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {party.isActive ? 'Active' : 'Inactive'}
            </span>
            {party.isSupplier ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                Supplier
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-gray-500">
            {party.legalName && party.legalName !== party.name ? `${party.legalName} · ` : ''}
            {party.gstin ? `GSTIN ${party.gstin}` : 'Not GST registered'}
            {party.lastOrderedAt ? ` · Last order ${formatDay(party.lastOrderedAt)}` : ''}
          </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canDeleteParties ? (
            <button
              type="button"
              onClick={handleDeleteParty}
              disabled={deleting}
              className="inline-flex items-center gap-2 rounded-md border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 size={14} /> {deleting ? 'Deleting…' : 'Delete'}
            </button>
          ) : null}
          {canWriteParties && tab === 'overview' && !editing ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Pencil size={14} /> Edit
            </button>
          ) : null}
        </div>
      </div>

      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-6" aria-label="Party sections">
          {TABS.filter((item) => canReadOrders || (item.value !== 'purchases' && item.value !== 'prices')).map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => {
                setTab(item.value);
                setEditing(false);
              }}
              aria-current={tab === item.value ? 'page' : undefined}
              className={`border-b-2 pb-2.5 text-sm font-medium transition-colors ${
                tab === item.value
                  ? 'border-black text-gray-900'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              {item.label}
              {item.value === 'products' ? (
                <span className="ml-1.5 rounded-full bg-gray-100 px-1.5 text-[11px] tabular-nums text-gray-600">
                  {links.length}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
      </div>

      {tab === 'overview' ? <OverviewCards party={party} /> : null}

      {editing ? (
        <PartyDialog label="Edit party" onClose={() => setEditing(false)}>
          <PartyForm
            party={party}
            submitting={saving}
            submitLabel="Save changes"
            onSubmit={handleSave}
            onCancel={() => setEditing(false)}
          />
        </PartyDialog>
      ) : null}

      {tab === 'products' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-gray-500">
              Items this party deals in. Marking an item here lets buyers find this party first; it does not place an
              order. Last rate and date come from approved orders.
            </p>
            {canWriteParties ? (
              <button
                type="button"
                onClick={() => setLinkPanel({ link: null })}
                className="inline-flex shrink-0 items-center gap-2 rounded-md bg-black px-3.5 py-2 text-sm font-medium text-white hover:bg-gray-800"
              >
                <Plus size={15} /> Add item
              </button>
            ) : null}
          </div>

          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500">
                  <th className="px-4 py-2.5 font-semibold">Item</th>
                  <th className="px-4 py-2.5 font-semibold">Sold in</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Minimum</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Lead time</th>
                  {canReadRates ? <th className="px-4 py-2.5 text-right font-semibold">Last rate</th> : null}
                  <th className="px-4 py-2.5 font-semibold">Last ordered</th>
                  <th className="px-4 py-2.5 text-center font-semibold">Preferred</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {links.length === 0 ? (
                  <tr>
                    <td colSpan={canReadRates ? 8 : 7} className="px-4 py-8 text-center text-gray-500">
                      No items marked yet. Add the items this party supplies.
                    </td>
                  </tr>
                ) : null}
                {links.map((link) => (
                  <tr key={link.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-gray-200 bg-gray-50">
                          {link.productImage ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={link.productImage}
                              alt=""
                              width={40}
                              height={40}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-gray-300">
                              <Package size={16} aria-hidden="true" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900">{link.productTitle || 'Item removed'}</p>
                          <p className="font-mono text-[11px] text-gray-500">
                            {link.productSku || 'No SKU'}
                            {link.supplierItemCode ? ` · Their code ${link.supplierItemCode}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-gray-700">
                      {link.orderUnit}
                      {link.unitsPerOrderUnit > 1 ? (
                        <span className="ml-1.5 text-xs text-gray-500">
                          = {link.unitsPerOrderUnit} {link.stockUnit}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-gray-700">
                      {link.minOrderQty || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-gray-700">
                      {link.leadTimeDays ? `${link.leadTimeDays} days` : '—'}
                    </td>
                    {canReadRates ? (
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-gray-700">
                        {link.lastRatePaise == null ? '—' : `${formatPaise(link.lastRatePaise)} / ${link.lastRateUnit}`}
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                      {link.lastOrderedAt ? (
                        <>
                          {formatDay(link.lastOrderedAt)}
                          {link.lastPoNumber ? (
                            <span className="ml-1.5 font-mono text-[11px] text-gray-400">{link.lastPoNumber}</span>
                          ) : null}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {link.isPreferred ? <Star size={15} className="mx-auto fill-amber-400 text-amber-500" aria-label="Preferred" /> : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {canWriteParties ? (
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setLinkPanel({ link })}
                            className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                            aria-label="Edit item terms"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveLink(link)}
                            className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-red-600"
                            aria-label="Remove item"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'purchases' ? <PartyHistory partyId={id} canReadRates={canReadRates} /> : null}
      {tab === 'prices' ? <PartyPriceHistory partyId={id} canReadRates={canReadRates} /> : null}

      {linkPanel ? (
        <PartyProductPanel
          partyId={id}
          link={linkPanel.link}
          onClose={() => setLinkPanel(null)}
          onSaved={() => {
            setLinkPanel(null);
            mutateLinks();
          }}
        />
      ) : null}
    </div>
  );
}

const AVATAR_TONES = [
  'bg-emerald-200 text-emerald-900',
  'bg-amber-200 text-amber-900',
  'bg-sky-200 text-sky-900',
  'bg-rose-200 text-rose-900',
  'bg-indigo-200 text-indigo-900',
  'bg-teal-200 text-teal-900',
];

function avatarTone(seed) {
  let hash = 0;
  for (const ch of String(seed || '')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function InfoRow({ icon: Icon, label, children }) {
  return (
    <>
      <dt className="flex items-start gap-2.5 pt-0.5 font-medium text-gray-500">
        <Icon size={15} className="mt-0.5 shrink-0 text-gray-400" aria-hidden="true" />
        <span>{label}</span>
      </dt>
      <dd className="min-w-0 text-gray-900">{children}</dd>
    </>
  );
}

function OverviewCards({ party }) {
  const linkClass = 'text-teal-700 hover:underline';
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className="rounded-lg border border-gray-200 bg-white p-5">
        <h2 className="mb-4 text-xs font-semibold uppercase tracking-wide text-gray-400">Business</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
          <InfoRow icon={Building2} label="Legal name">
            {party.legalName || <span className="text-gray-400">—</span>}
          </InfoRow>
          <InfoRow icon={Receipt} label="GSTIN">
            <span className="font-mono">{party.gstin || <span className="font-sans text-gray-400">—</span>}</span>
          </InfoRow>
          <InfoRow icon={CreditCard} label="PAN">
            <span className="font-mono">{party.pan || <span className="font-sans text-gray-400">—</span>}</span>
          </InfoRow>
          <InfoRow icon={MapPin} label="Address">
            {party.addresses.length === 0 ? (
              <span className="text-gray-400">—</span>
            ) : (
              <div className="space-y-2.5">
                {party.addresses.map((a) => {
                  const locality = [[a.city, a.state].filter(Boolean).join(', '), a.pincode].filter(Boolean).join(' ');
                  return (
                    <div key={a.id} className="leading-snug">
                      {a.label ? <p className="text-xs font-medium text-gray-500">{a.label}</p> : null}
                      {a.line ? <p>{a.line}</p> : null}
                      {locality ? <p className="text-gray-600">{locality}</p> : null}
                      {!a.line && !locality ? <span className="text-gray-400">—</span> : null}
                    </div>
                  );
                })}
              </div>
            )}
          </InfoRow>
          <InfoRow icon={Phone} label="Phone">
            {party.phone ? (
              <a href={`tel:${party.phone}`} className={`tabular-nums ${linkClass}`}>
                {party.phone}
              </a>
            ) : (
              <span className="text-gray-400">—</span>
            )}
          </InfoRow>
          <InfoRow icon={Mail} label="Email">
            {party.email ? (
              <a href={`mailto:${party.email}`} className={`break-all ${linkClass}`}>
                {party.email}
              </a>
            ) : (
              <span className="text-gray-400">—</span>
            )}
          </InfoRow>
          <InfoRow icon={Globe} label="Website">
            {party.website ? (
              <a
                href={party.website}
                target="_blank"
                rel="noopener noreferrer"
                className={`break-all ${linkClass}`}
              >
                {party.website.replace(/^https?:\/\//i, '')}
              </a>
            ) : (
              <span className="text-gray-400">—</span>
            )}
          </InfoRow>
          <InfoRow icon={Calendar} label="Added">
            {formatDay(party.createdAt)}
            {party.createdBy ? <span className="text-gray-500"> by {party.createdBy}</span> : null}
          </InfoRow>
        </dl>
        {party.notes ? (
          <p className="mt-4 whitespace-pre-line border-t border-gray-100 pt-3 text-sm text-gray-700">{party.notes}</p>
        ) : null}
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-5">
        <h2 className="mb-3.5 text-xs font-semibold uppercase tracking-wide text-gray-400">Contacts</h2>
        {party.contacts.length === 0 ? (
          <p className="text-sm text-gray-500">No contact people added.</p>
        ) : (
          <ul className="space-y-[3px]">
            {party.contacts.map((c) => {
              const initial = String(c.name || '').trim().charAt(0).toUpperCase() || '?';
              const subline = [c.phone, c.email].filter(Boolean).join(' · ');
              return (
                <li
                  key={c.id}
                  className="flex items-center gap-3.5 rounded-[4px] bg-gray-100 px-3.5 py-3 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-gray-200/70"
                >
                  <div
                    aria-hidden="true"
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-medium ${avatarTone(c.name || c.id)}`}
                  >
                    {initial}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900">
                      {c.name || 'Unnamed'}
                      {c.title ? <span className="ml-2 text-xs font-normal text-gray-400">{c.title}</span> : null}
                    </p>
                    <p className="truncate tabular-nums text-xs text-gray-500">{subline || '—'}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {c.phone ? (
                      <a
                        href={`tel:${c.phone}`}
                        aria-label={`Call ${c.name || 'contact'}`}
                        className="rounded-full p-2 text-gray-600 transition-colors hover:bg-white hover:text-gray-900"
                      >
                        <Phone size={16} />
                      </a>
                    ) : null}
                    {c.email ? (
                      <a
                        href={`mailto:${c.email}`}
                        aria-label={`Email ${c.name || 'contact'}`}
                        className="rounded-full p-2 text-gray-600 transition-colors hover:bg-white hover:text-gray-900"
                      >
                        <Mail size={16} />
                      </a>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
