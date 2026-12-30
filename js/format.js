// Formatting helpers for money, dates (IST), phones, and vehicle numbers (Spec §2.4, §2.5, §3).

const MONTHS_MMM = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Spec §2.4: Format integer paise using Indian numbering (1,50,000.00).
export function formatRupees(paise, withSymbol = true) {
  const safePaise = Number.isFinite(Number(paise)) ? Math.round(Number(paise)) : 0;
  const negative = safePaise < 0;
  const absPaise = Math.abs(safePaise);
  const rupees = Math.floor(absPaise / 100);
  const remPaise = String(absPaise % 100).padStart(2, '0');

  const formattedRupees = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(rupees);

  const prefix = negative ? '-' : '';
  const symbol = withSymbol ? '₹' : '';
  return `${prefix}${symbol}${formattedRupees}.${remPaise}`;
}

export function paiseToInputString(paise) {
  const safe = Number.isFinite(Number(paise)) ? Math.round(Number(paise)) : 0;
  return (safe / 100).toFixed(2);
}

// Spec §2.5: Format ISO date/datetime in IST as DD-MMM-YYYY.
export function formatDateIST(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const day = parts.find((p) => p.type === 'day')?.value || '01';
  const monthIdx = Number(parts.find((p) => p.type === 'month')?.value || '1') - 1;
  const year = parts.find((p) => p.type === 'year')?.value || '2026';
  return `${day}-${MONTHS_MMM[monthIdx] || 'Jan'}-${year}`;
}

export function formatDateTimeIST(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';

  const datePart = formatDateIST(isoString);
  const timePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${datePart}, ${timePart}`;
}

export function todayISODateIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function formatPhoneDisplay(phone) {
  if (!phone) return 'Walk-in';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return phone;
}

export function formatRegNoDisplay(regNo) {
  return (regNo || '').toUpperCase();
}
