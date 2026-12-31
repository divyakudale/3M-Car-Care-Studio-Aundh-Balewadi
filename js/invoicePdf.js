// 1:1 replica A4 Tax Invoice PDF generator matching the uploaded K.K.Autoshine / 3M Car Care Studio invoice PDFs.
// Single-page fit for normal invoices (Maruti Pawade style); natural 2-page flow for 4+ items (Aakash Soor style),
// with zero URLs, headers, or footers.
import { jsPDF } from 'jspdf';
import { formatDateIST } from './format.js';
import { computeGstBreakup, toPlainDocNumber } from './models.js';
import { STUDIO_LOGO_DATA_URL } from './logoData.js';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const LEFT = 34.482;
const RIGHT = 560.798;
const TABLE_W = RIGHT - LEFT; // 526.316 pt
const CENTER_X = PAGE_W / 2;

const TEXT_COLOR = [51, 51, 51]; // 0.200 0.200 0.200 rg
const GRAY_FILL = [219, 219, 219]; // 0.859 0.859 0.859 rg
const WHITE = [255, 255, 255];

function pdfAmt(paise) {
  const safePaise = Number.isFinite(Number(paise)) ? Math.round(Number(paise)) : 0;
  return (safePaise / 100).toFixed(2);
}

function pdfQty(it) {
  if (it.pricingTypeSnapshot === 'PER_SQFT') {
    return Number(it.sqft || 0).toFixed(4);
  }
  return String(it.qty || 1);
}

export function getInvoicePdfFilename(inv) {
  const safeNo = String(inv?.invoiceNo || `Invoice-${inv?.id || 'draft'}`).replace(/[^A-Za-z0-9_-]+/g, '_');
  return `${safeNo}.pdf`;
}

// Draw a single solid, seamless gray highlight bar with no white dividing lines or anti-aliasing seams.
function drawGrayCells(doc, topY, height) {
  doc.setFillColor(...GRAY_FILL);
  doc.rect(LEFT, topY, TABLE_W, height + 0.35, 'F');
}

// Render bold label immediately followed by normal value on the same baseline, optionally centered around cx.
function drawCenteredLabelVal(doc, cx, baselineY, label, value, labelSize = 11.25, valSize = 10.5) {
  doc.setFont('times', 'bold');
  doc.setFontSize(labelSize);
  const lw = doc.getTextWidth(label);
  doc.setFont('times', 'normal');
  doc.setFontSize(valSize);
  const vw = doc.getTextWidth(value);
  const startX = cx - (lw + vw) / 2;
  doc.setTextColor(...TEXT_COLOR);
  doc.setFont('times', 'bold');
  doc.setFontSize(labelSize);
  doc.text(label, startX, baselineY);
  doc.setFont('times', 'normal');
  doc.setFontSize(valSize);
  doc.text(value, startX + lw, baselineY);
}

