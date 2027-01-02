// Business rules, validation, normalization, calculations, and numbering.
// Strictly NO DOM access in this module (Spec §0, §6, §16).

export const ROLES = {
  ADMIN: 'ADMIN',
  STAFF: 'STAFF',
};

export const SEGMENTS = ['SMALL', 'MEDIUM', 'LARGE', 'XLARGE'];

export const SEGMENT_LABELS = {
  SMALL: 'Small',
  MEDIUM: 'Medium',
  LARGE: 'Large',
  XLARGE: 'X-Large',
};

const LEGACY_SEGMENT_MAP = {
  HATCHBACK: 'SMALL',
  SEDAN: 'MEDIUM',
  SUV: 'LARGE',
  LUXURY: 'XLARGE',
  'X-LARGE': 'XLARGE',
  'X LARGE': 'XLARGE',
};

export function normalizeSegment(seg) {
  const key = String(seg || 'MEDIUM').trim().toUpperCase();
  if (SEGMENTS.includes(key)) return key;
  return LEGACY_SEGMENT_MAP[key] || 'MEDIUM';
}

export function formatSegmentLabel(seg) {
  const norm = normalizeSegment(seg);
  return SEGMENT_LABELS[norm] || norm;
}

export function isProductItem(item) {
  if (!item) return false;
  if (String(item.itemKind || '').trim().toUpperCase() === 'PRODUCT') return true;
  if (String(item.category || '').trim().toLowerCase() === 'product') return true;
  return false;
}

export function isProductsOnlyInvoice(inv) {
  const list = inv?.itemsSnapshot;
  if (!Array.isArray(list) || list.length === 0) return false;
  return list.every((it) => isProductItem(it));
}

export function getInvoiceSectionHeading(inv) {
  const list = inv?.itemsSnapshot;
  if (!Array.isArray(list) || list.length === 0) return 'SERVICE / TREATMENT';
  const hasProducts = list.some((it) => isProductItem(it));
  const hasServices = list.some((it) => !isProductItem(it));
  if (hasProducts && !hasServices) return 'PRODUCTS';
  if (hasProducts && hasServices) return 'SERVICE / TREATMENT & PRODUCTS';
  return 'SERVICE / TREATMENT';
}

export function formatInvoiceItemName(item, vehicleSegment = '') {
  const baseName = String(item?.serviceNameSnapshot || '').trim();
  if (!baseName) return '';
  if (isProductItem(item)) {
    return baseName;
  }
  if (/\s*[-–—]\s*(small|medium|large|x[\s-]?large|xl)\s*$/i.test(baseName)) {
    return baseName;
  }
  const rawSeg = item?.segment || vehicleSegment;
  if (!rawSeg) return baseName;
  return `${baseName} - ${formatSegmentLabel(rawSeg)}`;
}

export const PRICING_TYPES = ['FIXED', 'PER_SQFT', 'PER_SEGMENT'];

export const TAX_MODES = ['INCLUSIVE', 'EXCLUSIVE', 'NONE'];

export const JOB_STATUSES = ['OPEN', 'WIP', 'COMPLETE', 'CANCELLED'];

export const PAYMENT_MODES = ['CASH', 'UPI'];

export const PAYMENT_STATUSES = ['UNPAID', 'PARTIAL', 'PAID', 'VOID'];

export { OFFICIAL_SERVICES_CATALOG as SEED_SERVICES, OFFICIAL_PRICE_LIST_VERSION } from './priceListData.js';

export const DEFAULT_INVOICE_START = 2020;
export const DEFAULT_JOB_START = 1611;

// Spec §2.2, §4.8, §8.7 + Uploaded Tax Invoice PDF: Default settings record.
export const DEFAULT_SETTINGS = {
  id: 1,
  legalName: 'K.K.AUTOSHINE',
  businessName: '3M CAR CARE STUDIO',
  address: '3M Car care Studio Aundh-Balewadi, Sr.No 157/158 Kalamkar Corner, near Jupiter Hospital, Opposite Rutupurna Society, Baner, Pune 411045, PUNE - 411045',
  phone: '9090381999, 7066771999',
  stateCode: '27',
  panNo: '',
  gstNo: '27ABBFK2867K1ZZ',
  defaultHsnSac: '998729',
  upiId: '',
  invoicePrefix: '',
  jobPrefix: '',
  numberingStyle: 'PLAIN',
  counters: {},
  taxMode: 'INCLUSIVE',
  taxRate: 18,
  footerText: 'The above mentioned price is inclusive of GST',
  adminPinHash: '',
  staffPinHash: '',
  lastBackupAt: null,
};

