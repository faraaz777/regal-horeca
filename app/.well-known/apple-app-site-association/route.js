import { NextResponse } from 'next/server';

/**
 * iOS Universal Links.
 * Set APPLE_TEAM_ID when App Store / Apple Developer signing is available.
 */
const TEAM_ID = process.env.APPLE_TEAM_ID || 'TEAMID';
const BUNDLE_ID = 'com.regalhoreca.scanner';

export async function GET() {
  const body = {
    applinks: {
      apps: [],
      details: [
        {
          appID: `${TEAM_ID}.${BUNDLE_ID}`,
          paths: ['/list/*'],
        },
      ],
    },
  };

  return new NextResponse(JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
