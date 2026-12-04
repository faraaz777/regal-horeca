'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ScanLine } from 'lucide-react';
import styles from './floor.module.css';

const BarcodeScanner = dynamic(() => import('./BarcodeScanner'), { ssr: false });

function formatInr(value) {
  const amount = Number(value) || 0;
  const whole = Math.abs(amount - Math.round(amount)) < 0.001;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}

function formatPercent(value) {
  const amount = Number(value) || 0;
  if (amount <= 0) return 'None';
  const rounded = Math.round(amount * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

function metaLine(product) {
  return [product?.brand, product?.size, product?.color, product?.sku].filter(Boolean).join(' · ');
}

function normalizeScan(raw) {
  return String(raw || '')
    .replace(/[\r\n\t]/g, '')
    .trim()
    .replace(/^\][A-Za-z][0-9]/, '');
}

async function readJson(response) {
  const text = await response.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function Thumb({ src, large }) {
  return (
    <div className={large ? styles.hero : styles.thumb}>
      {src ? <img src={src} alt="" /> : null}
    </div>
  );
}

function StockText({ product }) {
  const className = product.stockQty > 0 ? styles.in : styles.out;
  const label = product.stockQty > 0 ? `${product.stockQty} in stock` : 'Out of stock';
  return <span className={`${styles.stock} ${className}`}>{label}</span>;
}

export default function FloorApp() {
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [user, setUser] = useState(null);
  const [expiresAt, setExpiresAt] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState([]);
  const [searching, setSearching] = useState(false);
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState('');
  const [cameraStream, setCameraStream] = useState(null);
  const [showInstall, setShowInstall] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const searchAbort = useRef(null);
  const openingCamera = useRef(false);

  const signOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      /* The access cookie still expires on its own. */
    }
    setUser(null);
    setExpiresAt(null);
    setDetail(null);
    setHits([]);
    setQuery('');
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/auth/me', { credentials: 'include' });
        const body = await readJson(response);
        if (cancelled) return;
        if (!response.ok) {
          setUser(null);
          return;
        }
        if (body.user?.mustChangePassword) {
          window.location.assign('/admin/change-password');
          return;
        }
        if (body.user?.role !== 'sales_floor' && body.user?.role !== 'super_admin') {
          setBlocked(true);
          return;
        }
        setUser(body.user);
        setExpiresAt(body.sessionExpiresAt || null);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!expiresAt) return undefined;
    const delay = expiresAt - Date.now();
    if (delay <= 0) {
      signOut();
      return undefined;
    }
    const timer = setTimeout(signOut, delay);
    return () => clearTimeout(timer);
  }, [expiresAt, signOut]);

  useEffect(() => {
    if (user) {
      import('@zxing/browser').catch(() => {});
      import('@zxing/library').catch(() => {});
    }
  }, [user]);

  useEffect(() => {
    const iosStandalone = window.navigator.standalone === true;
    const displayStandalone = window.matchMedia('(display-mode: standalone)').matches;
    setStandalone(iosStandalone || displayStandalone);
  }, []);

  useEffect(() => {
    return () => {
      cameraStream?.getTracks().forEach((track) => track.stop());
    };
  }, [cameraStream]);

  useEffect(() => {
    const q = query.trim();
    if (!user || q.length < 2 || detail) {
      setHits([]);
      setSearching(false);
      return undefined;
    }

    const timer = setTimeout(async () => {
      searchAbort.current?.abort();
      const controller = new AbortController();
      searchAbort.current = controller;
      setSearching(true);
      try {
        const response = await fetch(`/api/floor/search?q=${encodeURIComponent(q)}`, {
          credentials: 'include',
          signal: controller.signal,
        });
        const body = await readJson(response);
        if (response.status === 401) {
          signOut();
          return;
        }
        if (!response.ok) {
          setError(body.error || 'Search failed.');
          setHits([]);
          return;
        }
        setHits(body.data || []);
      } catch (requestError) {
        if (requestError.name !== 'AbortError') setHits([]);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 160);

    return () => {
      clearTimeout(timer);
      searchAbort.current?.abort();
    };
  }, [query, user, detail, signOut]);

  async function handleSignIn(event) {
    event.preventDefault();
    setSigningIn(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        setError(body.error || 'Sign-in failed.');
        return;
      }
      if (body.user?.mustChangePassword) {
        window.location.assign('/admin/change-password');
        return;
      }
      if (body.user?.role !== 'sales_floor' && body.user?.role !== 'super_admin') {
        setError('This screen is for Sales Floor accounts.');
        await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
        return;
      }
      const me = await fetch('/api/auth/me', { credentials: 'include' });
      const meBody = await readJson(me);
      setUser(body.user);
      setExpiresAt(meBody.sessionExpiresAt || null);
      setPassword('');
    } catch {
      setError('Sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  }

  async function openProduct(id) {
    setLoadingDetail(true);
    setError('');
    setHits([]);
    try {
      const response = await fetch(`/api/floor/products/${encodeURIComponent(id)}`, {
        credentials: 'include',
      });
      const body = await readJson(response);
      if (response.status === 401) {
        signOut();
        return;
      }
      if (!response.ok) {
        setError(body.error || 'Could not open that product.');
        return;
      }
      setDetail(body.data);
      setQuery(body.data?.product?.title || '');
    } catch {
      setError('Could not open that product.');
    } finally {
      setLoadingDetail(false);
    }
  }

  async function openBarcode(raw) {
    const code = normalizeScan(raw);
    closeCamera();
    if (!code) return;
    setLoadingDetail(true);
    setError('');
    setHits([]);
    setQuery(code);
    try {
      const response = await fetch(`/api/floor/barcode?code=${encodeURIComponent(code)}`, {
        credentials: 'include',
      });
      const body = await readJson(response);
      if (response.status === 401) {
        signOut();
        return;
      }
      if (response.status === 404) {
        setDetail(null);
        setError('No product for that barcode.');
        return;
      }
      if (!response.ok) {
        setError(body.error || 'Could not read that barcode.');
        return;
      }
      setDetail(body.data);
      setQuery(body.data?.product?.title || code);
    } catch {
      setError('Could not read that barcode.');
    } finally {
      setLoadingDetail(false);
    }
  }

  function closeCamera() {
    cameraStream?.getTracks().forEach((track) => track.stop());
    setCameraStream(null);
  }

  async function startCamera() {
    if (openingCamera.current || cameraStream) return;
    openingCamera.current = true;
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      openingCamera.current = false;
      setError('The camera needs a secure connection (https).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      setCameraStream(stream);
    } catch (cameraError) {
      const denied = cameraError?.name === 'NotAllowedError' || cameraError?.name === 'PermissionDeniedError';
      setError(denied ? 'Allow the camera to scan a barcode.' : 'The camera could not start.');
    } finally {
      openingCamera.current = false;
    }
  }

  const product = detail?.product;

  return (
    <div className={styles.root}>
      <div className={styles.frame}>
        <header className={styles.top}>
          <div className={styles.brand}>
            <p className={styles.eyebrow}>Regal</p>
            <h1 className={styles.title}>Sales Floor</h1>
          </div>
          {user ? (
            <button type="button" className={styles.ghost} onClick={signOut}>
              Sign out
            </button>
          ) : null}
        </header>

        {!ready ? <p className={styles.status}>Loading…</p> : null}

        {ready && blocked ? (
          <div className={styles.login}>
            <p className={styles.productTitle}>Sales Floor only</p>
            <p className={styles.productMeta}>
              This phone screen is for showroom accounts. Your current sign-in stays on the admin side.
            </p>
            <a className={styles.primary} href="/admin/dashboard" style={{ display: 'grid', placeItems: 'center', textDecoration: 'none' }}>
              Back to admin
            </a>
          </div>
        ) : null}

        {ready && !user && !blocked ? (
          <form className={styles.login} onSubmit={handleSignIn}>
            <p className={styles.productMeta}>Sign in with the account made for the showroom.</p>
            <label className={styles.field}>
              Email
              <input
                type="email"
                autoComplete="username"
                inputMode="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            {error ? <p className={styles.error}>{error}</p> : null}
            <button type="submit" className={styles.primary} disabled={signingIn}>
              {signingIn ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        ) : null}

        {user ? (
          <>
            <div className={styles.searchRow}>
              <input
                className={styles.search}
                value={query}
                placeholder="Name, SKU, or barcode"
                enterKeyHint="search"
                autoCapitalize="off"
                autoCorrect="off"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setDetail(null);
                  setError('');
                }}
              />
              <button
                type="button"
                className={styles.scan}
                aria-label="Scan barcode"
                onClick={startCamera}
              >
                <ScanLine size={22} />
              </button>
            </div>

            {error ? <p className={styles.error}>{error}</p> : null}
            {searching ? <p className={styles.status}>Searching…</p> : null}
            {loadingDetail ? <p className={styles.status}>Opening…</p> : null}

            {!detail && hits.length > 0 ? (
              <ul className={styles.hits}>
                {hits.map((hit) => (
                  <li key={hit.id}>
                    <button type="button" className={styles.hit} onClick={() => openProduct(hit.id)}>
                      <Thumb src={hit.imageUrl} />
                      <span className={styles.hitBody}>
                        <p className={styles.hitTitle}>{hit.title}</p>
                        <p className={styles.meta}>{metaLine(hit)}</p>
                      </span>
                      <span className={styles.hitSide}>
                        <span className={styles.price}>{formatInr(hit.sellingPrice)}</span>
                        <StockText product={hit} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {!detail && !searching && !loadingDetail && query.trim().length >= 2 && hits.length === 0 && !error ? (
              <p className={styles.empty}>No matching product.</p>
            ) : null}

            {!detail && query.trim().length < 2 && !loadingDetail ? (
              <p className={styles.hint}>Search, or scan the barcode on the product.</p>
            ) : null}

            {product ? (
              <article className={styles.card}>
                <Thumb src={product.imageUrl} large />
                <h2 className={styles.productTitle}>{product.title}</h2>
                <p className={styles.productMeta}>{metaLine(product)}</p>
                {product.barcode ? <p className={styles.productMeta}>Barcode {product.barcode}</p> : null}
                <div className={styles.grid}>
                  <div className={styles.cell}>
                    <span>Stock</span>
                    <strong className={product.stockQty > 0 ? styles.in : styles.out}>
                      {product.stockQty}
                    </strong>
                  </div>
                  <div className={styles.cell}>
                    <span>MRP</span>
                    <strong>{formatInr(product.mrp)}</strong>
                  </div>
                  <div className={styles.cell}>
                    <span>Selling</span>
                    <strong>{formatInr(product.sellingPrice)}</strong>
                  </div>
                  <div className={styles.cell}>
                    <span>Max discount</span>
                    <strong>{formatPercent(product.maxDiscountPercent)}</strong>
                  </div>
                  <div className={`${styles.cell} ${styles.cellWide}`}>
                    <span>Lowest quote</span>
                    <strong>{formatInr(product.lowestPrice)}</strong>
                  </div>
                </div>
                <p className={styles.caption}>
                  Max discount is taken off MRP. Do not quote below the lowest price.
                </p>

                <h3 className={styles.section}>Alternatives</h3>
                {detail.links?.length ? (
                  detail.links.map((link) => {
                    const gap = Math.round((link.product.sellingPrice - product.sellingPrice) * 100) / 100;
                    const gapLabel = gap === 0 ? 'Same price' : `${gap > 0 ? '+' : '−'}${formatInr(Math.abs(gap))}`;
                    return (
                      <button
                        key={link.id}
                        type="button"
                        className={styles.alt}
                        onClick={() => openProduct(link.product.id)}
                      >
                        <Thumb src={link.product.imageUrl} />
                        <span className={styles.altBody}>
                          <p className={styles.altTitle}>{link.product.title}</p>
                          <p className={styles.meta}>{metaLine(link.product)}</p>
                          <StockText product={link.product} />
                          {link.note ? <p className={styles.note}>{link.note}</p> : null}
                        </span>
                        <span className={styles.hitSide}>
                          <span className={styles.price}>{formatInr(link.product.sellingPrice)}</span>
                          <span className={styles.meta}>{gapLabel}</span>
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <p className={styles.empty}>No alternatives linked yet.</p>
                )}
              </article>
            ) : null}

            {!standalone ? (
              <p className={styles.install}>
                <button type="button" onClick={() => setShowInstall((open) => !open)}>
                  Add to home screen
                </button>
                {showInstall ? (
                  <>
                    {' '}
                    On iPhone, use Share and then Add to Home Screen. On Android, use the browser menu and then Add to Home screen. It opens this page.
                  </>
                ) : null}
              </p>
            ) : null}
          </>
        ) : null}
      </div>

      {cameraStream ? (
        <BarcodeScanner stream={cameraStream} onDetected={openBarcode} onClose={closeCamera} />
      ) : null}
    </div>
  );
}
