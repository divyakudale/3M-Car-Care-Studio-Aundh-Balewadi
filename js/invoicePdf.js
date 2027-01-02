// A4 Tax Invoice PDF generator matching the uploaded View_Invoice_MH14NV2439_f108dff1.pdf style:
// clean sans-serif (Helvetica matching DejaVuSansCondensed), #333333 text, seamless solid #dbdbdb bars
// (zero white lines), K.K.AUTOSHINE branding, plain numeric Invoice/Job numbers, 1-page fit for normal
// invoices (2 pages naturally for 4+ items), and zero HTTP links or browser footers.
import { jsPDF } from 'jspdf';
import { formatDateIST } from './format.js';
import { computeGstBreakup, formatInvoiceItemName, getInvoiceSectionHeading, isProductsOnlyInvoice, toPlainDocNumber } from './models.js';
import { STUDIO_LOGO_DATA_URL } from './logoData.js';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const LEFT = 33.73;
const RIGHT = 561.54;
const TABLE_W = RIGHT - LEFT; // 527.81 pt
const CENTER_X = PAGE_W / 2;

const TEXT_COLOR = [51, 51, 51]; // #333333 (0.200 0.200 0.200 rg)
const GRAY_FILL = [219, 219, 219]; // #dbdbdb (0.859 0.859 0.859 rg)

function pdfAmt(paise) {
  const safePaise = Number.isFinite(Number(paise)) ? Math.round(Number(paise)) : 0;
  return (safePaise / 100).toFixed(2);
}

function pdfQty(it) {
  if (it.pricingTypeSnapshot === 'PER_SQFT') {
    return Number(it.sqft || 0).toFixed(4);
  }
  return Number(it.qty || 1).toFixed(4);
}

export function getInvoicePdfFilename(inv) {
  const safeNo = String(toPlainDocNumber(inv?.invoiceNo) || `Invoice-${inv?.id || 'draft'}`).replace(
    /[^A-Za-z0-9_-]+/g,
    '_'
  );
  return `${safeNo}.pdf`;
}

// Draw a single solid, seamless #dbdbdb bar with zero white dividing lines or hairline seams.
function drawSolidGrayBar(doc, topY, height) {
  doc.setFillColor(...GRAY_FILL);
  doc.rect(LEFT, topY, TABLE_W, height + 0.35, 'F');
}

// Render bold label immediately followed by normal value on the same baseline, centered around cx.
function drawCenteredLabelVal(doc, cx, baselineY, label, value, labelSize = 11.25, valSize = 10.5) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(labelSize);
  const lw = doc.getTextWidth(label);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(valSize);
  const vw = doc.getTextWidth(value);
  const startX = cx - (lw + vw) / 2;
  doc.setTextColor(...TEXT_COLOR);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(labelSize);
  doc.text(label, startX, baselineY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(valSize);
  doc.text(value, startX + lw, baselineY);
}