// Spec §9: Strip spaces, dashes, +91, leading 0 from phone numbers.
export function normalizePhone(raw) {
  if (typeof raw !== 'string') return '';
  let digits = raw.trim().replace(/[\s\-()]/g, '');
  if (digits.startsWith('+91')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  return digits;
}

// Spec §9: 10 digits starting with 6 to 9.
export function isValidIndianPhone(phone) {
  return /^[6-9]\d{9}$/.test(phone);
}

// Spec §4.2, §9: Uppercase, remove spaces and dashes.
export function normalizeRegNo(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[\s-]+/g, '');
}

// Spec §9: 6 to 10 characters, letters and digits only.
export function isValidRegNo(regNo) {
  return /^[A-Z0-9]{6,10}$/.test(regNo);
}

export function isValidEmail(email) {
  if (!email) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidPin(pin) {
  return /^\d{4}$/.test(String(pin || ''));
}

export function isValidGstNo(gstNo) {
  if (!gstNo) return true;
  return /^[0-9A-Z]{15}$/.test(gstNo.trim().toUpperCase());
}

// Spec §4.1, §9 + User request: Validate and normalize customer input (includes optional GST number).
export function validateCustomerInput(input) {
  const errors = {};
  const name = (input.name || '').trim();
  const isWalkIn = Boolean(input.isWalkIn);
  const phone = normalizePhone(input.phone || '');
  const altPhone = normalizePhone(input.altPhone || '');
  const email = (input.email || '').trim();
  const address = (input.address || '').trim();
  const gstNo = (input.gstNo || '').trim().toUpperCase().replace(/\s+/g, '');
  const notes = (input.notes || '').trim();

  if (name.length < 2 || name.length > 80) {
    errors.name = 'Name must be between 2 and 80 characters.';
  }

  // PDF §2 + User request: Phone number is optional; validate 10 digits if entered.
  if (phone && !isValidIndianPhone(phone)) {
    errors.phone = 'Enter a valid 10-digit mobile number starting with 6–9.';
  }

  if (altPhone && !isValidIndianPhone(altPhone)) {
    errors.altPhone = 'Enter a valid 10-digit alternate number starting with 6–9.';
  }

  if (email && !isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (gstNo && !isValidGstNo(gstNo)) {
    errors.gstNo = 'GST number must be 15 letters/digits (e.g., 27AAAAA0000A1Z5).';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      name,
      phone,
      altPhone,
      email,
      address,
      gstNo,
      notes,
      isWalkIn: !phone,
      isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
    },
  };
}

// Spec §4.2, §9 + User request: Registration number is optional when adding vehicle.
export function validateVehicleInput(input, options = {}) {
  const { requireCustomer = true, requireRegNo = false } = options;
  const errors = {};
  const customerId = Number(input.customerId);
  const regNo = normalizeRegNo(input.regNo || '');
  const make = (input.make || '').trim();
  const model = (input.model || '').trim();
  const segment = normalizeSegment(input.segment || 'MEDIUM');
  const color = (input.color || '').trim();
  const notes = (input.notes || '').trim();

  if (requireCustomer && (!Number.isInteger(customerId) || customerId <= 0)) {
    errors.customerId = 'Customer is required.';
  }
  if (requireRegNo && !regNo) {
    errors.regNo = 'Registration number is required.';
  } else if (regNo && !isValidRegNo(regNo)) {
    errors.regNo = 'Use 6–10 letters and digits (e.g., MH12AB1234).';
  }
  if (!make) {
    errors.make = 'Vehicle make is required.';
  }
  if (!model) {
    errors.model = 'Vehicle model is required.';
  }
  if (!SEGMENTS.includes(segment)) {
    errors.segment = 'Select a valid vehicle segment.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      customerId: Number.isInteger(customerId) && customerId > 0 ? customerId : null,
      regNo,
      make,
      model,
      segment,
      color,
      notes,
      isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
    },
  };
}

