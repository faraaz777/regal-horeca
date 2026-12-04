'use client';

import { useEffect, useRef } from 'react';
import styles from './floor.module.css';

const RETAIL_FORMATS = [
  'EAN_13',
  'EAN_8',
  'UPC_A',
  'UPC_E',
  'CODE_128',
  'CODE_39',
  'ITF',
  'CODABAR',
];

/**
 * Decodes a camera stream that the parent already opened from the tap.
 * Opening the camera in the tap handler is what keeps iPhone Safari from
 * dropping the permission prompt.
 */
export default function BarcodeScanner({ stream, onDetected, onClose }) {
  const videoRef = useRef(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) return undefined;

    let stopped = false;
    let controls = null;

    (async () => {
      try {
        const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ]);
        if (stopped) return;

        const hints = new Map();
        hints.set(
          DecodeHintType.POSSIBLE_FORMATS,
          RETAIL_FORMATS.map((name) => BarcodeFormat[name]).filter((format) => format != null)
        );
        hints.set(DecodeHintType.TRY_HARDER, true);

        /**
         * One-dimensional formats only. Product labels are EAN, UPC, or Code 128.
         * A 2D reader would also lock onto QR codes printed beside the barcode.
         */
        const reader = new BrowserMultiFormatOneDReader(hints, {
          delayBetweenScanAttempts: 120,
        });
        const finish = (text) => {
          if (stopped) return;
          stopped = true;
          try {
            controls?.stop();
          } catch {
            /* The stream is released by the page as well. */
          }
          onDetectedRef.current(text);
        };
        controls = await reader.decodeFromStream(stream, video, (result) => {
          const text = result?.getText?.();
          if (text) finish(text);
        });
        if (stopped) {
          try {
            controls?.stop();
          } catch {
            /* The page already released the camera. */
          }
        }
      } catch (error) {
        console.error('Barcode scanner failed:', error);
      }
    })();

    return () => {
      stopped = true;
      try {
        controls?.stop();
      } catch {
        /* Already stopped after a successful read. */
      }
    };
  }, [stream]);

  return (
    <div className={styles.scanner} role="dialog" aria-modal="true" aria-label="Scan barcode">
      <video ref={videoRef} className={styles.video} autoPlay muted playsInline />
      <div className={styles.reticle} />
      <div className={styles.scannerBar}>
        <p>Point at the barcode</p>
        <button type="button" className={styles.scannerClose} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
