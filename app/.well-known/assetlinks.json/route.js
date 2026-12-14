import { NextResponse } from 'next/server';

/**
 * Android App Links verification.
 * SHA256 fingerprints: add release + preview keystore certs from EAS.
 * Placeholder empty fingerprints until filled from `eas credentials`.
 */
const PACKAGE_NAME = 'com.regalhoreca.scanner';

const SHA256_CERT_FINGERPRINTS = [
  // EAS / Play signing certs — replace after `eas credentials -p android`
  process.env.ANDROID_APP_LINK_SHA256 || '',
]
  .map((s) => String(s).trim())
  .filter(Boolean);

export async function GET() {
  const body = [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: PACKAGE_NAME,
        sha256_cert_fingerprints: SHA256_CERT_FINGERPRINTS.length
          ? SHA256_CERT_FINGERPRINTS
          : ['00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00'],
      },
    },
  ];

  return NextResponse.json(body, {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