// Spec §8.3, §11: Block deactivation if customer has OPEN/WIP job or unpaid invoice.
export function canDeactivateCustomer(jobs = [], invoices = []) {
  const hasActiveJob = jobs.some((j) => j.status === 'OPEN' || j.status === 'WIP');
  if (hasActiveJob) {
    return {
      allowed: false,
      reason: 'Customer has an Open or Work-in-Progress job.',
    };
  }
  const hasUnpaidInvoice = invoices.some(
    (inv) => inv.paymentStatus !== 'VOID' && inv.balance > 0
  );
  if (hasUnpaidInvoice) {
    return {
      allowed: false,
      reason: 'Customer has an unpaid or partially paid invoice.',
    };
  }
  return { allowed: true, reason: '' };
}

// Spec §2.4, §9: Parse rupees input (max 2 decimals) into integer paise.
export function parseRupeesToPaise(raw) {
  if (raw === '' || raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str)) return null;
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

// Spec §2.6, §7: Financial year runs 1 April to 31 March (April 2026 -> 2627).
export function getFinancialYearCode(isoDate) {
  const d = isoDate ? new Date(isoDate) : new Date();
  const istParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(d);
  const year = Number(istParts.find((p) => p.type === 'year').value);
  const month = Number(istParts.find((p) => p.type === 'month').value);
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
}

// Matches reference invoice PDFs: plain sequential numbers (e.g. 3791, 4399) when prefix is blank;
// optional prefix format (e.g. INV-2627-0001) only when explicitly configured in Settings.
export function formatDocNumber(prefix, fyCode, seq) {
  const cleanPrefix = String(prefix || '').trim();
  if (!cleanPrefix) return String(seq);
  const padded = String(seq).padStart(4, '0');
  return `${cleanPrefix}-${fyCode}-${padded}`;
}

// Convert legacy prefixed numbers like INV-2627-0003 / JOB-2627-0004 to plain numbers (3 / 4) for PDF display.
export function toPlainDocNumber(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  const legacyMatch = str.match(/^(?:INV|JOB)-\d{4}-0*(\d+)$/i);
  if (legacyMatch) return legacyMatch[1];
  return str;
}

// Spec §6 + Quotation Maker PDF §3: Line amount & line-level discount calculation.
export function calculateLineAmount(pricingType, ratePaise, qty = 1, sqft = 0) {
  if (pricingType === 'PER_SQFT') {
    return Math.round(Number(sqft) * Number(ratePaise));
  }
  return Math.round(Number(qty) * Number(ratePaise));
}

export function calculateLineItemTotals({
  pricingType = 'FIXED',
  ratePaise = 0,
  qty = 1,
  sqft = 0,
  discountType = 'NONE',
  discountValue = 0,
}) {
  const grossAmount = calculateLineAmount(pricingType, ratePaise, qty, sqft);
  let discountAmount = 0;
  if (discountType === 'PERCENT') {
    const pct = Math.min(100, Math.max(0, Number(discountValue || 0)));
    discountAmount = Math.round((grossAmount * pct) / 100);
  } else if (discountType === 'FLAT') {
    discountAmount = Math.min(grossAmount, Math.max(0, Math.round(Number(discountValue || 0))));
  }
  const amount = Math.max(0, grossAmount - discountAmount);
  return { grossAmount, discountAmount, amount };
}

// Quotation Maker PDF §4 & §5: GST-inclusive & GST-exclusive taxable value and totals.
export function calculateInvoiceTotals({
  subtotal,
  discountType = 'NONE',
  discountValue = 0,
  taxMode = 'INCLUSIVE',
  taxRate = 18,
}) {
  let discountAmount = 0;
  if (discountType === 'PERCENT') {
    const pct = Math.min(100, Math.max(0, Number(discountValue || 0)));
    discountAmount = Math.round((subtotal * pct) / 100);
  } else if (discountType === 'FLAT') {
    discountAmount = Math.min(subtotal, Math.max(0, Math.round(Number(discountValue || 0))));
  }
  const afterDiscount = Math.max(0, subtotal - discountAmount);

  let taxableValue = afterDiscount;
  let taxAmount = 0;
  let preRoundTotal = afterDiscount;
  if (taxMode === 'INCLUSIVE') {
    taxableValue = Math.round(afterDiscount / (1 + Number(taxRate) / 100));
    taxAmount = afterDiscount - taxableValue;
    preRoundTotal = afterDiscount;
  } else if (taxMode === 'EXCLUSIVE') {
    taxableValue = afterDiscount;
    taxAmount = Math.round((taxableValue * Number(taxRate)) / 100);
    preRoundTotal = taxableValue + taxAmount;
  }

  // Round to nearest Rs 1 (100 paise)
  const grandTotal = Math.round(preRoundTotal / 100) * 100;
  const roundOff = grandTotal - preRoundTotal;

  return {
    subtotal,
    discountAmount,
    afterDiscount,
    taxableValue,
    taxAmount,
    preRoundTotal,
    roundOff,
    grandTotal,
  };
}

