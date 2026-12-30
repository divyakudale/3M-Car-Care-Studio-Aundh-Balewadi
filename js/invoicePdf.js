// Real A4 Tax Invoice PDF generator using jsPDF (bundled locally, works offline & in iframes).
import { jsPDF } from 'jspdf';
import { formatDateIST, formatDateTimeIST } from './format.js';

function pdfRupees(paise) {
  const safePaise = Number.isFinite(Number(paise)) ? Math.round(Number(paise)) : 0;
  const negative = safePaise < 0;
  const absPaise = Math.abs(safePaise);
  const rupees = Math.floor(absPaise / 100);
  const remPaise = String(absPaise % 100).padStart(2, '0');
  const formatted = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(rupees);
  return `${negative ? '-' : ''}Rs. ${formatted}.${remPaise}`;
}

export function getInvoicePdfFilename(inv) {
  const safeNo = String(inv?.invoiceNo || `Invoice-${inv?.id || 'draft'}`).replace(/[^A-Za-z0-9_-]+/g, '_');
  return `${safeNo}.pdf`;
}

function getStatusColors(status) {
  if (status === 'PAID') return { bg: [220, 252, 231], fg: [22, 101, 52] };
  if (status === 'PARTIAL') return { bg: [254, 243, 199], fg: [146, 64, 14] };
  if (status === 'VOID') return { bg: [241, 245, 249], fg: [71, 85, 105] };
  return { bg: [254, 226, 226], fg: [153, 27, 27] };
}

