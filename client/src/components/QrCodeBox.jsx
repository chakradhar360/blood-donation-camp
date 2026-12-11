import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

export default function QrCodeBox({ value, size = 220 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current || !value) return;
    QRCode.toCanvas(
      canvasRef.current,
      value,
      {
        width: size,
        margin: 2,
        color: {
          dark: '#1E1E1E',
          light: '#FFFFFF',
        },
        errorCorrectionLevel: 'M',
      },
      (err) => {
        if (err) console.error('QR render failed:', err);
      }
    );
  }, [value, size]);

  return <canvas ref={canvasRef} aria-label="Donor QR pass" />;
}
