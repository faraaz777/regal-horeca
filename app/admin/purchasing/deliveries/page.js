import { Suspense } from 'react';
import { DM_Mono, Manrope } from 'next/font/google';
import DeliveriesBoard from '@/components/admin/purchasing/deliveries/DeliveriesBoard';

export const dynamic = 'force-dynamic';

/**
 * Fonts load only on this route, with swap so text shows immediately in a
 * system face if the files are slow or fail. Weights are the ones the skin
 * actually uses — nothing extra.
 *
 * Fallback size adjustment is off. Next measures those metrics by downloading
 * Google font CSS at build time, and a missing response crashes the production
 * build (`Cannot read properties of null`). The faces still load; only the
 * size-adjust on the system fallback is skipped.
 */
const dlSans = Manrope({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-dl-sans',
  preload: true,
  fallback: ['system-ui', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
  adjustFontFallback: false,
});

const dlMono = DM_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  display: 'swap',
  variable: '--font-dl-mono',
  preload: true,
  fallback: ['ui-monospace', 'Cascadia Mono', 'Segoe UI Mono', 'Menlo', 'Consolas', 'monospace'],
  adjustFontFallback: false,
});

export default function DeliveriesPage() {
  return (
    <div className={`${dlSans.variable} ${dlMono.variable}`}>
      <Suspense fallback={<p className="text-sm text-gray-500">Loading…</p>}>
        <DeliveriesBoard />
      </Suspense>
    </div>
  );
}
