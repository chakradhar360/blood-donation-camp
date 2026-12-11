import crypto from 'node:crypto';

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateBookingRef() {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += REF_ALPHABET[bytes[i] % REF_ALPHABET.length];
  }
  return `BDC-${code}`;
}

export function generateQrToken() {
  // Cryptographically random 24-byte token; encodes zero personal details
  return crypto.randomBytes(24).toString('base64url');
}

export function getTodayIST() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date()); // YYYY-MM-DD
}

export function addDaysIST(baseDateStr, days) {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return utc.toISOString().slice(0, 10);
}

export function formatQueueNumber(num) {
  if (num == null) return '--';
  return String(num).padStart(2, '0');
}