// Compute CGST/SGST vs IGST breakup matching the Tax Invoice PDF.
// Auto-switches to IGST only when customer GSTIN starts with a different 2-digit state code.
export function computeGstBreakup({
  taxAmount = 0,
  taxRate = 0,
  taxMode = 'INCLUSIVE',
  studioStateCode = '27',
  customerGstNo = '',
} = {}) {
  const safeTax = Math.max(0, Math.round(Number(taxAmount || 0)));
  const safeRate = taxMode === 'NONE' ? 0 : Math.max(0, Number(taxRate || 0));
  const custGst = String(customerGstNo || '').trim().toUpperCase();
  const studioState = String(studioStateCode || '27').trim().slice(0, 2);
  const custState = /^[0-9]{2}/.test(custGst) ? custGst.slice(0, 2) : '';
  const isInterState = Boolean(custState && studioState && custState !== studioState);

  if (safeRate <= 0 || taxMode === 'NONE') {
    return {
      isInterState: false,
      cgstRate: 0,
      cgstAmount: 0,
      sgstRate: 0,
      sgstAmount: 0,
      igstRate: 0,
      igstAmount: 0,
      totalTax: 0,
    };
  }

  if (isInterState) {
    return {
      isInterState: true,
      cgstRate: 0,
      cgstAmount: 0,
      sgstRate: 0,
      sgstAmount: 0,
      igstRate: safeRate,
      igstAmount: safeTax,
      totalTax: safeTax,
    };
  }

  const halfRate = Math.round((safeRate / 2) * 100) / 100;
  const cgstAmount = Math.round(safeTax / 2);
  const sgstAmount = safeTax - cgstAmount;
  return {
    isInterState: false,
    cgstRate: halfRate,
    cgstAmount,
    sgstRate: halfRate,
    sgstAmount,
    igstRate: 0,
    igstAmount: 0,
    totalTax: safeTax,
  };
}

// Spec §5: Job status transition validation.
export function canMoveJobStatus(fromStatus, toStatus, { itemCount = 0, hasActiveInvoice = false, isAdmin = false } = {}) {
  if (fromStatus === toStatus) return { allowed: false, reason: 'Job is already in this status.' };
  if (fromStatus === 'OPEN' && toStatus === 'WIP') {
    if (itemCount < 1) return { allowed: false, reason: 'Add at least 1 service or product before starting work.' };
    return { allowed: true, reason: '' };
  }
  if (fromStatus === 'WIP' && toStatus === 'COMPLETE') {
    if (itemCount < 1) return { allowed: false, reason: 'Add at least 1 service or product before completing.' };
    return { allowed: true, reason: '' };
  }
  if ((fromStatus === 'OPEN' || fromStatus === 'WIP') && toStatus === 'CANCELLED') {
    if (hasActiveInvoice) return { allowed: false, reason: 'Void or delete the active invoice before cancelling this job.' };
    return { allowed: true, reason: '' };
  }
  if (fromStatus === 'COMPLETE' && toStatus === 'WIP') {
    if (!isAdmin) return { allowed: false, reason: 'Only Admin can reopen a completed job.' };
    if (hasActiveInvoice) return { allowed: false, reason: 'Void or delete the active invoice before reopening.' };
    return { allowed: true, reason: '' };
  }
  if (fromStatus === 'OPEN' && toStatus === 'COMPLETE') {
    if (itemCount < 1) return { allowed: false, reason: 'Add at least 1 service or product before completing.' };
    return { allowed: true, reason: '' };
  }
  return { allowed: false, reason: `Cannot move job from ${fromStatus} to ${toStatus}.` };
}

