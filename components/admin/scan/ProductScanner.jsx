'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Camera,
  CameraOff,
  Flashlight,
  Keyboard,
  RefreshCw,
  ScanLine,
  Upload,
  AlertTriangle,
  CheckCircle2,
  Info,
  ExternalLink,
  Package,
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import { adminJson, AdminFetchError } from '@/lib/client/adminFetch';
import { detectScanEnvironment, listCameraBlockers } from '@/lib/client/scanCapabilities';

const SCANNER_ELEMENT_ID = 'regal-product-scanner-region';

const SCAN_CONFIG = {
  fps: 8,
  qrbox: (viewfinderWidth, viewfinderHeight) => {
    const edge = Math.max(160, Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72));
    return { width: edge, height: Math.min(edge, viewfinderHeight - 16) };
  },
  aspectRatio: 1.333,
  disableFlip: false,
};

/**
 * Laptops usually only have a front webcam. Phone "environment" (rear) fails
 * with OverconstrainedError / NotFoundError — try several camera targets.
 */
async function listCameraTargets() {
  const targets = [];
  try {
    const cameras = await Html5Qrcode.getCameras();
    if (cameras?.length) {
      const scored = cameras.map((cam) => {
        const label = String(cam.label || '').toLowerCase();
        let score = 1;
        if (/back|rear|environment|world/i.test(label)) score = 3;
        else if (/front|user|face|webcam|integrated/i.test(label)) score = 2;
        return { id: cam.id, label: cam.label || cam.id, score };
      });
      scored.sort((a, b) => b.score - a.score);
      for (const cam of scored) targets.push(cam.id);
    }
  } catch {
    /* permission may still be pending — fall through to facingMode */
  }

  // Soft facingMode fallbacks for first-permission / empty-label cases
  targets.push({ facingMode: 'environment' }, { facingMode: 'user' });

  // De-dupe by JSON string
  const seen = new Set();
  return targets.filter((t) => {
    const key = typeof t === 'string' ? t : JSON.stringify(t);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function severityStyles(severity) {
  if (severity === 'hard') return 'border-red-200 bg-red-50 text-red-900';
  if (severity === 'soft') return 'border-amber-200 bg-amber-50 text-amber-950';
  return 'border-sky-200 bg-sky-50 text-sky-950';
}

function SeverityIcon({ severity }) {
  if (severity === 'hard') return <AlertTriangle className="h-4 w-4 shrink-0" />;
  if (severity === 'soft') return <AlertTriangle className="h-4 w-4 shrink-0" />;
  return <Info className="h-4 w-4 shrink-0" />;
}

export default function ProductScanner() {
  const [env, setEnv] = useState(null);
  const [cameraError, setCameraError] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [lastRaw, setLastRaw] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [result, setResult] = useState(null);
  const [statusNote, setStatusNote] = useState('Camera is idle — tap Start camera or enter a code.');

  const scannerRef = useRef(null);
  const lastHandledRef = useRef({ code: '', at: 0 });
  const fileInputRef = useRef(null);

  useEffect(() => {
    setEnv(detectScanEnvironment());
  }, []);

  const blockers = env ? listCameraBlockers(env, cameraError) : [];
  const hardBlockers = blockers.filter((b) => b.severity === 'hard');

  const stopScanner = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    setScanning(false);
    setTorchOn(false);
    if (!scanner) return;
    try {
      if (scanner.isScanning) await scanner.stop();
    } catch {
      /* already stopped */
    }
    try {
      await scanner.clear();
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => () => {
    stopScanner();
  }, [stopScanner]);

  const lookupCode = useCallback(async (raw, { keepCamera = true } = {}) => {
    const code = String(raw || '').trim();
    if (!code) {
      setLookupError('Enter a barcode, SKU, or product URL.');
      return;
    }

    const now = Date.now();
    if (lastHandledRef.current.code === code && now - lastHandledRef.current.at < 2500) {
      return;
    }
    lastHandledRef.current = { code, at: now };

    setLookupLoading(true);
    setLookupError('');
    setLastRaw(code);
    setStatusNote('Looking up product…');

    try {
      const data = await adminJson(`/api/admin/scan/lookup?code=${encodeURIComponent(code)}`);
      setResult(data);
      setStatusNote(data.ambiguous ? 'Multiple products matched — pick one.' : 'Product found.');
      if (!keepCamera) await stopScanner();
    } catch (err) {
      setResult(null);
      if (err instanceof AdminFetchError && err.status === 404) {
        setLookupError('No product matched this code. Check the barcode/SKU or try manual entry.');
        setStatusNote('No match.');
      } else {
        setLookupError(err.message || 'Lookup failed');
        setStatusNote('Lookup failed.');
      }
    } finally {
      setLookupLoading(false);
    }
  }, [stopScanner]);

  const startScanner = useCallback(async () => {
    setCameraError(null);
    setLookupError('');
    setStarting(true);
    setStatusNote('Requesting camera…');

    const currentEnv = detectScanEnvironment();
    setEnv(currentEnv);

    if (!currentEnv.secureContext || !currentEnv.hasGetUserMedia) {
      const nextBlockers = listCameraBlockers(currentEnv, null);
      setCameraError(new Error(nextBlockers[0]?.title || 'Camera unavailable'));
      setStatusNote('Camera blocked — use manual entry or photo upload.');
      setStarting(false);
      return;
    }

    await stopScanner();

    const onDecoded = (decoded) => {
      lookupCode(decoded, { keepCamera: true });
    };

    let lastError = null;
    const targets = await listCameraTargets();

    for (const cameraIdOrConfig of targets) {
      let scanner = null;
      try {
        // Fresh instance per attempt — a failed start leaves html5-qrcode unusable.
        scanner = new Html5Qrcode(SCANNER_ELEMENT_ID, { verbose: false });
        scannerRef.current = scanner;

        await scanner.start(cameraIdOrConfig, SCAN_CONFIG, onDecoded, () => {});

        setScanning(true);
        setCameraError(null);
        setStatusNote(
          currentEnv.isAndroid || currentEnv.isIos
            ? 'Point at a barcode or QR code.'
            : 'Laptop webcam open — hold the barcode in front of the camera.'
        );
        setStarting(false);
        return;
      } catch (err) {
        lastError = err;
        scannerRef.current = null;
        if (scanner) {
          try {
            if (scanner.isScanning) await scanner.stop();
          } catch {
            /* ignore */
          }
          try {
            await scanner.clear();
          } catch {
            /* ignore */
          }
        }
      }
    }

    setCameraError(lastError || new Error('Camera failed'));
    setScanning(false);
    setStatusNote('Camera failed — blockers listed below. Use manual entry or upload.');
    setStarting(false);
  }, [lookupCode, stopScanner]);

  const toggleTorch = useCallback(async () => {
    const scanner = scannerRef.current;
    if (!scanner?.isScanning) return;
    try {
      const next = !torchOn;
      await scanner.applyVideoConstraints({
        advanced: [{ torch: next }],
      });
      setTorchOn(next);
    } catch {
      setStatusNote('Torch is not supported on this camera.');
    }
  }, [torchOn]);

  const onUpload = useCallback(
    async (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;

      setLookupError('');
      setStatusNote('Reading image…');
      setLookupLoading(true);

      let tempScanner = scannerRef.current;
      let createdTemp = false;
      try {
        if (!tempScanner) {
          tempScanner = new Html5Qrcode(SCANNER_ELEMENT_ID, { verbose: false });
          scannerRef.current = tempScanner;
          createdTemp = true;
        }
        const decoded = await tempScanner.scanFile(file, true);
        await lookupCode(decoded, { keepCamera: scanning });
      } catch (err) {
        setLookupError(
          err?.message?.includes('No MultiFormat') || err?.name === 'NotFoundException'
            ? 'Could not read a barcode/QR in that image. Try a sharper photo or enter the code.'
            : err.message || 'Image scan failed'
        );
        setStatusNote('Image scan failed.');
      } finally {
        setLookupLoading(false);
        if (createdTemp && !scanning) {
          try {
            await tempScanner.clear();
          } catch {
            /* ignore */
          }
          scannerRef.current = null;
        }
      }
    },
    [lookupCode, scanning]
  );

  const product = result?.product;
  const matches = result?.matches || [];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 flex items-center gap-2">
          <ScanLine className="h-7 w-7 text-gray-800" />
          Product scanner
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          Prototype for phones and desktops — camera scan, photo upload, or manual code. Works in
          mobile browsers before we ship a native APK.
        </p>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-sm">
        <div className="relative bg-black aspect-square sm:aspect-[4/3]">
          <div id={SCANNER_ELEMENT_ID} className="h-full w-full overflow-hidden" />
          {!scanning && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-gray-950/90 px-6 text-center">
              <CameraOff className="h-10 w-10 text-gray-400" />
              <p className="text-sm text-gray-300 max-w-sm">{statusNote}</p>
              {starting ? (
                <p className="text-xs text-gray-400">Allow camera access if the browser prompts you.</p>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-gray-100 p-3">
          {!scanning ? (
            <button
              type="button"
              onClick={startScanner}
              disabled={starting}
              className="inline-flex items-center gap-2 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              {starting ? 'Starting…' : 'Start camera'}
            </button>
          ) : (
            <button
              type="button"
              onClick={stopScanner}
              className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-800"
            >
              <CameraOff className="h-4 w-4" />
              Stop camera
            </button>
          )}

          <button
            type="button"
            onClick={toggleTorch}
            disabled={!scanning}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-800 disabled:opacity-40"
          >
            <Flashlight className={`h-4 w-4 ${torchOn ? 'text-amber-500' : ''}`} />
            Torch
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-800"
          >
            <Upload className="h-4 w-4" />
            Upload photo
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={onUpload}
          />

          <button
            type="button"
            onClick={() => {
              setResult(null);
              setLookupError('');
              setLastRaw('');
              lastHandledRef.current = { code: '', at: 0 };
              setStatusNote(scanning ? 'Point at a barcode or QR code.' : 'Camera is idle.');
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-800"
          >
            <RefreshCw className="h-4 w-4" />
            Clear
          </button>
        </div>
      </div>

      <form
        className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          lookupCode(manualCode, { keepCamera: true });
        }}
      >
        <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
          <Keyboard className="h-4 w-4" />
          Manual code (always works when camera fails)
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Barcode, SKU, or product URL from QR"
            className="flex-1 rounded-xl border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-gray-500"
            autoComplete="off"
            inputMode="text"
          />
          <button
            type="submit"
            disabled={lookupLoading}
            className="rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
          >
            {lookupLoading ? 'Looking up…' : 'Find product'}
          </button>
        </div>
        {lastRaw ? (
          <p className="text-xs text-gray-500 break-all">
            Last scanned: <span className="font-mono text-gray-700">{lastRaw}</span>
          </p>
        ) : null}
        {lookupError ? <p className="text-sm text-red-600">{lookupError}</p> : null}
      </form>

      {product ? (
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm space-y-4">
          <div className="flex items-start gap-3">
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-gray-100">
              {product.heroImage ? (
                <img src={product.heroImage} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center text-gray-400">
                  <Package className="h-8 w-8" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-emerald-700 text-xs font-medium uppercase tracking-wide">
                <CheckCircle2 className="h-4 w-4" />
                Matched via {product.match?.via || 'code'}
              </div>
              <h2 className="mt-1 text-lg font-semibold text-gray-900 leading-snug">{product.title}</h2>
              <p className="mt-1 text-sm text-gray-600">
                SKU <span className="font-mono">{product.sku || '—'}</span>
                {' · '}
                Barcode <span className="font-mono">{product.barcode || '—'}</span>
              </p>
              {product.brand ? <p className="text-sm text-gray-500">{product.brand}</p> : null}
            </div>
          </div>

          {result?.stock ? (
            <div className="rounded-xl bg-gray-50 p-3 text-sm">
              <p className="font-medium text-gray-900">
                On hand: {result.stock.sellableQty} {product.stockUnit || 'Pcs'}
                <span className="ml-2 text-gray-500">({result.stock.stockStatus})</span>
              </p>
              {result.stock.locations?.length ? (
                <ul className="mt-2 space-y-1 text-gray-600">
                  {result.stock.locations.slice(0, 8).map((loc) => (
                    <li key={`${loc.locationId}-${loc.locationPath}`}>
                      {loc.locationPath}: <span className="font-medium text-gray-800">{loc.qty}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-gray-500">No location rows with sellable stock.</p>
              )}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Link
              href={`/admin/inventory?search=${encodeURIComponent(product.sku || product.barcode || product.id)}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 px-3 py-2 text-sm font-medium text-gray-800"
            >
              Open in inventory
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            {product.slug ? (
              <Link
                href={`/products/${encodeURIComponent(product.slug)}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 px-3 py-2 text-sm font-medium text-gray-800"
              >
                Storefront page
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      {result?.ambiguous && matches.length > 1 ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
          <p className="text-sm font-medium text-amber-950">
            {matches.length} products share this code — pick the right one:
          </p>
          <ul className="space-y-2">
            {matches.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-left text-sm hover:border-amber-400"
                  onClick={() => lookupCode(item.id)}
                >
                  <span className="font-medium text-gray-900">{item.title}</span>
                  <span className="mt-0.5 block text-xs text-gray-500 font-mono">
                    {item.sku || 'no-sku'} · {item.barcode || 'no-barcode'} · via {item.match?.via}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-900">Camera blockers & device checks</h3>
          {hardBlockers.length ? (
            <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800">
              {hardBlockers.length} hard block{hardBlockers.length === 1 ? '' : 's'}
            </span>
          ) : (
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
              No hard blocks detected yet
            </span>
          )}
        </div>

        {env ? (
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            <div className="rounded-lg bg-gray-50 px-2.5 py-2">
              <dt className="text-gray-500">Secure context</dt>
              <dd className="font-medium text-gray-900">{env.secureContext ? 'Yes' : 'No'}</dd>
            </div>
            <div className="rounded-lg bg-gray-50 px-2.5 py-2">
              <dt className="text-gray-500">getUserMedia</dt>
              <dd className="font-medium text-gray-900">{env.hasGetUserMedia ? 'Yes' : 'No'}</dd>
            </div>
            <div className="rounded-lg bg-gray-50 px-2.5 py-2">
              <dt className="text-gray-500">BarcodeDetector</dt>
              <dd className="font-medium text-gray-900">{env.hasBarcodeDetector ? 'Yes' : 'JS fallback'}</dd>
            </div>
            <div className="rounded-lg bg-gray-50 px-2.5 py-2">
              <dt className="text-gray-500">Device</dt>
              <dd className="font-medium text-gray-900">
                {env.isIos ? 'iOS' : env.isAndroid ? 'Android' : 'Desktop / other'}
              </dd>
            </div>
            <div className="rounded-lg bg-gray-50 px-2.5 py-2">
              <dt className="text-gray-500">Browser</dt>
              <dd className="font-medium text-gray-900">
                {env.isSafari ? 'Safari' : env.isChrome ? 'Chrome' : env.isFirefox ? 'Firefox' : 'Other'}
              </dd>
            </div>
            <div className="rounded-lg bg-gray-50 px-2.5 py-2">
              <dt className="text-gray-500">Protocol</dt>
              <dd className="font-medium text-gray-900">{env.protocol || '—'}</dd>
            </div>
          </dl>
        ) : null}

        <ul className="space-y-2">
          {blockers.length === 0 ? (
            <li className="text-sm text-gray-500">
              Start the camera once so we can capture permission / hardware errors if any appear.
            </li>
          ) : (
            blockers.map((b) => (
              <li
                key={b.id}
                className={`rounded-xl border px-3 py-2.5 text-sm ${severityStyles(b.severity)}`}
              >
                <div className="flex items-start gap-2">
                  <SeverityIcon severity={b.severity} />
                  <div>
                    <p className="font-medium">{b.title}</p>
                    <p className="mt-0.5 opacity-90">{b.detail}</p>
                    <p className="mt-1 text-xs font-medium opacity-80">Fallback: {b.fallback}</p>
                  </div>
                </div>
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  );
}
