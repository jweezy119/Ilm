'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/**
 * Render a URL as a QR data URL, entirely in the browser.
 *
 * The `qrcode` package is already a dependency and encodes locally, so a shared
 * link never leaves the page through a third-party QR image service. Returns
 * null while encoding, for an empty value, or when the value is too large to be
 * a useful code.
 */
export function useQrCode(value: string, width = 240): string | null {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (!value) {
      setDataUrl(null);
      return;
    }

    QRCode.toDataURL(value, {
      width,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0c0a09', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [value, width]);

  return dataUrl;
}