// Spec §6.9: Determine invoice payment status.
export function getPaymentStatus({ grandTotal, paidAmount, isVoid = false }) {
  if (isVoid) return 'VOID';
  if (paidAmount <= 0) return 'UNPAID';
  if (paidAmount < grandTotal) return 'PARTIAL';
  return 'PAID';
}

// Spec §6.1: Resolve rate for a service based on vehicle segment (Small/Medium/Large/X-Large).
export function resolveServiceRate(service, segment = 'MEDIUM') {
  if (!service) return 0;
  if (service.pricingType === 'PER_SEGMENT') {
    const norm = normalizeSegment(segment);
    const segPrice = service.segmentPrices?.[norm];
    return Number.isFinite(Number(segPrice)) ? Number(segPrice) : 0;
  }
  return Number.isFinite(Number(service.basePrice)) ? Number(service.basePrice) : 0;
}

// Spec §4.3: Validate service/treatment/product master input.
export function validateServiceInput(input) {
  const errors = {};
  const name = (input.name || '').trim();
  const category = (input.category || 'Other').trim();
  const pricingType = (input.pricingType || 'FIXED').trim().toUpperCase();
  const itemKind = (input.itemKind || 'SERVICE').trim().toUpperCase();

  if (name.length < 2 || name.length > 80) {
    errors.name = 'Name must be between 2 and 80 characters.';
  }
  if (!PRICING_TYPES.includes(pricingType)) {
    errors.pricingType = 'Select a valid pricing type.';
  }

  let basePrice = 0;
  const segmentPrices = { SMALL: 0, MEDIUM: 0, LARGE: 0, XLARGE: 0 };

  if (pricingType === 'PER_SEGMENT') {
    for (const seg of SEGMENTS) {
      const parsed = parseRupeesToPaise(input.segmentPrices?.[seg] ?? '0');
      if (parsed === null) {
        errors[`seg_${seg}`] = `Invalid price for ${SEGMENT_LABELS[seg] || seg}.`;
      } else {
        segmentPrices[seg] = parsed;
      }
    }
  } else {
    const parsed = parseRupeesToPaise(input.basePrice ?? '0');
    if (parsed === null) {
      errors.basePrice = 'Enter a valid non-negative price (max 2 decimals).';
    } else {
      basePrice = parsed;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      name,
      category: category || 'Other',
      itemKind: itemKind === 'PRODUCT' ? 'PRODUCT' : 'SERVICE',
      pricingType,
      basePrice,
      segmentPrices,
      isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
    },
  };
}

