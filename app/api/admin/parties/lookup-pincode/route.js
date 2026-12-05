import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';

/**
 * GET /api/admin/parties/lookup-pincode?pincode=500065
 *
 * Returns the city (district) and state for an Indian pincode so the party
 * form can fill them in.
 *
 * This runs on the server because the site's Content-Security-Policy only
 * lets the browser call its own origin. The lookup is a convenience: when
 * India Post is slow or down it answers with no match and the user types
 * the values as before.
 *
 * Permissions:
 * purchasing:parties:write
 */
export const dynamic = 'force-dynamic';

const LOOKUP_TIMEOUT_MS = 4000;

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:parties:write' });
  if (auth.error) return auth.error;

  const pincode = new URL(request.url).searchParams.get('pincode') || '';
  if (!/^[1-9][0-9]{5}$/.test(pincode)) return apiError('Pincode must be 6 digits');

  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pincode}`, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      // A pincode's district and state do not change, so a day-long cache
      // keeps repeat lookups off the third-party service.
      next: { revalidate: 86400 },
    });
    if (!res.ok) return apiOk({ city: '', state: '' });

    const body = await res.json();
    const office = body?.[0]?.Status === 'Success' ? body[0].PostOffice?.[0] : null;
    return apiOk({ city: office?.District || '', state: office?.State || '' });
  } catch {
    return apiOk({ city: '', state: '' });
  }
}