export function buildInvoicePdfDoc(inv, payments = [], settings = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: [PAGE_W, PAGE_H] });

  function drawVoidWatermark() {
    if (inv.paymentStatus !== 'VOID') return;
    doc.saveGraphicsState();
    doc.setFont('helvetica', 'bold');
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

  // 1. Exact 3M CAR CARE STUDIO+ Logo (centered, 228.66 x 45.00 pt)
  const logoTop = 14;
  try {
    doc.addImage(STUDIO_LOGO_DATA_URL, 'PNG', 183.31, logoTop, 228.66, 45.0);
  } catch {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('3M CAR CARE STUDIO', CENTER_X, logoTop + 28, { align: 'center' });
  }

  // 2. Centered Firm Letterhead (exact font sizes & vertical rhythm from View_Invoice_MH14NV2439_f108dff1.pdf)
  const rawLegalName = String(settings?.legalName || '').trim();
  const legalName =
    !rawLegalName || ['K.K.PUBLICITY', 'K.K.AUTOSHINE'].includes(rawLegalName.toUpperCase())
      ? 'K.K.AUTOSHINE'
      : rawLegalName;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.6);
  doc.setTextColor(...TEXT_COLOR);
  doc.text(legalName, CENTER_X, 76, { align: 'center' });

  const addr =
    settings?.address ||
    '3M Car care Studio Aundh-Balewadi, Sr.No 157/158 Kalamkar Corner, near Jupiter Hospital, Opposite Rutupurna Society, Baner, Pune 411045, PUNE - 411045';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.03);
  const addrLines = doc.splitTextToSize(addr, 505);
  const addrStartBaseline = 88.5;
  addrLines.slice(0, 3).forEach((ln, idx) => {
    doc.text(ln, CENTER_X, addrStartBaseline + idx * 10.8, { align: 'center' });
  });
  const addrShift = Math.max(0, addrLines.length - 2) * 10.8;

  drawCenteredLabelVal(doc, CENTER_X, 112 + addrShift, 'Phone :', ` ${settings?.phone || ''}`);
  drawCenteredLabelVal(doc, CENTER_X, 125.5 + addrShift, 'StateCode :', ` ${settings?.stateCode || '27'}`);
  drawCenteredLabelVal(doc, CENTER_X, 139 + addrShift, 'PAN :', settings?.panNo ? ` ${settings.panNo}` : '');
  drawCenteredLabelVal(doc, CENTER_X, 152.5 + addrShift, 'GSTN :', settings?.gstNo ? ` ${settings.gstNo}` : '');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.25);
  doc.text('TAX INVOICE', CENTER_X, 178 + addrShift, { align: 'center' });

  const productsOnly = isProductsOnlyInvoice(inv);
  const plainJobNo = toPlainDocNumber(inv.jobNoSnapshot);

  drawCenteredLabelVal(doc, CENTER_X, 203.5 + addrShift, 'Tax Invoice No : ', toPlainDocNumber(inv.invoiceNo));
  let metaTop = 244 + addrShift;
  if (!productsOnly || plainJobNo) {
    drawCenteredLabelVal(doc, CENTER_X, 217 + addrShift, 'Job No : ', plainJobNo || '-');
  } else {
    metaTop = 232 + addrShift;
  }

  // 3. Two-Column Customer & Vehicle Block (exact right-column x = 426.2 from reference PDF)
  const leftX = LEFT;
  const rightX = 426.2;

  function drawMeta(x, baselineY, label, value, { boldVal = false, valSize = 10.5, wrap = false, fullWidth = false } = {}) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.25);
    doc.text(label, x, baselineY);
    const lw = doc.getTextWidth(label);
    doc.setFont('helvetica', boldVal ? 'bold' : 'normal');
    doc.setFontSize(boldVal ? 11.25 : valSize);
    const maxW = fullWidth || x >= rightX ? RIGHT - x - lw : rightX - x - lw - 12;
    const textVal = String(value || '');
    if (textVal) {
      const lines = doc.splitTextToSize(textVal, Math.max(40, maxW));
      if (wrap && lines.length > 1) {
        doc.text(lines[0], x + lw, baselineY);
        doc.text(lines.slice(1).join(' '), x, baselineY + 13);
        return 13;
      }
      doc.text(lines[0], x + lw, baselineY);
    }
    return 0;
  }

  const invDateStr = inv.invoiceDate ? `${formatDateIST(inv.invoiceDate)}.` : '';
  const custAddr = inv.customerSnapshot?.address ? inv.customerSnapshot.address : ',,';
  drawMeta(leftX, metaTop, 'Date:', invDateStr, { valSize: 10.5, fullWidth: productsOnly });
  drawMeta(leftX, metaTop + 21, 'Name:', inv.customerSnapshot?.name || '', { boldVal: true, valSize: 11.25, fullWidth: productsOnly });
  drawMeta(leftX, metaTop + 42, 'Phone-no:', inv.customerSnapshot?.phone || '', { valSize: 10.5, fullWidth: productsOnly });
  drawMeta(leftX, metaTop + 61.5, 'Email:', inv.customerSnapshot?.email || '', { valSize: 10.5, fullWidth: productsOnly });
  drawMeta(leftX, metaTop + 81, 'Address:', custAddr, { valSize: 10.5, fullWidth: productsOnly });
  drawMeta(leftX, metaTop + 100.5, 'GST:', inv.customerSnapshot?.gstNo || '', { valSize: 10.5, fullWidth: productsOnly });

  if (!productsOnly) {
    let rY = metaTop;
    rY += drawMeta(rightX, rY, 'Make:', inv.vehicleSnapshot?.make || '', { valSize: 10.5 });
    rY += 21;
    rY += drawMeta(rightX, rY, 'Model:', inv.vehicleSnapshot?.model || '', { valSize: 10.5, wrap: true });
    rY += 21;
    drawMeta(rightX, rY, 'Reg-no:', inv.vehicleSnapshot?.regNo || '', { valSize: 10.5 });
    drawMeta(
      rightX,
      rY + 19.5,
      'Odometer:',
      inv.odometerSnapshot ? ` ${inv.odometerSnapshot}` : ' -',
      { valSize: 10.5 }
    );
  }

  // 4. SERVICE / TREATMENT / PRODUCTS Heading & Table (seamless solid #dbdbdb header)
  const svcHeadingY = metaTop + 114;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(getInvoiceSectionHeading(inv), CENTER_X, svcHeadingY, { align: 'center' });

  // Column widths summing to 527.81 pt (clean sans-serif proportions matching reference PDF)
  const svcCells = [
    { label: 'Item', x: LEFT, w: 140.0 },
    { label: 'HSN/SAC', x: LEFT + 140.0, w: 66.0 },
    { label: 'Qty', x: LEFT + 206.0, w: 61.0 },
    { label: 'Price', x: LEFT + 267.0, w: 62.0 },
    { label: 'Tax %', x: LEFT + 329.0, w: 54.0 },
    { label: 'Discount', x: LEFT + 383.0, w: 66.0 },
    { label: 'Final Price', x: LEFT + 449.0, w: 78.81 },
  ];

  let yTop = svcHeadingY + 4;

  function drawServiceHeader(atY) {
    drawSolidGrayBar(doc, atY, 24.84);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...TEXT_COLOR);
    const baseline = atY + 16.0;
    svcCells.forEach((c) => {
      doc.text(c.label, c.x + c.w / 2, baseline, { align: 'center' });
    });
    return atY + 24.84;
  }

  yTop = drawServiceHeader(yTop);

  const items = inv.itemsSnapshot || [];
  const defaultHsn = settings?.defaultHsnSac || '998729';
  const taxRateNum = inv.taxMode === 'NONE' ? 0 : Number(inv.taxRate || 0);

  items.forEach((it) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    const displayName = formatInvoiceItemName(it, inv.vehicleSnapshot?.segment);
    const descLines = doc.splitTextToSize(displayName, 132);
    const rowH = Math.max(24, descLines.length * 12.2 + 8.3);

    if (yTop + rowH > PAGE_H - 140) {
      doc.addPage();
      drawVoidWatermark();
      yTop = drawServiceHeader(36);
    }

    const midY = yTop + rowH / 2 + 3.4;
    const firstLineY = midY - ((descLines.length - 1) * 12.2) / 2;

    doc.setTextColor(...TEXT_COLOR);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    descLines.forEach((ln, i) => {
      doc.text(ln, LEFT + 4, firstLineY + i * 12.2);
    });

    doc.text(String(it.hsnSac || defaultHsn), svcCells[1].x + svcCells[1].w / 2, midY, { align: 'center' });

    const qtyText = pdfQty(it);
    doc.setFontSize(qtyText.length > 7 ? 8.5 : 10.5);
    doc.text(qtyText, svcCells[2].x + svcCells[2].w / 2, midY, { align: 'center' });

    doc.setFontSize(10.5);
    doc.text(pdfAmt(it.rate), svcCells[3].x + svcCells[3].w / 2, midY, { align: 'center' });
    doc.text(`${taxRateNum}%`, svcCells[4].x + svcCells[4].w / 2, midY, { align: 'center' });

    const discText = it.discountAmount
      ? it.discountType === 'PERCENT'
        ? Number(it.discountValue || 0).toFixed(2)
        : `Rs.${pdfAmt(it.discountAmount)}`
      : '0.00';
    doc.setFontSize(discText.length > 8 ? 8.5 : 10.5);
    doc.text(discText, svcCells[5].x + svcCells[5].w / 2, midY, { align: 'center' });

    doc.setFontSize(10.5);
    doc.text(pdfAmt(it.amount), RIGHT - 4, midY, { align: 'right' });

    yTop += rowH;
  });

  // Service Total row (white background)
  const invDisc = inv.discountAmount || 0;
  const afterDisc = Math.max(0, (inv.subtotal ?? 0) - invDisc);
  const taxableValue =
    inv.taxableValue ??
    (inv.taxMode === 'INCLUSIVE'
      ? Math.round(afterDisc / (1 + taxRateNum / 100))
      : afterDisc);

  yTop += 4;
  yTop = ensureSpace(yTop, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.25);
  doc.setTextColor(...TEXT_COLOR);
  doc.text('Total', LEFT + 4, yTop + 12.5);
  doc.text(pdfAmt(inv.subtotal), RIGHT - 4, yTop + 12.5, { align: 'right' });
  yTop += 20;

  // 5. GST Breakup Table (exact column widths from View_Invoice_MH14NV2439_f108dff1.pdf)
  const gst = computeGstBreakup({
    taxAmount: inv.taxAmount || 0,
    taxRate: taxRateNum,
    taxMode: inv.taxMode,
    studioStateCode: settings?.stateCode || '27',
    customerGstNo: inv.customerSnapshot?.gstNo || '',
  });

  const taxCells = [
    { x: LEFT, w: 66.71, lines: ['Amount'] },
    { x: LEFT + 66.71, w: 44.47, lines: ['CGST', '%'] },
    { x: LEFT + 111.18, w: 66.70, lines: ['CGST Amt'] },
    { x: LEFT + 177.88, w: 44.46, lines: ['SGST', '%'] },
    { x: LEFT + 222.34, w: 90.18, lines: ['SGST Amt'] },
    { x: LEFT + 312.52, w: 60.09, lines: ['IGST %'] },
    { x: LEFT + 372.61, w: 95.05, lines: ['IGST Amt'] },
    { x: LEFT + 467.66, w: 60.15, lines: ['Tax'] },
  ];

  yTop = ensureSpace(yTop, 88);
  drawSolidGrayBar(doc, yTop, 32.67);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...TEXT_COLOR);
  taxCells.forEach((c) => {
    const cx = c.x + c.w / 2;
    if (c.lines.length === 1) {
      doc.text(c.lines[0], cx, yTop + 19.8, { align: 'center' });
    } else {
      doc.text(c.lines[0], cx, yTop + 13.5, { align: 'center' });
      doc.text(c.lines[1], cx, yTop + 26.5, { align: 'center' });
    }
  });
  yTop += 32.67;

  // GST data row
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  const gstMidY = yTop + 15.2;
  doc.text(pdfAmt(taxableValue), taxCells[0].x + taxCells[0].w / 2, gstMidY, { align: 'center' });
  doc.text(`${gst.cgstRate} %`, taxCells[1].x + taxCells[1].w / 2, gstMidY, { align: 'center' });
  doc.text(pdfAmt(gst.cgstAmount), taxCells[2].x + taxCells[2].w / 2, gstMidY, { align: 'center' });
  doc.text(`${gst.sgstRate} %`, taxCells[3].x + taxCells[3].w / 2, gstMidY, { align: 'center' });
  doc.text(pdfAmt(gst.sgstAmount), taxCells[4].x + taxCells[4].w / 2, gstMidY, { align: 'center' });
  doc.text(`${gst.igstRate} %`, taxCells[5].x + taxCells[5].w / 2, gstMidY, { align: 'center' });
  doc.text(pdfAmt(gst.igstAmount), taxCells[6].x + taxCells[6].w / 2, gstMidY, { align: 'center' });
  doc.text(pdfAmt(gst.totalTax), RIGHT - 4, gstMidY, { align: 'right' });
  yTop += 24.8;

  // Taxable Total row (seamless solid #dbdbdb bar)
  drawSolidGrayBar(doc, yTop, 19.17);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.25);
  doc.setTextColor(...TEXT_COLOR);
  doc.text('Total', LEFT + 4, yTop + 13.5);
  doc.text(pdfAmt(taxableValue), RIGHT - 4, yTop + 13.5, { align: 'right' });
  yTop += 19.17 + 5.67;

  // 6. Seamless Solid #dbdbdb Summary Block (zero internal white lines!)
  function drawSummaryRow(label, value, { height = 19.17, labelSize = 11.25 } = {}) {
    yTop = ensureSpace(yTop, height + 4);
    drawSolidGrayBar(doc, yTop, height);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...TEXT_COLOR);
    doc.setFontSize(labelSize);
    doc.text(label, LEFT + 4, yTop + (labelSize > 12 ? 15.6 : 13.5));
    doc.setFontSize(11.25);
    doc.text(value, RIGHT - 4, yTop + (labelSize > 12 ? 15.0 : 13.5), { align: 'right' });
    yTop += height;
  }

  const roundedTaxable = Math.round(taxableValue / 100) * 100;
  const roundedTax = Math.round((inv.taxAmount || 0) / 100) * 100;
  const canUseWholeSummary = roundedTaxable + roundedTax === inv.grandTotal;

  if (invDisc > 0) {
    drawSummaryRow('Invoice Discount', `-${pdfAmt(invDisc)}`);
  }
  drawSummaryRow('Net Total', pdfAmt(inv.grandTotal));
  drawSummaryRow('Total Amount Without Tax', pdfAmt(canUseWholeSummary ? roundedTaxable : taxableValue));
  drawSummaryRow('Total Tax Amount', pdfAmt(canUseWholeSummary ? roundedTax : inv.taxAmount));
  if (!canUseWholeSummary && inv.roundOff) {
    drawSummaryRow('Round-off', pdfAmt(inv.roundOff));
  }
  drawSummaryRow('Total Amount Payable', pdfAmt(inv.grandTotal), {
    height: 21.87,
    labelSize: 13.5,
  });

  if ((inv.paidAmount || 0) > 0 && (inv.balance || 0) > 0) {
    drawSummaryRow('Amount Paid', pdfAmt(inv.paidAmount));
    drawSummaryRow('Balance Due', pdfAmt(inv.balance));
  }

  // 7. Payments Section (exact column widths from View_Invoice_MH14NV2439_f108dff1.pdf)
  yTop += 12;
  yTop = ensureSpace(yTop, 62);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(...TEXT_COLOR);
  doc.text('Payments', LEFT + 4, yTop + 9.5);
  yTop += 13.5;

  const payCells = [
    { x: LEFT, w: 155.65, label: 'Payment Option', size: 10.5 },
    { x: LEFT + 155.65, w: 66.69, label: 'Number', size: 10.5 },
    { x: LEFT + 222.34, w: 90.18, label: 'Amount', size: 10.5 },
    { x: LEFT + 312.52, w: 90.14, label: 'Paid On', size: 10.5 },
    { x: LEFT + 402.66, w: 65.00, label: 'Date', size: 10.5 },
    { x: LEFT + 467.66, w: 60.15, label: 'Name', size: 9.03 },
  ];

  drawSolidGrayBar(doc, yTop, 24.84);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...TEXT_COLOR);
  payCells.forEach((c) => {
    doc.setFontSize(c.size);
    doc.text(c.label, c.x + c.w / 2, yTop + (c.size < 10 ? 15.6 : 16.0), { align: 'center' });
  });
  yTop += 24.84;

  if (payments.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.text('No payments recorded yet.', LEFT + 4, yTop + 20);
    yTop += 30;
  } else {
    const distinctModes = new Set(
      payments.filter((x) => x.type !== 'REFUND').map((x) => String(x.mode || '').toUpperCase())
    );
    payments.forEach((p) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      const isSplitPayment = Boolean(p.isSplit) || (payments.length > 1 && distinctModes.size > 1);
      const nameClean = isSplitPayment
        ? ''
        : String(inv.customerSnapshot?.name || '')
            .replace(/^(Mr\.|Mrs\.|Ms\.)\s*/i, '')
            .replace(/^\.+|\.+$/g, '')
            .trim();
      const nameLines = nameClean ? doc.splitTextToSize(nameClean, 56) : [];
      const rowH = Math.max(22, nameLines.length * 12.2 + 7);
      yTop = ensureSpace(yTop, rowH + 4);
      const midY = yTop + rowH / 2 + 3.4;

      const modeText = String(p.mode || '').toUpperCase() === 'CASH' ? 'Cash' : String(p.mode || '');
      doc.text(p.type === 'REFUND' ? `${modeText} (R)` : modeText, LEFT + 4, midY);
      if (p.upiRef) {
        doc.setFontSize(8.5);
        doc.text(String(p.upiRef), payCells[1].x + payCells[1].w / 2, midY, { align: 'center' });
        doc.setFontSize(10.5);
      }
      doc.text(
        p.type === 'REFUND' ? `-${pdfAmt(p.amount)}` : pdfAmt(p.amount),
        payCells[2].x + payCells[2].w / 2,
        midY,
        { align: 'center' }
      );
      doc.text(formatDateIST(p.paidAt), payCells[4].x + payCells[4].w / 2, midY, { align: 'center' });

      if (nameLines.length > 0) {
        const nameFirstY = midY - ((nameLines.length - 1) * 12.2) / 2;
        nameLines.forEach((ln, i) => {
          doc.text(ln, payCells[5].x + payCells[5].w / 2, nameFirstY + i * 12.2, { align: 'center' });
        });
      }

      yTop += rowH;
    });
  }

  // 8. Signature line — stays on Page 1 for normal invoices, moves cleanly to Page 2 for 4+ items.
  // No HTTP URLs, no Facebook links, no computer-generated footer line.
  let sigY;
  if (yTop + 34 <= PAGE_H - 22) {
    sigY = Math.min(Math.max(yTop + 28, PAGE_H - 86), PAGE_H - 36);
  } else {
    doc.addPage();
    drawVoidWatermark();
    sigY = 61.6;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(...TEXT_COLOR);
  doc.text('Authorised Signatory___________________    Customer Signature: ____________________', 86, sigY);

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