// Build a clean wa.me URL for sharing an invoice text summary on WhatsApp.
// Accepts 10-digit Indian mobile numbers (auto-prefixed with 91) or full international digits.
export function buildWhatsAppUrl(rawPhone, message) {
  const cleaned = String(rawPhone || '').replace(/\D/g, '');
  let targetDigits = '';
  if (cleaned.length === 10) {
    targetDigits = `91${cleaned}`;
  } else if (cleaned.length === 11 && cleaned.startsWith('0')) {
    targetDigits = `91${cleaned.slice(1)}`;
  } else if (cleaned.length >= 11 && cleaned.length <= 15) {
    targetDigits = cleaned;
  }
  const encodedText = encodeURIComponent(String(message || ''));
  return targetDigits
    ? `https://wa.me/${targetDigits}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

// Build a formatted WhatsApp invoice summary matching the Quotation Maker PDF breakdown.
export function buildInvoiceWhatsAppMessage(inv, settings = {}, formatters = {}) {
  const fmtMoney = formatters.formatRupees || ((p) => `₹${(Number(p || 0) / 100).toFixed(2)}`);
  const fmtDate = formatters.formatDateIST || ((d) => String(d || '—'));

  const businessName = settings?.businessName || '3M CAR CARE STUDIO AUNDH-BALEWADI';
  const lines = [`*${businessName}*`];
  if (settings?.address) lines.push(settings.address);
  const contactParts = [];
  if (settings?.phone) contactParts.push(`Ph: ${settings.phone}`);
  if (settings?.gstNo) contactParts.push(`GSTIN: ${settings.gstNo}`);
  if (contactParts.length > 0) lines.push(contactParts.join(' | '));

  lines.push('');
  lines.push(`*TAX INVOICE: ${inv.invoiceNo || ''}*`);
  lines.push(`Date: ${fmtDate(inv.invoiceDate)} | Status: ${inv.paymentStatus || 'UNPAID'}`);
  if (inv.customerSnapshot?.name) {
    lines.push(`Customer: ${inv.customerSnapshot.name}`);
  }
  if (inv.customerSnapshot?.gstNo) {
    lines.push(`Customer GSTIN: ${inv.customerSnapshot.gstNo}`);
  }
  const productsOnly = isProductsOnlyInvoice(inv);
  if (!productsOnly && inv.vehicleSnapshot) {
    const vehName = `${inv.vehicleSnapshot.make || ''} ${inv.vehicleSnapshot.model || ''}`.trim();
    const vehLine = [vehName, inv.vehicleSnapshot.regNo].filter(Boolean).join(' · ');
    if (vehLine) lines.push(`Vehicle: ${vehLine}`);
  }

  lines.push('');
  const waHeading = getInvoiceSectionHeading(inv);
  lines.push(`*${waHeading === 'PRODUCTS' ? 'Products' : waHeading === 'SERVICE / TREATMENT & PRODUCTS' ? 'Services / Treatments & Products' : 'Services / Treatments'}:*`);
  const items = inv.itemsSnapshot || [];
  items.forEach((it, idx) => {
    const qtyLabel =
      it.pricingTypeSnapshot === 'PER_SQFT' ? `${it.sqft} sq ft` : `Qty ${it.qty || 1}`;
    const discNote = it.discountAmount
      ? it.discountType === 'PERCENT'
        ? `, Disc ${it.discountValue}% (-${fmtMoney(it.discountAmount)})`
        : `, Disc -${fmtMoney(it.discountAmount)}`
      : '';
    lines.push(
      `${idx + 1}. ${formatInvoiceItemName(it, inv.vehicleSnapshot?.segment)} (${qtyLabel} × ${fmtMoney(it.rate)}${discNote}) = *${fmtMoney(it.amount)}*`
    );
  });

  const grossSub =
    inv.grossSubtotal ??
    items.reduce((s, it) => s + (it.grossAmount ?? it.amount ?? 0), 0);
  const lineDisc =
    inv.lineDiscountTotal ??
    items.reduce((s, it) => s + (it.discountAmount || 0), 0);
  const invDisc = inv.discountAmount || 0;
  const afterDisc = Math.max(0, (inv.subtotal ?? 0) - invDisc);
  const hasAnyDisc = lineDisc > 0 || invDisc > 0;
  const taxableValue =
    inv.taxableValue ??
    (inv.taxMode === 'INCLUSIVE'
      ? Math.round(afterDisc / (1 + Number(inv.taxRate || 0) / 100))
      : afterDisc);

  lines.push('');
  lines.push(`Gross Amount: ${fmtMoney(lineDisc > 0 ? grossSub : inv.subtotal)}`);
  if (lineDisc > 0) lines.push(`Line Discount: -${fmtMoney(lineDisc)}`);
  if (invDisc > 0) lines.push(`Invoice Discount: -${fmtMoney(invDisc)}`);
  if (hasAnyDisc) lines.push(`Discounted Amount: ${fmtMoney(afterDisc)}`);
  if (inv.taxMode !== 'NONE') {
    lines.push(`Taxable Value: ${fmtMoney(taxableValue)}`);
    lines.push(
      `GST @ ${inv.taxRate}% (${inv.taxMode === 'INCLUSIVE' ? 'included' : 'added'}): ${fmtMoney(inv.taxAmount)}`
    );
  }
  if (inv.roundOff) lines.push(`Round-off: ${fmtMoney(inv.roundOff)}`);
  lines.push(`*Grand Total: ${fmtMoney(inv.grandTotal)}*`);
  lines.push(`Paid: ${fmtMoney(inv.paidAmount || 0)}`);
  lines.push(`*Balance Due: ${fmtMoney(inv.balance || 0)}*`);

  if (settings?.upiId) {
    lines.push('');
    lines.push(`UPI ID for payment: ${settings.upiId}`);
  }

  const footerLine =
    inv.taxMode === 'EXCLUSIVE'
      ? `GST @ ${inv.taxRate}% added extra on taxable value.`
      : inv.taxMode === 'NONE'
        ? 'No GST applied.'
        : settings?.footerText || 'The above mentioned price is inclusive of GST';
  lines.push('');
  lines.push(footerLine);
  lines.push('Thank you for choosing 3M Car Care Studio!');

  return lines.join('\n');
}
