export const metadata = {
  title: 'Sales Floor',
  description: 'Showroom price and stock lookup',
  manifest: '/floor.webmanifest',
  robots: { index: false, follow: false },
  appleWebApp: {
    capable: true,
    title: 'Sales Floor',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    apple: '/floor-icon-180.png',
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#1c1916',
};

export default function FloorLayout({ children }) {
  return children;
}
