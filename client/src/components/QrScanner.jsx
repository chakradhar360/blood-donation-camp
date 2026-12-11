import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

export default function QrScanner({ onScan, onClose }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stream = null;
    let rafId = null;
    let active = true;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera access is not available in this browser. Use manual booking reference entry.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          rafId = requestAnimationFrame(tick);
        }
      } catch {
        setError('Could not access camera. Please allow camera permission or enter booking reference manually.');
      }
    }

    function tick() {
      if (!active) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert',
        });
        if (code && code.data) {
          onScan(code.data);
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    }

    startCamera();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [onScan]);

  return (
    <div style={{ marginTop: '0.75rem' }}>
      {error ? (
        <div className="alert alert-warning small">{error}</div>
      ) : (
        <div>
          <video ref={videoRef} className="scanner-video" muted playsInline />
          <canvas ref={canvasRef} style={{ display: 'none' }} />
          <p className="small muted" style={{ margin: '0.4rem 0 0' }}>
            Point webcam at the donor&apos;s QR pass...
          </p>
        </div>
      )}
      <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: '0.5rem' }} onClick={onClose}>
        Close Camera
      </button>
    </div>
  );
}
