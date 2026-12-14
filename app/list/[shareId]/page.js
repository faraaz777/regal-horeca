import { connectToDatabase } from '@/lib/db/connect';
import { getSharedListByShareId } from '@/lib/server/sharedLists/sharedListService';

export const dynamic = 'force-dynamic';

function formatInr(amount) {
  if (amount == null || Number.isNaN(Number(amount))) return null;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: Number(amount) % 1 === 0 ? 0 : 2,
    }).format(Number(amount));
  } catch {
    return `₹${amount}`;
  }
}

export async function generateMetadata({ params }) {
  const { shareId } = await params;
  try {
    await connectToDatabase();
    const list = await getSharedListByShareId(shareId, 'https://www.regalhoreca.com');
    if (!list) {
      return { title: 'List not found · Regal' };
    }
    const count = list.items?.length || 0;
    const description =
      list.description?.trim() ||
      `${count} product${count === 1 ? '' : 's'} · shared via Regal Scanner`;
    const image =
      list.coverUrl ||
      list.items?.find((item) => item.heroImage)?.heroImage ||
      'https://www.regalhoreca.com/favicon.ico';
    const url = list.url || `https://www.regalhoreca.com/list/${shareId}`;

    return {
      title: list.title,
      description,
      openGraph: {
        title: list.title,
        description,
        url,
        type: 'website',
        images: [{ url: image }],
      },
      twitter: {
        card: 'summary_large_image',
        title: list.title,
        description,
        images: [image],
      },
    };
  } catch {
    return { title: 'Shared list · Regal' };
  }
}

export default async function SharedListPage({ params }) {
  const { shareId } = await params;
  await connectToDatabase();
  const list = await getSharedListByShareId(shareId, 'https://www.regalhoreca.com');

  if (!list) {
    return (
      <main style={styles.page}>
        <h1 style={styles.title}>List not found</h1>
        <p style={styles.muted}>This share link may have expired or been removed.</p>
      </main>
    );
  }

  const count = list.items?.length || 0;
  const blurb =
    list.description?.trim() ||
    `${count} product${count === 1 ? '' : 's'} · shared via Regal Scanner`;
  const deepLink = `regal-scanner://list/${shareId}`;

  return (
    <main style={styles.page}>
      {list.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={list.coverUrl} alt="" style={styles.cover} />
      ) : null}
      <h1 style={styles.title}>{list.title}</h1>
      <p style={styles.muted}>{blurb}</p>

      <div style={styles.actions}>
        <a href={deepLink} style={styles.primaryBtn}>
          Open in Regal Scanner
        </a>
        <p style={styles.hint}>
          If the app is installed, this opens the list. Otherwise scroll the products below.
        </p>
      </div>

      <ul style={styles.list}>
        {(list.items || []).map((item) => (
          <li key={item.productId} style={styles.row}>
            <div style={styles.thumb}>
              {item.heroImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.heroImage} alt="" style={styles.thumbImg} />
              ) : (
                <span style={styles.letter}>{(item.title || '?')[0]}</span>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={styles.itemTitle}>{item.title || 'Product'}</div>
              <div style={styles.itemMeta}>
                {item.sku || '—'}
                {formatInr(item.mrp) ? ` · ${formatInr(item.mrp)}` : ''}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

const styles = {
  page: {
    maxWidth: 560,
    margin: '0 auto',
    padding: '24px 16px 48px',
    fontFamily:
      'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif',
    color: '#1A1614',
    background: '#F7F5F2',
    minHeight: '100vh',
  },
  cover: {
    width: '100%',
    height: 180,
    objectFit: 'cover',
    borderRadius: 12,
    marginBottom: 16,
    background: '#E2DDD6',
  },
  title: { fontSize: 24, fontWeight: 800, margin: '0 0 8px' },
  muted: { color: '#6B6560', margin: '0 0 16px', lineHeight: 1.45 },
  actions: { marginBottom: 24 },
  primaryBtn: {
    display: 'inline-block',
    background: '#1A1614',
    color: '#fff',
    textDecoration: 'none',
    padding: '12px 16px',
    borderRadius: 10,
    fontWeight: 700,
    fontSize: 14,
  },
  hint: { marginTop: 10, fontSize: 12, color: '#6B6560', lineHeight: 1.4 },
  list: { listStyle: 'none', padding: 0, margin: 0, display: 10 },
  row: {
    display: 'flex',
    gap: 12,
    alignItems: 'center',
    background: '#fff',
    border: '1px solid #E2DDD6',
    borderRadius: 12,
    padding: 12,
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    background: '#EFEAE4',
    overflow: 'hidden',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  thumbImg: { width: '100%', height: '100%', objectFit: 'contain' },
  letter: { fontWeight: 700, color: '#6B6560' },
  itemTitle: { fontWeight: 700, fontSize: 14 },
  itemMeta: { marginTop: 2, fontSize: 12, color: '#6B6560' },
};