export function buildInvoicePdfDoc(inv, payments = [], settings = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: [PAGE_W, PAGE_H] });

  function drawVoidWatermark() {
    if (inv.paymentStatus !== 'VOID') return;
    doc.saveGraphicsState();
    doc.setFont('times', 'bold');
    doc.setFontSize(72);
    doc.setTextColor(220, 38, 38);
    if (typeof doc.GState === 'function') {
      doc.setGState(new doc.GState({ opacity: 0.12 }));
    }
    doc.text('VOID', CENTER_X, PAGE_H / 2, { align: 'center', angle: 30 });
    doc.restoreGraphicsState();
  }

  function ensureSpace(currentY, neededPt) {
    if (currentY + neededPt <= PAGE_H - 22) return currentY;
    doc.addPage();
    drawVoidWatermark();
    return 40;
  }

  drawVoidWatermark();
  doc.setTextColor(...TEXT_COLOR);

  // 1. Exact 3M CAR CARE STUDIO+ Logo (original PDF: 228.663 x 45.000 at x=183.309, pdf_y=767.044)
  try {
    doc.addImage(STUDIO_LOGO_DATA_URL, 'PNG', 183.309, PAGE_H - (767.044 + 45.0), 228.663, 45.0);
  } catch {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('3M CAR CARE STUDIO', CENTER_X, 58, { align: 'center' });
  }

  // 2. Centered Firm Letterhead (exact pt baselines from original PDF)
  const rawLegalName = String(settings?.legalName || '').trim();
  const legalName =
    !rawLegalName || rawLegalName.toUpperCase() === 'K.K.PUBLICITY'
      ? 'K.K.Autoshine'
      : rawLegalName;
  doc.setFont('times', 'bold');
  doc.setFontSize(12.6);
  doc.setTextColor(...TEXT_COLOR);
  doc.text(legalName, CENTER_X, PAGE_H - 742.366, { align: 'center' });

  const addr =
    settings?.address ||
    '3M Car care Studio Aundh-Balewadi, Sr.No 157/158 Kalamkar Corner, near Jupiter Hospital, Opposite Rutupurna Society, Baner, Pune 411045, PUNE - 411045';
  doc.setFont('times', 'normal');
  doc.setFontSize(9.03);
  const addrLines = doc.splitTextToSize(addr, 505);
  const addrStartBaseline = PAGE_H - 730.835;
  addrLines.slice(0, 3).forEach((ln, idx) => {
    doc.text(ln, CENTER_X, addrStartBaseline + idx * 10.836, { align: 'center' });
  });
  const addrShift = Math.max(0, addrLines.length - 2) * 10.836;

  drawCenteredLabelVal(doc, CENTER_X, PAGE_H - 706.868 + addrShift, 'Phone :', ` ${settings?.phone || ''}`);
  drawCenteredLabelVal(doc, CENTER_X, PAGE_H - 693.355 + addrShift, 'StateCode :', ` ${settings?.stateCode || '27'}`);
  drawCenteredLabelVal(doc, CENTER_X, PAGE_H - 679.842 + addrShift, 'PAN :', settings?.panNo ? ` ${settings.panNo}` : '');
  drawCenteredLabelVal(doc, CENTER_X, PAGE_H - 666.342 + addrShift, 'GSTN :', settings?.gstNo ? ` ${settings.gstNo}` : '');

  // TAX INVOICE heading & centered Invoice / Job numbers
  doc.setFont('times', 'bold');
  doc.setFontSize(11.25);
  doc.text('TAX INVOICE', CENTER_X, PAGE_H - 640.229 + addrShift, { align: 'center' });

  drawCenteredLabelVal(doc, CENTER_X, PAGE_H - 614.129 + addrShift, 'Tax Invoice No :', toPlainDocNumber(inv.invoiceNo));
  drawCenteredLabelVal(doc, CENTER_X, PAGE_H - 600.616 + addrShift, 'Job No : ', toPlainDocNumber(inv.jobNoSnapshot) || '-');

  // 3. Two-Column Customer & Vehicle Block (exact coordinates)
  const leftX = 35.232;
  const rightX = 403.863;

  function drawMeta(x, baselineY, label, value, boldVal = false, valSize = 10.5) {
    doc.setFont('times', 'bold');
    doc.setFontSize(11.25);
    doc.text(label, x, baselineY);
    const lw = doc.getTextWidth(label);
    doc.setFont('times', boldVal ? 'bold' : 'normal');
    doc.setFontSize(boldVal ? 11.25 : valSize);
    const maxW = x < rightX ? rightX - x - lw - 10 : RIGHT - x - lw;
    const textVal = String(value || '');
    if (textVal) {
      const lines = doc.splitTextToSize(textVal, Math.max(40, maxW));
      doc.text(lines[0], x + lw, baselineY);
    }
  }

  const invDateStr = inv.invoiceDate ? `${formatDateIST(inv.invoiceDate)}.` : '';
  const custAddr = inv.customerSnapshot?.address ? inv.customerSnapshot.address : ',,';
  drawMeta(leftX, PAGE_H - 572.832 + addrShift, 'Date:', invDateStr, false, 10.5);
  drawMeta(leftX, PAGE_H - 553.448 + addrShift, 'Name:', inv.customerSnapshot?.name || '', true, 11.25);
  drawMeta(leftX, PAGE_H - 534.077 + addrShift, 'Phone-no:', inv.customerSnapshot?.phone || '', false, 10.5);
  drawMeta(leftX, PAGE_H - 514.700 + addrShift, 'Email:', inv.customerSnapshot?.email || '', false, 10.5);
  drawMeta(leftX, PAGE_H - 495.420 + addrShift, 'Address:', custAddr, false, 10.5);
  drawMeta(leftX, PAGE_H - 476.237 + addrShift, 'GST:', inv.customerSnapshot?.gstNo || '', false, 10.5);

  drawMeta(rightX, PAGE_H - 572.930 + addrShift, 'Make:', inv.vehicleSnapshot?.make || '', false, 11.25);
  drawMeta(rightX, PAGE_H - 553.552 + addrShift, 'Model:', inv.vehicleSnapshot?.model || '', false, 11.25);
  drawMeta(rightX, PAGE_H - 534.175 + addrShift, 'Reg-no:', inv.vehicleSnapshot?.regNo || '', false, 11.25);
  drawMeta(
    rightX,
    PAGE_H - 514.797 + addrShift,
    'Odometer:',
    inv.odometerSnapshot ? ` ${inv.odometerSnapshot}` : ' -',
    false,
    11.25
  );

  // 4. SERVICE / TREATMENT Heading & Table
  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);
  doc.text('SERVICE / TREATMENT', CENTER_X, PAGE_H - 463.456 + addrShift, { align: 'center' });

  const svcCells = [
    { key: 'item', label: 'Item', x: 34.482, w: 131.632 },
    { key: 'hsn', label: 'HSN/SAC', x: 166.115, w: 67.670 },
    { key: 'qty', label: 'Qty', x: 233.785, w: 63.332 },
    { key: 'price', label: 'Price', x: 297.117, w: 63.140 },
    { key: 'tax', label: 'Tax %', x: 360.256, w: 63.107 },
    { key: 'disc', label: 'Discount', x: 423.363, w: 73.400 },
    { key: 'final', label: 'Final Price', x: 496.764, w: 64.034 },
  ];

  let yTop = PAGE_H - 460.921 + addrShift; // 380.97 pt

  function drawServiceHeader(atY) {
    drawGrayCells(doc, atY, 24.839, svcCells);
    doc.setFont('times', 'bold');
    doc.setFontSize(11.25);
    doc.setTextColor(...TEXT_COLOR);
    const baseline = atY + 16.453;
    svcCells.forEach((c) => {
      doc.text(c.label, c.x + c.w / 2, baseline, { align: 'center' });
    });
    return atY + 24.839;
  }

  yTop = drawServiceHeader(yTop);

  const items = inv.itemsSnapshot || [];
  const defaultHsn = settings?.defaultHsnSac || '998729';
  const taxRateNum = inv.taxMode === 'NONE' ? 0 : Number(inv.taxRate || 0);

  items.forEach((it) => {
    doc.setFont('times', 'normal');
    doc.setFontSize(11.25);
    const descLines = doc.splitTextToSize(String(it.serviceNameSnapshot || ''), 124);
    // Exact natural pitch from Aakash Soor reference PDF: 32.67pt for 2-line items
    const rowH = Math.max(24, descLines.length * 12.2 + 8.3);

    if (yTop + rowH > PAGE_H - 135) {
      doc.addPage();
      drawVoidWatermark();
      yTop = drawServiceHeader(36);
    }

    const midY = yTop + rowH / 2 + 3.5;
    const firstLineY = midY - ((descLines.length - 1) * 12.2) / 2;

    doc.setTextColor(...TEXT_COLOR);
    doc.setFont('times', 'normal');
    doc.setFontSize(11.25);
    descLines.forEach((ln, i) => {
      doc.text(ln, 38.067, firstLineY + i * 12.2);
    });

    doc.text(String(it.hsnSac || defaultHsn), svcCells[1].x + svcCells[1].w / 2, midY, { align: 'center' });

    const qtyText = pdfQty(it);
    doc.setFontSize(it.pricingTypeSnapshot === 'PER_SQFT' ? 7.5 : 11.25);
    doc.text(qtyText, svcCells[2].x + svcCells[2].w / 2, it.pricingTypeSnapshot === 'PER_SQFT' ? midY - 1.2 : midY, {
      align: 'center',
    });

    doc.setFontSize(11.25);
    doc.text(pdfAmt(it.rate), svcCells[3].x + svcCells[3].w / 2, midY, { align: 'center' });
    doc.text(`${taxRateNum}%`, svcCells[4].x + svcCells[4].w / 2, midY, { align: 'center' });

    const discText = it.discountAmount
      ? it.discountType === 'PERCENT'
        ? Number(it.discountValue || 0).toFixed(2)
        : `Rs.${pdfAmt(it.discountAmount)}`
      : '0.00';
    doc.setFontSize(discText.length > 8 ? 8.5 : 11.25);
    doc.text(discText, svcCells[5].x + svcCells[5].w / 2, midY, { align: 'center' });

    doc.setFontSize(11.25);
    doc.text(pdfAmt(it.amount), RIGHT - 4.5, midY, { align: 'right' });

    yTop += rowH;
  });

  // Service Total row (white background, matching original PDF!)
  const invDisc = inv.discountAmount || 0;
  const afterDisc = Math.max(0, (inv.subtotal ?? 0) - invDisc);
  const taxableValue =
    inv.taxableValue ??
    (inv.taxMode === 'INCLUSIVE'
      ? Math.round(afterDisc / (1 + taxRateNum / 100))
      : afterDisc);

  yTop += 4;
  yTop = ensureSpace(yTop, 22);
  doc.setFont('times', 'bold');
  doc.setFontSize(11.25);
  doc.setTextColor(...TEXT_COLOR);
  doc.text('Total', 38.067, yTop + 12);
  doc.text(pdfAmt(inv.subtotal), RIGHT - 4.5, yTop + 12, { align: 'right' });
  yTop += 20;

  // 5. GST Breakup Table (exact cell widths from original PDF)
  const gst = computeGstBreakup({
    taxAmount: inv.taxAmount || 0,
    taxRate: taxRateNum,
    taxMode: inv.taxMode,
    studioStateCode: settings?.stateCode || '27',
    customerGstNo: inv.customerSnapshot?.gstNo || '',
  });

  const taxCells = [
    { x: 34.482, w: 55.524, lines: ['Amount'] },
    { x: 90.006, w: 41.451, lines: ['CGST', '%'] },
    { x: 131.458, w: 57.216, lines: ['CGST', 'Amt'] },
    { x: 188.673, w: 45.111, lines: ['SGST', '%'] },
    { x: 233.785, w: 94.921, lines: ['SGST Amt'] },
    { x: 328.706, w: 63.097, lines: ['IGST %'] },
    { x: 391.803, w: 104.961, lines: ['IGST Amt'] },
    { x: 496.764, w: 64.034, lines: ['Tax'] },
  ];

  yTop = ensureSpace(yTop, 90);
  drawGrayCells(doc, yTop, 32.669, taxCells);
  doc.setFont('times', 'bold');
  doc.setFontSize(11.25);
  doc.setTextColor(...TEXT_COLOR);
  taxCells.forEach((c) => {
    const cx = c.x + c.w / 2;
    if (c.lines.length === 1) {
      doc.text(c.lines[0], cx, yTop + 20.368, { align: 'center' });
    } else {
      doc.text(c.lines[0], cx, yTop + 13.618, { align: 'center' });
      doc.text(c.lines[1], cx, yTop + 27.118, { align: 'center' });
    }
  });
  yTop += 32.669;

  // GST data row
  doc.setFont('times', 'normal');
  doc.setFontSize(11.25);
  const gstMidY = yTop + 15.2;
  doc.text(pdfAmt(taxableValue), taxCells[0].x + taxCells[0].w / 2, gstMidY, { align: 'center' });
  doc.text(`${gst.cgstRate} %`, taxCells[1].x + taxCells[1].w / 2, gstMidY, { align: 'center' });
  doc.text(pdfAmt(gst.cgstAmount), taxCells[2].x + taxCells[2].w / 2, gstMidY, { align: 'center' });
  doc.text(`${gst.sgstRate} %`, taxCells[3].x + taxCells[3].w / 2, gstMidY, { align: 'center' });
  doc.text(pdfAmt(gst.sgstAmount), taxCells[4].x + taxCells[4].w / 2, gstMidY, { align: 'center' });
  doc.text(`${gst.igstRate} %`, taxCells[5].x + taxCells[5].w / 2, gstMidY, { align: 'center' });
  doc.text(pdfAmt(gst.igstAmount), taxCells[6].x + taxCells[6].w / 2, gstMidY, { align: 'center' });
  doc.text(pdfAmt(gst.totalTax), RIGHT - 4.5, gstMidY, { align: 'right' });
  yTop += 24.8;

  // 6. Shaded Summary Rows (exact heights & cells from original PDF!)
  const summaryTotalRowCells = [
    { x: 34.482, w: 131.632 },
    { x: 166.115, w: 67.670 },
    { x: 233.785, w: 63.332 },
    { x: 297.117, w: 94.686 },
    { x: 391.803, w: 68.135 },
    { x: 459.938, w: 100.860 },
  ];

  // Taxable Total row (gray!)
  drawGrayCells(doc, yTop, 19.169, summaryTotalRowCells);
  doc.setFont('times', 'bold');
  doc.setFontSize(11.25);
  doc.setTextColor(...TEXT_COLOR);
  doc.text('Total', 38.067, yTop + 13.618);
  doc.text(pdfAmt(taxableValue), RIGHT - 4.5, yTop + 13.618, { align: 'right' });
  yTop += 19.169 + 5.67;

  function drawSummaryRow(label, value, { height = 19.169, labelSize = 11.25, mergedLeft = false } = {}) {
    yTop = ensureSpace(yTop, height + 4);
    const cells = mergedLeft
      ? [
          { x: 34.482, w: 262.634 },
          { x: 297.117, w: 94.686 },
          { x: 391.803, w: 68.135 },
          { x: 459.938, w: 100.860 },
        ]
      : summaryTotalRowCells;
    drawGrayCells(doc, yTop, height, cells);
    doc.setFont('times', 'bold');
    doc.setTextColor(...TEXT_COLOR);
    doc.setFontSize(labelSize);
    doc.text(label, 38.067, yTop + (labelSize > 12 ? 15.774 : 13.618));
    doc.setFontSize(11.25);
    doc.text(value, RIGHT - 4.5, yTop + (labelSize > 12 ? 14.968 : 13.618), { align: 'right' });
    yTop += height;
  }

  // Match reference PDFs: clean 4-row summary rounded to whole rupees when sum matches grandTotal exactly.
  const roundedTaxable = Math.round(taxableValue / 100) * 100;
  const roundedTax = Math.round((inv.taxAmount || 0) / 100) * 100;
  const canUseWholeSummary = roundedTaxable + roundedTax === inv.grandTotal;

  if (invDisc > 0) {
    drawSummaryRow('Invoice Discount', `-${pdfAmt(invDisc)}`);
  }
  drawSummaryRow('Net Total', pdfAmt(inv.grandTotal), { mergedLeft: true });
  drawSummaryRow('Total Amount Without Tax', pdfAmt(canUseWholeSummary ? roundedTaxable : taxableValue));
  drawSummaryRow('Total Tax Amount', pdfAmt(canUseWholeSummary ? roundedTax : inv.taxAmount));
  if (!canUseWholeSummary && inv.roundOff) {
    drawSummaryRow('Round-off', pdfAmt(inv.roundOff));
  }
  drawSummaryRow('Total Amount Payable', pdfAmt(inv.grandTotal), {
    height: 21.869,
    labelSize: 13.5,
    mergedLeft: true,
  });

  if ((inv.paidAmount || 0) > 0 && (inv.balance || 0) > 0) {
    drawSummaryRow('Amount Paid', pdfAmt(inv.paidAmount));
    drawSummaryRow('Balance Due', pdfAmt(inv.balance));
  }

  // 7. Payments Section (exact coordinates & font sizes from reference PDFs)
  yTop += 12;
  yTop = ensureSpace(yTop, 62);
  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(...TEXT_COLOR);
  doc.text('Payments', 43.736, yTop + 9.5);
  yTop += 13.5;

  const payCells = [
    { x: 34.482, w: 131.632, label: 'Payment Option', size: 11.25 },
    { x: 166.115, w: 67.670, label: 'Number', size: 11.25 },
    { x: 233.785, w: 94.921, label: 'Amount', size: 11.25 },
    { x: 328.706, w: 94.658, label: 'Paid On', size: 11.25 },
    { x: 423.363, w: 73.400, label: 'Date', size: 11.25 },
    { x: 496.764, w: 64.034, label: 'Name', size: 9.03 },
  ];

  drawGrayCells(doc, yTop, 24.839, payCells);
  doc.setFont('times', 'bold');
  doc.setTextColor(...TEXT_COLOR);
  payCells.forEach((c) => {
    doc.setFontSize(c.size);
    doc.text(c.label, c.x + c.w / 2, yTop + (c.size < 10 ? 15.656 : 16.453), { align: 'center' });
  });
  yTop += 24.839;

  if (payments.length === 0) {
    doc.setFont('times', 'normal');
    doc.setFontSize(11.25);
    doc.text('No payments recorded yet.', 37.317, yTop + 20);
    yTop += 30;
  } else {
    payments.forEach((p) => {
      doc.setFont('times', 'normal');
      doc.setFontSize(11.25);
      const nameClean = String(inv.customerSnapshot?.name || '').replace(/^(Mr\.|Mrs\.|Ms\.)\s*/i, '').replace(/\.$/, '');
      const nameLines = doc.splitTextToSize(nameClean, 56);
      const rowH = Math.max(24, nameLines.length * 12.5 + 8);
      yTop = ensureSpace(yTop, rowH + 4);
      const midY = yTop + rowH / 2 + 3.5;

      doc.text(String(p.type === 'REFUND' ? `${p.mode} (R)` : p.mode || ''), 37.317, midY);
      if (p.upiRef) {
        doc.setFontSize(8.5);
        doc.text(String(p.upiRef), payCells[1].x + payCells[1].w / 2, midY, { align: 'center' });
        doc.setFontSize(11.25);
      }
      doc.text(
        p.type === 'REFUND' ? `-${pdfAmt(p.amount)}` : pdfAmt(p.amount),
        payCells[2].x + payCells[2].w / 2,
        midY,
        { align: 'center' }
      );
      doc.text(formatDateIST(p.paidAt), payCells[4].x + payCells[4].w / 2, midY, { align: 'center' });

      const nameFirstY = midY - ((nameLines.length - 1) * 12.5) / 2;
      nameLines.forEach((ln, i) => {
        doc.text(ln, payCells[5].x + payCells[5].w / 2, nameFirstY + i * 12.5, { align: 'center' });
      });

      yTop += rowH;
    });
  }

  // 8. Signature line — stays on Page 1 for 1–3 items (Maruti Pawade style),
  // moves cleanly to Page 2 for 4+ items (Aakash Soor style), with NO URLs/footers.
  let sigY;
  if (yTop + 34 <= PAGE_H - 22) {
    sigY = Math.min(Math.max(yTop + 28, PAGE_H - 90.813), PAGE_H - 36);
  } else {
    doc.addPage();
    drawVoidWatermark();
    sigY = 61.6;
  }
  doc.setFont('times', 'normal');
  doc.setFontSize(11.25);
  doc.setTextColor(...TEXT_COLOR);
  doc.text('Authorised Signatory___________________    Customer Signature: ____________________', 86.236, sigY);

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
