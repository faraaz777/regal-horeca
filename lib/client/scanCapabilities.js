/**
 * Client-side camera / scanner capability checks for the web prototype.
 * Used to show blockers before (and when) getUserMedia fails.
 */

export function isSecureCameraContext() {
  if (typeof window === 'undefined') return false;
  if (window.isSecureContext) return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export function detectScanEnvironment() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      secureContext: false,
      hasMediaDevices: false,
      hasGetUserMedia: false,
      hasBarcodeDetector: false,
      protocol: '',
      isIos: false,
      isAndroid: false,
      isSafari: false,
      isChrome: false,
      isFirefox: false,
      userAgent: '',
    };
  }

  const ua = navigator.userAgent || '';
  const hasMediaDevices = Boolean(navigator.mediaDevices);
  const hasGetUserMedia = Boolean(navigator.mediaDevices?.getUserMedia);

  return {
    secureContext: isSecureCameraContext(),
    hasMediaDevices,
    hasGetUserMedia,
    hasBarcodeDetector: typeof window.BarcodeDetector === 'function',
    protocol: window.location.protocol,
    isIos: /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    isAndroid: /Android/i.test(ua),
    isSafari: /Safari/i.test(ua) && !/Chrome|CriOS|Edg|OPR|Firefox/i.test(ua),
    isChrome: /Chrome|CriOS/i.test(ua) && !/Edg/i.test(ua),
    isFirefox: /Firefox|FxiOS/i.test(ua),
    userAgent: ua,
  };
}

/**
 * Human-readable blockers ranked by likelihood.
 * `cameraError` is the DOMException / Error from getUserMedia when present.
 */
export function listCameraBlockers(env, cameraError = null) {
  const blockers = [];

  if (!env.secureContext) {
    blockers.push({
      id: 'insecure_context',
      severity: 'hard',
      title: 'Page is not HTTPS',
      detail:
        'Browsers only allow camera access on HTTPS (or localhost). Open the admin site over https:// or use localhost for testing.',
      fallback: 'Use manual code entry or upload a photo of the barcode/QR.',
    });
  }

  if (!env.hasMediaDevices || !env.hasGetUserMedia) {
    blockers.push({
      id: 'no_media_devices',
      severity: 'hard',
      title: 'This browser has no camera API',
      detail:
        'navigator.mediaDevices.getUserMedia is missing. Very old browsers, some in-app WebViews, and locked-down enterprise browsers hit this.',
      fallback: 'Use manual entry, upload a photo, or open in Chrome / Safari / Edge.',
    });
  }

  if (cameraError) {
    const name = cameraError.name || 'Error';
    const message = cameraError.message || String(cameraError);

    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      blockers.push({
        id: 'permission_denied',
        severity: 'hard',
        title: 'Camera permission denied',
        detail:
          'The browser or OS blocked the camera. On iOS: Settings → Safari → Camera. On Android: site permissions in the browser menu. Reload after allowing.',
        fallback: 'Allow camera access, or use manual entry / photo upload.',
      });
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      blockers.push({
        id: 'no_camera',
        severity: 'hard',
        title: 'No camera found',
        detail: 'This device did not expose a camera to the browser.',
        fallback: 'Plug in a camera, use another device, or enter the code manually.',
      });
    } else if (name === 'NotReadableError' || name === 'TrackStartError') {
      blockers.push({
        id: 'camera_busy',
        severity: 'hard',
        title: 'Camera is busy or locked',
        detail:
          'Another app (or browser tab) is using the camera, or the OS driver failed to start it.',
        fallback: 'Close other camera apps/tabs and retry, or use photo upload.',
      });
    } else if (name === 'OverconstrainedError') {
      blockers.push({
        id: 'constraints',
        severity: 'soft',
        title: 'Camera constraints not supported',
        detail: 'The requested camera facing mode or resolution is not available on this device.',
        fallback: 'Retry with the default camera, or upload a photo.',
      });
    } else if (name === 'SecurityError') {
      blockers.push({
        id: 'security_error',
        severity: 'hard',
        title: 'Browser blocked camera for security',
        detail: message || 'Often caused by mixed content, iframe restrictions, or Permissions-Policy.',
        fallback: 'Open the page in a top-level HTTPS tab (not an embedded iframe).',
      });
    } else if (name === 'AbortError') {
      blockers.push({
        id: 'aborted',
        severity: 'soft',
        title: 'Camera start was interrupted',
        detail: message || 'The browser aborted getUserMedia — usually a tab switch mid-start.',
        fallback: 'Tap Start camera again.',
      });
    } else {
      blockers.push({
        id: 'unknown_camera_error',
        severity: 'hard',
        title: `Camera error (${name})`,
        detail: message,
        fallback: 'Retry once. If it keeps failing, use manual entry or photo upload.',
      });
    }
  }

  if (!env.isIos && !env.isAndroid) {
    blockers.push({
      id: 'laptop_webcam',
      severity: 'info',
      title: 'Laptop / desktop webcam',
      detail:
        'Most laptops only have a front webcam (no rear “environment” camera). Windows may also block the camera in Settings → Privacy → Camera, or if Zoom/Teams already has it open.',
      fallback: 'Allow camera when the browser asks, close other video apps, or use Upload photo / Manual code.',
    });
  }

  if (env.isIos && env.isSafari) {
    blockers.push({
      id: 'ios_safari_notes',
      severity: 'info',
      title: 'iPhone / iPad Safari notes',
      detail:
        'Camera only works in Safari (or an approved browser) over HTTPS, after an explicit user tap. Low Power Mode and Guided Access can still block it.',
      fallback: 'Tap Start camera yourself — do not auto-start. Keep manual entry ready.',
    });
  }

  if (/FBAN|FBAV|Instagram|Line\/|WhatsApp|MicroMessenger|Twitter/i.test(env.userAgent || '')) {
    blockers.push({
      id: 'in_app_browser',
      severity: 'hard',
      title: 'In-app browser WebView',
      detail:
        'Camera inside Instagram / Facebook / WhatsApp / similar in-app browsers is unreliable or blocked.',
      fallback: 'Tap ··· → Open in Safari / Chrome, then scan again.',
    });
  }

  if (!env.hasBarcodeDetector && env.hasGetUserMedia) {
    blockers.push({
      id: 'no_native_detector',
      severity: 'info',
      title: 'No native BarcodeDetector',
      detail:
        'Chrome Android often has it; Safari and Firefox usually do not. This prototype uses a JavaScript scanner fallback (html5-qrcode).',
      fallback: 'No action needed — JS fallback covers QR + common 1D barcodes.',
    });
  }

  return blockers;
}