export function buildInvoicePdfDoc(inv, payments = [], settings = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const margin = 14;
  const contentW = pageW - margin * 2; // 182mm

  // Column x positions & widths for the line-items table
  const col = {
    num: margin + 2,
    desc: margin + 10,
    descW: 68,
    qty: margin + 96,
    rate: margin + 123,
    disc: margin + 150,
    amt: margin + contentW - 2,
  };

  function drawVoidWatermark() {
    if (inv.paymentStatus !== 'VOID') return;
    doc.saveGraphicsState();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(72);
    doc.setTextColor(220, 38, 38);
    if (typeof doc.GState === 'function') {
      doc.setGState(new doc.GState({ opacity: 0.12 }));
    }
    doc.text('VOID', pageW / 2, pageH / 2, { align: 'center', angle: 30 });
    doc.restoreGraphicsState();
  }

  function ensureSpace(currentY, neededMm) {
    if (currentY + neededMm <= pageH - 22) return currentY;
    doc.addPage();
    drawVoidWatermark();
    return margin + 4;
  }

  // Top brand stripe
  doc.setFillColor(214, 40, 40);
  doc.rect(0, 0, pageW, 3.2, 'F');

  drawVoidWatermark();

  let y = 14;

  // Header left: Studio details
  const businessName = settings?.businessName || '3M CAR CARE STUDIO AUNDH-BALEWADI';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(15, 23, 42);
  const nameLines = doc.splitTextToSize(businessName, 112);
  doc.text(nameLines, margin, y);
  let leftY = y + nameLines.length * 5.2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(71, 85, 105);
  if (settings?.address) {
    const addrLines = doc.splitTextToSize(settings.address, 112);
    doc.text(addrLines, margin, leftY);
    leftY += addrLines.length * 4.2;
  }
  const studioMeta = [
    settings?.phone ? `Ph: ${settings.phone}` : '',
    settings?.gstNo ? `GSTIN: ${settings.gstNo}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  if (studioMeta) {
    doc.text(studioMeta, margin, leftY);
    leftY += 4.2;
  }

  // Header right: Tax Invoice title & invoice metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(214, 40, 40);
  doc.text('TAX INVOICE', pageW - margin, y, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(String(inv.invoiceNo || ''), pageW - margin, y + 6, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Date: ${formatDateIST(inv.invoiceDate)}`, pageW - margin, y + 11.2, { align: 'right' });

  y = Math.max(leftY, y + 15) + 4;

  // Header divider
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(margin, y, pageW - margin, y);
  y += 6;

  // 3-column metadata strip: Billed To | Vehicle Details | Payment Status
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('BILLED TO', margin, y);
  doc.text('VEHICLE DETAILS', margin + 74, y);
  doc.text('PAYMENT STATUS', margin + 138, y);

  let custY = y + 4.8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(String(inv.customerSnapshot?.name || '—'), margin, custY);
  custY += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (inv.customerSnapshot?.phone) {
    doc.text(String(inv.customerSnapshot.phone), margin, custY);
    custY += 4;
  }
  if (inv.customerSnapshot?.address) {
    const cAddr = doc.splitTextToSize(inv.customerSnapshot.address, 68);
    doc.text(cAddr, margin, custY);
    custY += cAddr.length * 3.9;
  }
  if (inv.customerSnapshot?.gstNo) {
    doc.text(`GSTIN: ${inv.customerSnapshot.gstNo}`, margin, custY);
    custY += 4;
  }

  let vehY = y + 4.8;
  const vehName = inv.vehicleSnapshot
    ? `${inv.vehicleSnapshot.make || ''} ${inv.vehicleSnapshot.model || ''}`.trim() || '—'
    : '—';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(vehName, margin + 74, vehY);
  vehY += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (inv.vehicleSnapshot?.regNo) {
    doc.text(String(inv.vehicleSnapshot.regNo).toUpperCase(), margin + 74, vehY);
    vehY += 4;
  }

  // Payment status badge
  const statusText = String(inv.paymentStatus || 'UNPAID');
  const badgeCol = getStatusColors(statusText);
  doc.setFillColor(...badgeCol.bg);
  doc.roundedRect(margin + 138, y + 2, 26, 6.2, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...badgeCol.fg);
  doc.text(statusText, margin + 151, y + 6.2, { align: 'center' });

  y = Math.max(custY, vehY, y + 12) + 6;

  // Items Table Header
  function drawTableHeader(atY) {
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, atY, contentW, 8, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.rect(margin, atY, contentW, 8, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text('#', col.num, atY + 5.2);
    doc.text('Service / Treatment / Product', col.desc, atY + 5.2);
    doc.text('Qty / SqFt', col.qty, atY + 5.2, { align: 'right' });
    doc.text('Rate', col.rate, atY + 5.2, { align: 'right' });
    doc.text('Disc', col.disc, atY + 5.2, { align: 'right' });
    doc.text('Amount', col.amt, atY + 5.2, { align: 'right' });
    return atY + 8;
  }

  y = drawTableHeader(y);

  const items = inv.itemsSnapshot || [];
  items.forEach((it, idx) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const descLines = doc.splitTextToSize(String(it.serviceNameSnapshot || ''), col.descW);
    const rowH = Math.max(7.5, descLines.length * 4 + 3.4);

    if (y + rowH > pageH - 28) {
      doc.addPage();
      drawVoidWatermark();
      y = drawTableHeader(margin + 2);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentW, rowH, 'F');
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, y + rowH, margin + contentW, y + rowH);

    doc.setTextColor(71, 85, 105);
    doc.text(String(idx + 1), col.num, y + 5);

    doc.setTextColor(15, 23, 42);
    doc.text(descLines, col.desc, y + 5);

    const qtyText =
      it.pricingTypeSnapshot === 'PER_SQFT' ? `${it.sqft} sq ft` : String(it.qty || 1);
    doc.text(qtyText, col.qty, y + 5, { align: 'right' });
    doc.text(pdfRupees(it.rate), col.rate, y + 5, { align: 'right' });

    const discText = it.discountAmount
      ? it.discountType === 'PERCENT'
        ? `${it.discountValue}% (-${pdfRupees(it.discountAmount)})`
        : `-${pdfRupees(it.discountAmount)}`
      : '-';
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(discText.length > 14 ? 7.2 : 8.2);
    doc.text(discText, col.disc, y + 5, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfRupees(it.amount), col.amt, y + 5, { align: 'right' });

    y += rowH;
  });

  // Outer table side border for clean closure
  y += 6;

  // Compute Quotation Maker PDF breakdown
  const grossSub =
    inv.grossSubtotal ??
    items.reduce((s, it) => s + (it.grossAmount ?? it.amount ?? 0), 0);
  const lineDisc =
    inv.lineDiscountTotal ??
    items.reduce((s, it) => s + (it.discountAmount || 0), 0);
  const invDisc = inv.discountAmount || 0;
  const afterDisc = Math.max(0, (inv.subtotal ?? 0) - invDisc);
  const hasAnyDisc = lineDisc > 0 || invDisc > 0;
  const computedTaxable =
    inv.taxableValue ??
    (inv.taxMode === 'INCLUSIVE'
      ? Math.round(afterDisc / (1 + Number(inv.taxRate || 0) / 100))
      : afterDisc);

  const summaryRows = [
    { label: 'Gross Amount', value: pdfRupees(lineDisc > 0 ? grossSub : inv.subtotal) },
  ];
  if (lineDisc > 0) summaryRows.push({ label: 'Line Discount', value: `-${pdfRupees(lineDisc)}` });
  if (invDisc > 0) summaryRows.push({ label: 'Invoice Discount', value: `-${pdfRupees(invDisc)}` });
  if (hasAnyDisc) summaryRows.push({ label: 'Discounted Amount', value: pdfRupees(afterDisc) });
  if (inv.taxMode !== 'NONE') {
    summaryRows.push({ label: 'Taxable Value', value: pdfRupees(computedTaxable) });
    summaryRows.push({
      label: `GST @ ${inv.taxRate}% (${inv.taxMode === 'INCLUSIVE' ? 'included' : 'added'})`,
      value: pdfRupees(inv.taxAmount),
    });
  }
  if (inv.roundOff) summaryRows.push({ label: 'Round-off', value: pdfRupees(inv.roundOff) });
  summaryRows.push({ label: 'Grand Total', value: pdfRupees(inv.grandTotal), grand: true });
  summaryRows.push({ label: 'Paid', value: pdfRupees(inv.paidAmount || 0) });
  summaryRows.push({ label: 'Balance Due', value: pdfRupees(inv.balance || 0), bold: true });

  const boxH = summaryRows.length * 5.8 + 8;
  y = ensureSpace(y, boxH + 14);

  // Left note panel
  const footerLine =
    inv.taxMode === 'EXCLUSIVE'
      ? `GST @ ${inv.taxRate}% added extra on taxable value.`
      : inv.taxMode === 'NONE'
        ? 'No GST applied.'
        : settings?.footerText || 'The above mentioned price is inclusive of GST';

  let noteY = y + 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (settings?.upiId) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`UPI ID: ${settings.upiId}`, margin, noteY);
    noteY += 5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
  }
  const footLines = doc.splitTextToSize(footerLine, 84);
  doc.text(footLines, margin, noteY);
  noteY += footLines.length * 4 + 2;
  doc.text('Thank you for choosing 3M Car Care Studio.', margin, noteY);

  // Right Totals Box
  const boxX = margin + 96;
  const boxW = contentW - 96;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(boxX, y, boxW, boxH, 1.5, 1.5, 'FD');

  let ty = y + 5.5;
  summaryRows.forEach((row) => {
    if (row.grand) {
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.3);
      doc.line(boxX + 3, ty - 3.6, boxX + boxW - 3, ty - 3.6);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(row.label, boxX + 4, ty + 0.8);
      doc.text(row.value, boxX + boxW - 4, ty + 0.8, { align: 'right' });
      ty += 6.8;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(boxX + 3, ty - 4.2, boxX + boxW - 3, ty - 4.2);
    } else {
      doc.setFont('helvetica', row.bold ? 'bold' : 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(row.bold ? 15 : 71, row.bold ? 23 : 85, row.bold ? 42 : 105);
      doc.text(row.label, boxX + 4, ty);
      doc.text(row.value, boxX + boxW - 4, ty, { align: 'right' });
      ty += 5.5;
    }
  });

  y = Math.max(y + boxH, noteY + 2) + 8;

  // Payments Received table (when payments exist)
  if (payments.length > 0) {
    y = ensureSpace(y, 18 + payments.length * 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Payments Received', margin, y);
    y += 3.5;

    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.text('Date', margin + 2, y + 4.4);
    doc.text('Type', margin + 46, y + 4.4);
    doc.text('Mode', margin + 68, y + 4.4);
    doc.text('Reference / Reason', margin + 88, y + 4.4);
    doc.text('Amount', margin + contentW - 2, y + 4.4, { align: 'right' });
    y += 6.5;

    payments.forEach((p) => {
      y = ensureSpace(y, 7);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(51, 65, 85);
      doc.text(formatDateTimeIST(p.paidAt), margin + 2, y + 4.5);
      doc.text(String(p.type || ''), margin + 46, y + 4.5);
      doc.text(String(p.mode || ''), margin + 68, y + 4.5);
      const refText = doc.splitTextToSize(String(p.upiRef || p.reason || '-'), 60);
      doc.text(refText[0], margin + 88, y + 4.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(p.type === 'REFUND' ? 185 : 15, p.type === 'REFUND' ? 28 : 23, p.type === 'REFUND' ? 28 : 42);
      doc.text(
        p.type === 'REFUND' ? `-${pdfRupees(p.amount)}` : pdfRupees(p.amount),
        margin + contentW - 2,
        y + 4.5,
        { align: 'right' }
      );
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 6.5, margin + contentW, y + 6.5);
      y += 6.5;
    });
    y += 8;
  }

  // Signature block
  y = ensureSpace(y, 24);
  const sigY = Math.max(y + 10, pageH - 36);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(margin, sigY, margin + 52, sigY);
  doc.line(pageW - margin - 58, sigY, pageW - margin, sigY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Customer Signature', margin, sigY + 4.2);
  doc.text('Authorized Signatory', pageW - margin, sigY + 4.2, { align: 'right' });

  // Page numbering footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${inv.invoiceNo || 'Invoice'}  |  Page ${i} of ${totalPages}`,
      pageW / 2,
      pageH - 7,
      { align: 'center' }
    );
  }

  return doc;
}

export function createInvoicePdfBundle(inv, payments = [], settings = {}) {
  const filename = getInvoicePdfFilename(inv);
  const doc = buildInvoicePdfDoc(inv, payments, settings);
  const blob = doc.output('blob');
  const file =
    typeof File === 'function'
      ? new File([blob], filename, { type: 'application/pdf' })
      : null;
  return { doc, blob, file, filename };
}

export function downloadInvoicePdf(inv, payments = [], settings = {}) {
  const { doc, filename } = createInvoicePdfBundle(inv, payments, settings);
  doc.save(filename);
  return filename;
}

export function canSharePdfFile(file) {
  if (!file || typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}
