// Invoices Dashboard: Create, Edit, Delete (Void), View, Print A4, Payments (Cash/UPI) (Spec §4.6, §4.7, §6, §8.6, §8.7 + User Request).
import * as db from './db.js';
import { getRoleLabel, isAdmin } from './auth.js';
import {
  SEGMENTS,
  SEGMENT_LABELS,
  buildInvoiceWhatsAppMessage,
  buildWhatsAppUrl,
  calculateInvoiceTotals,
  calculateLineItemTotals,
  computeGstBreakup,
  formatInvoiceItemName,
  getFinancialYearCode,
  getInvoiceSectionHeading,
  getPaymentStatus,
  isProductItem,
  isProductsOnlyInvoice,
  normalizeRegNo,
  normalizeSegment,
  parseRupeesToPaise,
  resolveServiceRate,
  toPlainDocNumber,
} from './models.js';
import { attachCarModelAutocomplete, isKnownCarModel, saveCustomCarModel } from './carModels.js';
import { formatDateIST, formatDateTimeIST, formatPhoneDisplay, formatRupees, paiseToInputString, todayISODateIST } from './format.js';
import {
  el,
  clearNode,
  toast,
  openModal,
  closeModal,
  confirmDialog,
  withSubmitLock,
  renderEmptyState,
} from './ui.js';
import { canSharePdfFile, createInvoicePdfBundle, downloadInvoicePdf, getInvoicePdfFilename } from './invoicePdf.js';
import { STUDIO_LOGO_DATA_URL } from './logoData.js';

let invFilter = { status: 'ACTIVE', search: '' };

export function paymentBadgeClass(status) {
  if (status === 'PAID') return 'status-active';
  if (status === 'PARTIAL') return 'status-warn';
  if (status === 'VOID') return 'status-inactive';
  return 'status-danger';
}

export function createSvgIcon(pathData) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('class', 'btn-icon-svg');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', pathData);
  svg.appendChild(path);
  return svg;
}

export const WHATSAPP_PATH =
  'M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.82 14.07c-.24.68-1.42 1.3-1.96 1.38-.5.08-1.13.11-1.83-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.37-.14-.2-1.18-1.57-1.18-2.99 0-1.42.74-2.12 1.01-2.41.26-.29.58-.36.77-.36.19 0 .38 0 .55.01.18.01.41-.07.65.5.24.58.82 2 .89 2.14.07.15.12.32.02.51-.1.2-.14.32-.29.49-.14.17-.3.38-.43.51-.14.14-.29.3-.13.59.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.42.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.19-.29.38-.24.65-.14.26.1 1.68.79 1.97.94.29.14.48.22.55.34.07.12.07.69-.17 1.37z';
const PRINT_PATH =
  'M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z';

async function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for restricted iframe contexts
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

export const PDF_PATH =
  'M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z';
const DOWNLOAD_PATH =
  'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z';

async function handleSharePdfFile(file, inv, messageText) {
  try {
    await navigator.share({
      title: `Invoice ${inv.invoiceNo || ''}`.trim(),
      text: messageText,
      files: [file],
    });
    return true;
  } catch (err) {
    if (err && err.name === 'AbortError') return false;
    toast('Could not open file share — use Download PDF and attach it in WhatsApp.', 'error');
    return false;
  }
}

export function openInvoicePdfModal(inv, payments = [], settings = {}) {
  let bundle;
  try {
    bundle = createInvoicePdfBundle(inv, payments, settings);
  } catch (err) {
    toast(`Could not generate PDF: ${err.message}`, 'error');
    return;
  }

  const blobUrl = URL.createObjectURL(bundle.blob);
  const shareSupported = canSharePdfFile(bundle.file);
  const previewFrame = el('iframe', {
    className: 'pdf-preview-frame',
    src: blobUrl,
    title: `Invoice PDF ${bundle.filename}`,
  });

  const downloadLink = el(
    'a',
    {
      href: blobUrl,
      download: bundle.filename,
      className: 'btn btn-primary',
      onClick: () => toast(`Downloading ${bundle.filename}...`, 'success'),
    },
    [createSvgIcon(DOWNLOAD_PATH), el('span', { text: 'Download PDF' })]
  );

  const shareFileBtn = shareSupported
    ? el(
        'button',
        {
          type: 'button',
          className: 'btn btn-whatsapp',
          onClick: async () => {
            const msg = buildInvoiceWhatsAppMessage(inv, settings, { formatRupees, formatDateIST });
            await handleSharePdfFile(bundle.file, inv, msg);
          },
        },
        [createSvgIcon(WHATSAPP_PATH), el('span', { text: 'Share PDF File' })]
      )
    : null;

  const waBtn =
    inv.paymentStatus !== 'VOID'
      ? el(
          'button',
          {
            type: 'button',
            className: shareSupported ? 'btn btn-whatsapp-outline' : 'btn btn-whatsapp',
            onClick: () => openWhatsAppShareModal(inv, settings, { payments }),
          },
          [createSvgIcon(WHATSAPP_PATH), el('span', { text: 'Share on WhatsApp' })]
        )
      : null;

  const printBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn-secondary',
      onClick: () => {
        closeModal(false);
        setTimeout(() => window.print(), 120);
      },
    },
    [createSvgIcon(PRINT_PATH), el('span', { text: 'Print' })]
  );

  openModal({
    title: `Invoice PDF · ${bundle.filename}`,
    dialogClass: 'is-wide',
    onClose: () => {
      URL.revokeObjectURL(blobUrl);
    },
    body: el('div', { style: 'display: flex; flex-direction: column; gap: 10px;' }, [
      previewFrame,
      el('div', {
        className: 'muted-meta',
        text: 'If the preview above appears blank in your browser, click "Download PDF" below to save and open the generated A4 PDF file directly.',
      }),
    ]),
    footer: [printBtn, waBtn, shareFileBtn, downloadLink],
  });
}

export function openWhatsAppShareModal(inv, settings = {}, { payments = [], onPrint = null } = {}) {
  const initialPhone = inv.customerSnapshot?.phone || '';
  const initialMessage = buildInvoiceWhatsAppMessage(inv, settings, { formatRupees, formatDateIST });
  const pdfFilename = getInvoicePdfFilename(inv);

  let cachedBundle = null;
  function getBundle() {
    if (!cachedBundle) cachedBundle = createInvoicePdfBundle(inv, payments, settings);
    return cachedBundle;
  }
  let shareSupported = false;
  try {
    shareSupported = canSharePdfFile(getBundle().file);
  } catch {
    shareSupported = false;
  }

  const phoneIn = el('input', {
    type: 'tel',
    className: 'form-input mono',
    placeholder: '10-digit WhatsApp number (e.g. 9876543210)',
    value: initialPhone,
  });
  const phoneHint = el('div', { className: 'muted-meta', style: 'margin-top: 4px;' });
  const msgArea = el('textarea', {
    className: 'form-input wa-message-box',
    'aria-label': 'WhatsApp invoice message',
  });
  msgArea.value = initialMessage;

  const sendLink = el(
    'a',
    {
      href: buildWhatsAppUrl(initialPhone, initialMessage),
      target: '_blank',
      rel: 'noopener noreferrer',
      className: 'btn btn-whatsapp',
    },
    [createSvgIcon(WHATSAPP_PATH), el('span', { text: 'Send Text on WhatsApp' })]
  );

  function syncWhatsAppLink() {
    const raw = phoneIn.value.trim();
    const digits = raw.replace(/\D/g, '');
    sendLink.href = buildWhatsAppUrl(raw, msgArea.value);
    if (!raw) {
      phoneHint.textContent = 'No phone saved — clicking Send lets you pick a contact inside WhatsApp.';
    } else if (digits.length === 10 || (digits.length === 11 && digits.startsWith('0'))) {
      const ten = digits.length === 11 ? digits.slice(1) : digits;
      phoneHint.textContent = `Will open chat with +91 ${ten.slice(0, 5)} ${ten.slice(5)}.`;
    } else if (digits.length >= 11 && digits.length <= 15) {
      phoneHint.textContent = `Will open chat with +${digits}.`;
    } else {
      phoneHint.textContent = 'Enter a 10-digit mobile number (or leave blank to choose in WhatsApp).';
    }
  }

  syncWhatsAppLink();
  phoneIn.addEventListener('input', syncWhatsAppLink);
  msgArea.addEventListener('input', syncWhatsAppLink);

  const downloadPdfBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      onClick: () => {
        try {
          const fname = downloadInvoicePdf(inv, payments, settings);
          toast(`Downloaded ${fname}. Attach it in WhatsApp chat!`, 'success');
        } catch (err) {
          toast(`Could not download PDF: ${err.message}`, 'error');
        }
      },
    },
    [createSvgIcon(DOWNLOAD_PATH), el('span', { text: 'Download PDF' })]
  );

  const previewPdfBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      onClick: () => openInvoicePdfModal(inv, payments, settings),
    },
    [createSvgIcon(PDF_PATH), el('span', { text: 'Preview PDF' })]
  );

  const sharePdfBtn = shareSupported
    ? el(
        'button',
        {
          type: 'button',
          className: 'btn btn-whatsapp btn-sm',
          onClick: async () => {
            try {
              const bundle = getBundle();
              await handleSharePdfFile(bundle.file, inv, msgArea.value);
            } catch (err) {
              toast(`Could not share PDF: ${err.message}`, 'error');
            }
          },
        },
        [createSvgIcon(WHATSAPP_PATH), el('span', { text: 'Share PDF File' })]
      )
    : null;

  const copyBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: 'Copy Message',
    onClick: async () => {
      const copied = await copyTextToClipboard(msgArea.value);
      toast(copied ? 'Invoice message copied to clipboard.' : 'Could not copy automatically — please select and copy.', copied ? 'success' : 'error');
    },
  });

  const printBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn-secondary',
      onClick: () => {
        closeModal(false);
        if (onPrint) {
          onPrint();
        } else {
          window.location.hash = `#/invoices/${inv.id}?print=1`;
        }
      },
    },
    [createSvgIcon(PRINT_PATH), el('span', { text: 'Print' })]
  );

  openModal({
    title: `Share Invoice on WhatsApp · ${inv.invoiceNo}`,
    body: el('div', { className: 'form-grid' }, [
      el('div', { className: 'form-field is-full' }, [
        el('div', { className: 'wa-pdf-banner' }, [
          el('div', {}, [
            el('div', { style: 'font-weight: 700; font-size: 13px;', text: `Invoice PDF: ${pdfFilename}` }),
            el('div', {
              className: 'muted-meta',
              text: shareSupported
                ? 'Share the actual PDF file straight to WhatsApp, or download it first.'
                : 'WhatsApp links can only send text. Download the PDF here to attach it in the chat.',
            }),
          ]),
          el('div', { style: 'display: flex; flex-wrap: wrap; gap: 6px;' }, [
            previewPdfBtn,
            downloadPdfBtn,
            sharePdfBtn,
          ]),
        ]),
      ]),
      el('div', { className: 'form-field is-full' }, [
        el('label', { className: 'form-label', text: 'Customer WhatsApp Number' }),
        phoneIn,
        phoneHint,
      ]),
      el('div', { className: 'form-field is-full' }, [
        el('label', { className: 'form-label', text: 'Message Preview (editable)' }),
        msgArea,
      ]),
    ]),
    footer: [
      copyBtn,
      printBtn,
      sendLink,
    ],
  });
}

export async function deleteInvoiceRecord(inv, onDone = null) {
  if (inv.paymentStatus === 'VOID') {
    toast('Invoice is already voided/deleted.', 'info');
    return false;
  }
  if ((inv.paidAmount || 0) > 0) {
    toast(`Invoice ${inv.invoiceNo} has ${formatRupees(inv.paidAmount)} paid. Refund the payment before deleting/voiding.`, 'error');
    return false;
  }

  const jobLabel = toPlainDocNumber(inv.jobNoSnapshot);
  const msg = jobLabel
    ? `This marks invoice ${inv.invoiceNo} as VOID and retires linked job ${jobLabel}. Neither invoice number ${inv.invoiceNo} nor job number ${jobLabel} can ever be used again.`
    : `This marks ${inv.invoiceNo} as VOID so it is excluded from sales and active invoices. The invoice number stays permanently reserved and cannot be used again.`;

  const ok = await confirmDialog({
    title: `Delete / Void Invoice ${inv.invoiceNo}?`,
    message: msg,
    confirmLabel: 'Delete / Void',
    danger: true,
  });
  if (!ok) return false;

  try {
    const role = getRoleLabel().toUpperCase();
    const now = new Date().toISOString();
    await db.runTransaction(['invoices', 'jobs', 'auditLog'], 'readwrite', async (tx, req) => {
      const invStore = tx.objectStore('invoices');
      const currentInv = await req(invStore.get(inv.id));
      if (!currentInv) throw new Error('Invoice not found.');
      if (inv.updatedAt && currentInv.updatedAt && currentInv.updatedAt !== inv.updatedAt) {
        throw new Error('CONFLICT_UPDATED');
      }
      const nextInv = {
        ...currentInv,
        paymentStatus: 'VOID',
        voidReason: currentInv.voidReason || 'Deleted/voided by user',
        voidedAt: now,
        isDeleted: true,
        updatedAt: now,
      };
      await req(invStore.put(nextInv));
      await req(tx.objectStore('auditLog').add({
        entity: 'invoices',
        entityId: inv.id,
        action: 'UPDATE',
        oldValue: currentInv,
        newValue: nextInv,
        by: role,
        at: now,
      }));

      if (currentInv.jobId) {
        const jobStore = tx.objectStore('jobs');
        const linkedJob = await req(jobStore.get(currentInv.jobId));
        if (linkedJob && !linkedJob.isDeleted) {
          const nextJob = {
            ...linkedJob,
            status: 'CANCELLED',
            cancelReason: linkedJob.cancelReason || `Linked invoice ${currentInv.invoiceNo} deleted/voided`,
            isDeleted: true,
            deletedAt: now,
            updatedAt: now,
          };
          await req(jobStore.put(nextJob));
          await req(tx.objectStore('auditLog').add({
            entity: 'jobs',
            entityId: linkedJob.id,
            action: 'UPDATE',
            oldValue: linkedJob,
            newValue: nextJob,
            by: role,
            at: now,
          }));
        }
      }
    });
    toast(
      jobLabel
        ? `Invoice ${inv.invoiceNo} voided and job ${jobLabel} retired. Neither number can be reused.`
        : `Invoice ${inv.invoiceNo} deleted (marked VOID). Number permanently retired.`,
      'success'
    );
    if (onDone) await onDone();
    return true;
  } catch (err) {
    toast(`Could not delete invoice: ${err.message}`, 'error');
    return false;
  }
}

export async function renderInvoicesList(container) {
  clearNode(container);
  const [invoices, settings] = await Promise.all([db.getAll('invoices'), db.get('settings', 1)]);

  const activeInvoices = invoices.filter((i) => i.paymentStatus !== 'VOID' && !i.isDeleted);
  const totalSales = activeInvoices.reduce((s, i) => s + (i.grandTotal || 0), 0);
  const totalCollected = activeInvoices.reduce((s, i) => s + (i.paidAmount || 0), 0);
  const totalBalance = activeInvoices.reduce((s, i) => s + (i.balance || 0), 0);

  // Invoices Dashboard KPI strip
  container.appendChild(
    el('div', { className: 'kpi-strip' }, [
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Total Billed' }),
        el('div', { className: 'kpi-value', text: formatRupees(totalSales) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Collected' }),
        el('div', { className: 'kpi-value', style: 'color: var(--status-success);', text: formatRupees(totalCollected) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Balance Due' }),
        el('div', { className: 'kpi-value', style: totalBalance > 0 ? 'color: var(--status-danger);' : '', text: formatRupees(totalBalance) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Active Invoices' }),
        el('div', { className: 'kpi-value', text: String(activeInvoices.length) }),
      ]),
    ])
  );

  const searchIn = el('input', {
    type: 'search',
    className: 'search-input',
    placeholder: 'Search invoice no., customer, phone, vehicle...',
    value: invFilter.search,
  });

  const tabs = ['ACTIVE', 'UNPAID', 'PARTIAL', 'PAID', 'VOID'];
  const tabBtns = tabs.map((t) =>
    el('button', {
      type: 'button',
      className: `segmented-btn ${invFilter.status === t ? 'is-active' : ''}`,
      text: t === 'ACTIVE' ? 'Active' : t[0] + t.slice(1).toLowerCase(),
      onClick: () => {
        invFilter.status = t;
        tabBtns.forEach((b, idx) => b.classList.toggle('is-active', tabs[idx] === t));
        renderTable();
      },
    })
  );

  const listWrap = el('div');

  function renderTable() {
    clearNode(listWrap);
    const q = invFilter.search.trim().toLowerCase();
    const rows = invoices
      .filter((i) => {
        if (invFilter.status === 'ACTIVE') return i.paymentStatus !== 'VOID' && !i.isDeleted;
        if (invFilter.status === 'VOID') return i.paymentStatus === 'VOID' || i.isDeleted;
        return i.paymentStatus === invFilter.status && !i.isDeleted;
      })
      .filter((i) => {
        if (!q) return true;
        return (
          (i.invoiceNo || '').toLowerCase().includes(q) ||
          (i.customerSnapshot?.name || '').toLowerCase().includes(q) ||
          (i.customerSnapshot?.phone || '').includes(q) ||
          (i.vehicleSnapshot?.regNo || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.id - a.id);

    if (rows.length === 0) {
      listWrap.appendChild(
        renderEmptyState({
          title: 'No invoices found',
          text: 'Invoices created from jobs or customer profiles will appear here.',
        })
      );
      return;
    }

    listWrap.appendChild(
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Invoice No.' }),
              el('th', { text: 'Customer & Vehicle' }),
              el('th', { className: 'hide-mobile', text: 'Date' }),
              el('th', { className: 'text-right', text: 'Total' }),
              el('th', { className: 'text-right hide-mobile', text: 'Balance' }),
              el('th', { text: 'Status' }),
              el('th', { className: 'text-right', text: 'Actions' }),
            ]),
          ]),
          el(
            'tbody',
            {},
            rows.map((inv) =>
              el('tr', {}, [
                el('td', { className: 'mono', style: 'font-weight: 600;' }, [
                  el('a', { href: `#/invoices/${inv.id}`, text: inv.invoiceNo }),
                ]),
                el('td', {}, [
                  el('div', { style: 'font-weight: 600;', text: inv.customerSnapshot?.name || 'Customer' }),
                  el('div', {
                    className: 'muted-meta',
                    text: inv.vehicleSnapshot
                      ? `${inv.vehicleSnapshot.make || ''} ${inv.vehicleSnapshot.model || ''}${
                          inv.vehicleSnapshot.regNo ? ` · ${inv.vehicleSnapshot.regNo}` : ''
                        }`.trim()
                      : isProductsOnlyInvoice(inv)
                        ? 'Products only'
                        : '',
                  }),
                ]),
                el('td', { className: 'hide-mobile', text: formatDateIST(inv.invoiceDate) }),
                el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatRupees(inv.grandTotal) }),
                el('td', {
                  className: 'text-right tabular-nums hide-mobile',
                  style: inv.balance > 0 && inv.paymentStatus !== 'VOID' ? 'color: var(--status-danger);' : '',
                  text: formatRupees(inv.balance),
                }),
                el('td', {}, [el('span', { className: `status-tag ${paymentBadgeClass(inv.paymentStatus)}`, text: inv.paymentStatus })]),
                el('td', {}, [
                  el('div', { className: 'row-actions' }, [
                    el('button', {
                      type: 'button',
                      className: 'btn btn-secondary btn-sm',
                      text: 'View',
                      onClick: () => {
                        window.location.hash = `#/invoices/${inv.id}`;
                      },
                    }),
                    el(
                      'button',
                      {
                        type: 'button',
                        className: 'btn btn-secondary btn-sm',
                        title: 'Preview & download invoice PDF',
                        onClick: async () => {
                          const invPayments = await db.queryByIndex('payments', 'invoiceId', inv.id);
                          openInvoicePdfModal(inv, invPayments, settings);
                        },
                      },
                      [createSvgIcon(PDF_PATH), el('span', { className: 'hide-mobile', text: 'PDF' })]
                    ),
                    inv.paymentStatus !== 'VOID'
                      ? el(
                          'button',
                          {
                            type: 'button',
                            className: 'btn btn-whatsapp-outline btn-sm',
                            title: 'Share invoice on WhatsApp',
                            onClick: async () => {
                              const invPayments = await db.queryByIndex('payments', 'invoiceId', inv.id);
                              openWhatsAppShareModal(inv, settings, { payments: invPayments });
                            },
                          },
                          [createSvgIcon(WHATSAPP_PATH), el('span', { className: 'hide-mobile', text: 'WhatsApp' })]
                        )
                      : null,
                    inv.paymentStatus !== 'VOID'
                      ? el('button', {
                          type: 'button',
                          className: 'btn btn-ghost btn-sm hide-mobile',
                          text: 'Edit',
                          onClick: () => {
                            window.location.hash = `#/invoices/${inv.id}/edit`;
                          },
                        })
                      : null,
                    inv.paymentStatus !== 'VOID'
                      ? el('button', {
                          type: 'button',
                          className: 'btn btn-ghost btn-sm hide-mobile',
                          style: 'color: var(--status-danger);',
                          text: 'Delete',
                          onClick: () => deleteInvoiceRecord(inv, () => renderInvoicesList(container)),
                        })
                      : null,
                  ]),
                ]),
              ])
            )
          ),
        ]),
      ])
    );
  }

  searchIn.addEventListener('input', () => {
    invFilter.search = searchIn.value;
    renderTable();
  });

  container.appendChild(
    el('div', { className: 'toolbar' }, [
      el('div', { className: 'toolbar-group' }, [
        el('div', { className: 'search-input-wrap' }, [searchIn]),
        el('div', { className: 'segmented', style: 'overflow-x: auto;' }, tabBtns),
      ]),
    ])
  );
  container.appendChild(listWrap);
  renderTable();
}

function renderSimpleInvoiceForm(
  container,
  {
    isEdit,
    productsOnly = false,
    existingInv = null,
    sourceJob = null,
    initialItems = [],
    query = {},
    customers = [],
    vehicles = [],
    services = [],
    settings = {},
  }
) {
  const activeCustomers = customers
    .filter((c) => !c.isDeleted && c.isActive !== false)
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const activeServices = services.filter((s) => !s.isDeleted && s.isActive !== false);
  const svcMap = new Map(services.map((s) => [s.id, s]));

  let selectedCustomerId = isEdit
    ? existingInv?.customerId || 0
    : sourceJob?.customerId || Number(query.customerId) || 0;
  let selectedVehicleId = isEdit
    ? existingInv?.vehicleId || 0
    : sourceJob?.vehicleId || Number(query.vehicleId) || 0;

  const linkedCustomer =
    customers.find((c) => c.id === selectedCustomerId) || null;
  const linkedVehicle =
    vehicles.find((v) => v.id === selectedVehicleId) || null;

  const snapCust = isEdit ? existingInv.customerSnapshot || {} : {};
  const snapVeh = isEdit ? existingInv.vehicleSnapshot || {} : {};
  const initCust = isEdit ? { ...linkedCustomer, ...snapCust } : linkedCustomer || {};
  const initVeh = isEdit ? { ...linkedVehicle, ...snapVeh } : linkedVehicle || {};

  const invoiceDate = isEdit
    ? existingInv.invoiceDate || todayISODateIST()
    : todayISODateIST();
  const jobNoText = isEdit
    ? toPlainDocNumber(existingInv.jobNoSnapshot)
    : sourceJob
      ? toPlainDocNumber(sourceJob.jobNo)
      : '';

  const items = (initialItems || []).map((it) => {
    const matchedSvc = it.serviceId ? svcMap.get(it.serviceId) : null;
    const itemKind = isProductItem(it) || isProductItem(matchedSvc) ? 'PRODUCT' : 'SERVICE';
    return {
      ...it,
      itemKind,
      pricingTypeSnapshot: it.pricingTypeSnapshot || 'FIXED',
      qty: it.qty || 1,
      sqft: it.sqft || 0,
      rate: it.rate || 0,
      discountType: it.discountType || 'NONE',
      discountValue: it.discountValue || 0,
      hsnSac: it.hsnSac || settings?.defaultHsnSac || '998729',
    };
  });

  const isProductsOnlyFlow = Boolean(productsOnly && !sourceJob);
  let vehicleCardEl = null;
  let card3TitleEl = null;
  let addItemBtnEl = null;
  let itemColHeaderText = 'Item';

  function hasOnlyProductItems() {
    if (items.length === 0) return isProductsOnlyFlow;
    return items.every((it) => isProductItem(it));
  }

  function isVehicleHidden() {
    return Boolean(!sourceJob && (isProductsOnlyFlow ? hasOnlyProductItems() : items.length > 0 && items.every((it) => isProductItem(it)) && !vehMakeIn.value.trim() && !vehModelIn.value.trim() && !vehRegIn.value.trim()));
  }

  const contextParts = [];
  if (jobNoText) contextParts.push(`Job ${jobNoText}`);
  if (invoiceDate) contextParts.push(formatDateIST(invoiceDate));

  // Optional quick pickers on Create (and vehicle picker if customer has saved vehicles)
  const custPicker = el('select', { className: 'form-select' });
  const custPickerWrap = el('div', { className: 'form-field is-full' }, [
    el('label', { className: 'form-label', text: 'Existing Customer (optional — or type details below)' }),
    custPicker,
  ]);
  const vehPicker = el('select', { className: 'form-select' });
  const vehPickerWrap = el('div', { className: 'form-field is-full', hidden: true }, [
    el('label', { className: 'form-label', text: 'Saved Vehicle (optional — or edit details below)' }),
    vehPicker,
  ]);

  // Card 1 inputs: Customer Details
  const custNameIn = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'Customer full name',
    value: initCust.name || '',
  });
  const custPhoneIn = el('input', {
    type: 'tel',
    className: 'form-input mono',
    placeholder: '10-digit mobile number',
    value: initCust.phone || '',
  });
  const custEmailIn = el('input', {
    type: 'email',
    className: 'form-input',
    placeholder: 'Email address (optional)',
    value: initCust.email || '',
  });
  const custGstIn = el('input', {
    type: 'text',
    className: 'form-input mono',
    placeholder: 'GSTIN (optional)',
    value: initCust.gstNo || '',
  });
  const custAddressIn = el('textarea', {
    className: 'form-textarea',
    rows: '2',
    placeholder: 'Customer address (optional)',
    value: initCust.address || '',
  });

  // Card 2 inputs: Vehicle Details
  const vehMakeIn = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'e.g. Hyundai, BMW, Tata',
    value: initVeh.make || '',
  });
  const vehModelIn = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'e.g. Creta, 330i, Nexon',
    value: initVeh.model || '',
  });
  const vehRegIn = el('input', {
    type: 'text',
    className: 'form-input mono',
    placeholder: 'e.g. MH12AB1234',
    value: initVeh.regNo || '',
    maxLength: '16',
  });
  const initSeg = normalizeSegment(initVeh.segment || 'MEDIUM');
  const vehSegmentSel = el(
    'select',
    { className: 'form-select' },
    SEGMENTS.map((seg) =>
      el('option', { value: seg, text: SEGMENT_LABELS[seg] || seg, selected: initSeg === seg })
    )
  );
  vehSegmentSel.value = initSeg;
  const vehSegHint = el('div', {
    className: 'field-hint',
    text: 'Auto-fills from vehicle list, or pick manually.',
  });
  const saveToListCb = el('input', { type: 'checkbox', checked: true });
  const saveToListText = el('span', { text: 'Save this make & model to list' });
  const saveToListRow = el(
    'label',
    { className: 'checkbox-row', hidden: true, style: 'min-height: 30px; font-size: 13px; color: var(--text-secondary);' },
    [saveToListCb, saveToListText]
  );
  const vehOdometerIn = el('input', {
    type: 'text',
    className: 'form-input mono',
    placeholder: 'e.g. 24500 km (optional)',
    value: isEdit ? existingInv.odometerSnapshot || '' : sourceJob?.odometer || '',
    maxLength: '30',
  });

  const autoLists = attachCarModelAutocomplete({
    makeInput: vehMakeIn,
    modelInput: vehModelIn,
    onSegmentDetected: (detected) => {
      vehSegmentSel.value = detected;
      vehSegHint.textContent = `Auto-selected: ${SEGMENT_LABELS[detected] || detected}`;
      renderTreatmentsAndTotals();
    },
    onUnknownCar: (isUnknown, make, model) => {
      if (isUnknown) {
        vehSegHint.textContent = 'Not in vehicle list — pick the segment manually.';
        saveToListText.textContent = `Save "${make} ${model}" to vehicle list`;
        saveToListRow.hidden = false;
      } else {
        saveToListRow.hidden = true;
      }
    },
  });

  function fillCustomerFields(cust) {
    custNameIn.value = cust?.name || '';
    custPhoneIn.value = cust?.phone || '';
    custEmailIn.value = cust?.email || '';
    custGstIn.value = cust?.gstNo || '';
    custAddressIn.value = cust?.address || '';
  }

  function fillVehicleFields(veh) {
    vehMakeIn.value = veh?.make || '';
    vehModelIn.value = veh?.model || '';
    vehRegIn.value = veh?.regNo || '';
    const nextSeg = normalizeSegment(veh?.segment || 'MEDIUM');
    vehSegmentSel.value = nextSeg;
    vehSegHint.textContent = 'Auto-fills from vehicle list, or pick manually.';
    saveToListRow.hidden = true;
  }

  function syncVehiclePicker(custId, keepVehicleId = 0) {
    const custVehicles = vehicles.filter((v) => v.customerId === custId && v.isActive !== false);
    clearNode(vehPicker);
    if (!custId || custVehicles.length === 0) {
      vehPickerWrap.hidden = true;
      return;
    }
    vehPickerWrap.hidden = false;
    vehPicker.appendChild(el('option', { value: '', text: '— New / custom vehicle details —' }));
    for (const v of custVehicles) {
      vehPicker.appendChild(
        el('option', {
          value: String(v.id),
          text: `${v.make} ${v.model}${v.regNo ? ` (${v.regNo})` : ''}`,
        })
      );
    }
    if (keepVehicleId && custVehicles.some((v) => v.id === keepVehicleId)) {
      vehPicker.value = String(keepVehicleId);
    } else if (!isEdit && custVehicles.length > 0) {
      vehPicker.value = String(custVehicles[0].id);
      selectedVehicleId = custVehicles[0].id;
      fillVehicleFields(custVehicles[0]);
    } else {
      vehPicker.value = '';
    }
  }

  if (!isEdit) {
    custPicker.appendChild(el('option', { value: '', text: '— New customer (enter details below) —' }));
    for (const c of activeCustomers) {
      custPicker.appendChild(
        el('option', { value: String(c.id), text: c.phone ? `${c.name} (${c.phone})` : c.name })
      );
    }
    custPicker.value = selectedCustomerId ? String(selectedCustomerId) : '';
    if (selectedCustomerId) {
      syncVehiclePicker(selectedCustomerId, selectedVehicleId);
    }
    custPicker.addEventListener('change', () => {
      selectedCustomerId = Number(custPicker.value) || 0;
      selectedVehicleId = 0;
      if (selectedCustomerId) {
        const picked = activeCustomers.find((c) => c.id === selectedCustomerId);
        if (picked) fillCustomerFields(picked);
        syncVehiclePicker(selectedCustomerId, 0);
      } else {
        fillCustomerFields(null);
        fillVehicleFields(null);
        vehPickerWrap.hidden = true;
      }
      renderTreatmentsAndTotals();
    });
  } else {
    syncVehiclePicker(selectedCustomerId, selectedVehicleId);
  }

  vehPicker.addEventListener('change', () => {
    selectedVehicleId = Number(vehPicker.value) || 0;
    if (selectedVehicleId) {
      const picked = vehicles.find((v) => v.id === selectedVehicleId);
      if (picked) fillVehicleFields(picked);
    }
    renderTreatmentsAndTotals();
  });

  vehSegmentSel.addEventListener('change', () => renderTreatmentsAndTotals());

  // Card 4 inputs: Invoice Discount (keeps existing/default taxMode & taxRate intact)
  const discountTypeSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'NONE', text: 'No Discount' }),
    el('option', { value: 'PERCENT', text: 'Percent (%)' }),
    el('option', { value: 'FLAT', text: 'Flat Amount (₹)' }),
  ]);
  discountTypeSel.value = isEdit ? existingInv.discountType || 'NONE' : 'NONE';

  const discountValLabel = el('label', { className: 'form-label', text: 'Discount Value' });
  const discountValIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: '0',
    step: '0.01',
    placeholder: '0',
    value:
      isEdit && existingInv.discountType === 'FLAT'
        ? paiseToInputString(existingInv.discountValue || 0)
        : isEdit && existingInv.discountType === 'PERCENT'
          ? String(existingInv.discountValue || '')
          : '',
  });
  const discountValWrap = el('div', { className: 'form-field' }, [discountValLabel, discountValIn]);

  function syncDiscountUI() {
    const dType = discountTypeSel.value;
    if (dType === 'NONE') {
      discountValWrap.hidden = true;
    } else if (dType === 'PERCENT') {
      discountValWrap.hidden = false;
      discountValLabel.textContent = 'Discount (%)';
      discountValIn.placeholder = 'e.g. 10';
    } else {
      discountValWrap.hidden = false;
      discountValLabel.textContent = 'Discount Amount (₹)';
      discountValIn.placeholder = 'e.g. 500';
    }
  }
  syncDiscountUI();

  const itemsArea = el('div');
  const totalsArea = el('div', { style: 'width: 100%; display: flex; justify-content: flex-end;' });

  function getActiveSegment() {
    return normalizeSegment(vehSegmentSel.value || 'MEDIUM');
  }

  function getTotals() {
    const grossSubtotal = items.reduce((s, it) => s + (it.grossAmount ?? it.amount ?? 0), 0);
    const lineDiscountTotal = items.reduce((s, it) => s + (it.discountAmount || 0), 0);
    const subtotal = items.reduce((s, it) => s + (it.amount || 0), 0);
    const dType = discountTypeSel.value;
    let dVal = 0;
    if (dType === 'PERCENT') dVal = Math.min(100, Math.max(0, Number(discountValIn.value || 0)));
    if (dType === 'FLAT') dVal = parseRupeesToPaise(discountValIn.value || '0') ?? 0;
    const taxMode = (isEdit ? existingInv.taxMode : settings?.taxMode) || settings?.taxMode || 'INCLUSIVE';
    const taxRate =
      taxMode === 'NONE'
        ? 0
        : isEdit
          ? (existingInv.taxRate ?? settings?.taxRate ?? 18)
          : (settings?.taxRate ?? 18);
    return {
      grossSubtotal,
      lineDiscountTotal,
      totals: calculateInvoiceTotals({ subtotal, discountType: dType, discountValue: dVal, taxMode, taxRate }),
      discountType: dType,
      discountValue: dVal,
      taxMode,
      taxRate,
    };
  }

  function formatLineDisc(it) {
    if (!it.discountAmount) return '—';
    if (it.discountType === 'PERCENT') return `${it.discountValue}% (-${formatRupees(it.discountAmount)})`;
    return `-${formatRupees(it.discountAmount)}`;
  }

  function formatQtyLabel(it) {
    if (it.pricingTypeSnapshot === 'PER_SQFT') {
      return `${Number(it.sqft || 0).toFixed(4)} sq ft`;
    }
    return Number(it.qty || 1).toFixed(4);
  }

  function openTreatmentModal(editIndex = null) {
    const isEditingItem = editIndex !== null && editIndex >= 0 && editIndex < items.length;
    const existingItem = isEditingItem ? items[editIndex] : null;
    let activeKind = isEditingItem
      ? isProductItem(existingItem)
        ? 'PRODUCT'
        : 'SERVICE'
      : isProductsOnlyFlow
        ? 'PRODUCT'
        : 'SERVICE';
    let mode = existingItem?.pricingTypeSnapshot || (activeKind === 'PRODUCT' ? 'FIXED' : 'FIXED');
    let serviceId = existingItem?.serviceId ?? null;
    const hsnSac = existingItem?.hsnSac || settings?.defaultHsnSac || '998729';
    const currentSeg = getActiveSegment();

    const svcKindBtn = el('button', {
      type: 'button',
      className: `segmented-btn ${activeKind === 'SERVICE' ? 'is-active' : ''}`,
      text: '1. Add Service / Treatment',
    });
    const prodKindBtn = el('button', {
      type: 'button',
      className: `segmented-btn ${activeKind === 'PRODUCT' ? 'is-active' : ''}`,
      text: '2. Add Product',
    });

    const svcPicker = el('select', { className: 'form-select' });
    const nameLabel = el('label', { className: 'form-label', text: 'Treatment / Service Name *' });
    const discLabel = el('label', { className: 'form-label', text: 'Discount' });
    const kindHint = el('div', { className: 'field-hint' });

    function populateCatalogPicker() {
      const filtered = activeServices.filter((s) =>
        activeKind === 'PRODUCT' ? isProductItem(s) : !isProductItem(s)
      );
      clearNode(svcPicker);
      svcPicker.appendChild(
        el('option', {
          value: '',
          text: activeKind === 'PRODUCT'
            ? '— Pick from product list (optional) —'
            : '— Pick from service / treatment list (optional) —',
        })
      );
      for (const s of filtered) {
        svcPicker.appendChild(
          el('option', {
            value: String(s.id),
            text: activeKind === 'PRODUCT' ? s.name : `${s.name} — ${s.category || 'Other'}`,
          })
        );
      }
      if (serviceId && filtered.some((s) => s.id === serviceId)) {
        svcPicker.value = String(serviceId);
      } else {
        svcPicker.value = '';
      }
    }

    const nameIn = el('input', {
      type: 'text',
      className: 'form-input',
      placeholder: activeKind === 'PRODUCT' ? 'e.g. 3M Nomad Mats, Car Perfume' : 'Treatment or service name',
      value: existingItem?.serviceNameSnapshot || '',
    });
    const qtyLabel = el('label', { className: 'form-label', text: 'Qty *' });
    const qtyIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0.0001',
      step: '0.01',
      value: existingItem
        ? String(mode === 'PER_SQFT' ? existingItem.sqft || 1 : existingItem.qty || 1)
        : '1',
    });
    const rateIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0',
      step: '0.01',
      placeholder: 'Rate (₹)',
      value: existingItem ? paiseToInputString(existingItem.rate || 0) : '',
    });

    const discTypeSel = el('select', { className: 'form-select' }, [
      el('option', { value: 'NONE', text: 'No Discount' }),
      el('option', { value: 'PERCENT', text: 'Percent (%)' }),
      el('option', { value: 'FLAT', text: 'Flat Amount (₹)' }),
    ]);
    discTypeSel.value = existingItem?.discountType || 'NONE';

    const discValLabel = el('label', { className: 'form-label', text: 'Discount Value' });
    const discValIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0',
      step: '0.01',
      placeholder: '0',
      value:
        existingItem?.discountType === 'FLAT'
          ? paiseToInputString(existingItem.discountValue || 0)
          : existingItem?.discountType === 'PERCENT'
            ? String(existingItem.discountValue || '')
            : '',
    });
    const discValWrap = el('div', { className: 'form-field' }, [discValLabel, discValIn]);

    const preview = el('div', {
      style: 'display: flex; flex-wrap: wrap; gap: 14px; align-items: center; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--bg-subtle); border: 1px solid var(--border-hairline); font-size: 13px;',
    });

    const saveItemBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: isEditingItem ? 'Save Item' : 'Add Item',
    });

    function syncKindUI() {
      svcKindBtn.classList.toggle('is-active', activeKind === 'SERVICE');
      prodKindBtn.classList.toggle('is-active', activeKind === 'PRODUCT');
      if (activeKind === 'PRODUCT') {
        nameLabel.textContent = 'Product Name *';
        nameIn.placeholder = 'e.g. 3M Nomad Mats, Car Perfume';
        discLabel.textContent = 'Product Discount';
        kindHint.textContent = 'Products print on the invoice without any vehicle segment.';
        saveItemBtn.textContent = isEditingItem ? 'Save Product' : 'Add Product';
      } else {
        nameLabel.textContent = 'Treatment / Service Name *';
        nameIn.placeholder = 'Treatment or service name';
        discLabel.textContent = 'Treatment Discount';
        kindHint.textContent = 'Vehicle segment will be printed with treatments when vehicle details are present.';
        saveItemBtn.textContent = isEditingItem ? 'Save Service / Treatment' : 'Add Service / Treatment';
      }
      populateCatalogPicker();
    }

    function syncModalFields() {
      const isSqft = mode === 'PER_SQFT';
      qtyLabel.textContent = isSqft ? 'Area (Sq. Ft.) *' : 'Qty *';
      qtyIn.placeholder = isSqft ? 'Sq. Ft.' : 'Qty';
      const dType = discTypeSel.value;
      if (dType === 'NONE') {
        discValWrap.hidden = true;
      } else if (dType === 'PERCENT') {
        discValWrap.hidden = false;
        discValLabel.textContent = 'Discount (%)';
        discValIn.placeholder = 'e.g. 10';
      } else {
        discValWrap.hidden = false;
        discValLabel.textContent = 'Discount Amount (₹)';
        discValIn.placeholder = 'e.g. 500';
      }
    }

    function updatePreview() {
      clearNode(preview);
      const ratePaise = parseRupeesToPaise(rateIn.value || '0') ?? 0;
      const val = Math.max(0, Number(qtyIn.value || 0));
      const isSqft = mode === 'PER_SQFT';
      const qty = isSqft ? 1 : val;
      const sqft = isSqft ? val : 0;
      const dType = discTypeSel.value;
      let dVal = 0;
      if (dType === 'PERCENT') dVal = Math.min(100, Math.max(0, Number(discValIn.value || 0)));
      if (dType === 'FLAT') dVal = parseRupeesToPaise(discValIn.value || '0') ?? 0;
      const { grossAmount, discountAmount, amount } = calculateLineItemTotals({
        pricingType: mode,
        ratePaise,
        qty,
        sqft,
        discountType: dType,
        discountValue: dVal,
      });
      preview.appendChild(el('span', { className: 'muted-meta', text: `Gross: ${formatRupees(grossAmount)}` }));
      if (discountAmount > 0) {
        preview.appendChild(el('span', { style: 'color: var(--status-success); font-weight: 600;', text: `Discount: -${formatRupees(discountAmount)}` }));
      }
      preview.appendChild(el('span', { className: 'mono', style: 'font-weight: 700;', text: `Total: ${formatRupees(amount)}` }));
    }

    svcKindBtn.addEventListener('click', () => {
      if (activeKind === 'SERVICE') return;
      activeKind = 'SERVICE';
      serviceId = null;
      mode = 'FIXED';
      syncKindUI();
      syncModalFields();
      updatePreview();
    });

    prodKindBtn.addEventListener('click', () => {
      if (activeKind === 'PRODUCT') return;
      activeKind = 'PRODUCT';
      serviceId = null;
      mode = 'FIXED';
      syncKindUI();
      syncModalFields();
      updatePreview();
    });

    svcPicker.addEventListener('change', () => {
      const svc = activeServices.find((s) => String(s.id) === svcPicker.value);
      if (!svc) {
        serviceId = null;
        return;
      }
      serviceId = svc.id;
      activeKind = isProductItem(svc) ? 'PRODUCT' : 'SERVICE';
      mode = svc.pricingType || 'FIXED';
      nameIn.value = svc.name;
      rateIn.value = paiseToInputString(resolveServiceRate(svc, currentSeg));
      if (!qtyIn.value || Number(qtyIn.value) <= 0) qtyIn.value = '1';
      syncKindUI();
      syncModalFields();
      updatePreview();
    });

    [qtyIn, rateIn, discValIn].forEach((n) => n.addEventListener('input', updatePreview));
    discTypeSel.addEventListener('change', () => {
      if (discTypeSel.value === 'NONE') discValIn.value = '';
      syncModalFields();
      updatePreview();
    });

    syncKindUI();
    syncModalFields();
    updatePreview();

    const body = el('div', { className: 'form-grid' }, [
      el('div', { className: 'form-field is-full' }, [
        el('div', { className: 'segmented', style: 'width: 100%; display: grid; grid-template-columns: 1fr 1fr;' }, [svcKindBtn, prodKindBtn]),
        kindHint,
      ]),
      el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'Pick from list (optional)' }), svcPicker]),
      el('div', { className: 'form-field is-full' }, [nameLabel, nameIn]),
      el('div', { className: 'form-field' }, [qtyLabel, qtyIn]),
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Rate (₹) *' }), rateIn]),
      el('div', { className: 'form-field' }, [discLabel, discTypeSel]),
      discValWrap,
      el('div', { className: 'form-field is-full' }, [preview]),
    ]);

    saveItemBtn.addEventListener('click', () => {
      const name = nameIn.value.trim();
      const ratePaise = parseRupeesToPaise(rateIn.value);
      const val = Number(qtyIn.value || 1);
      if (!name) {
        toast(activeKind === 'PRODUCT' ? 'Enter a product name.' : 'Enter a treatment or service name.', 'error');
        return;
      }
      if (ratePaise === null) {
        toast('Enter a valid rate.', 'error');
        return;
      }
      if (!Number.isFinite(val) || val <= 0) {
        toast(mode === 'PER_SQFT' ? 'Enter an area (sq. ft.) greater than 0.' : 'Enter a quantity greater than 0.', 'error');
        return;
      }
      const isSqft = mode === 'PER_SQFT';
      const qty = isSqft ? 1 : Math.max(1, Math.round(val));
      const sqft = isSqft ? Math.round(val * 100) / 100 : 0;

      const dType = discTypeSel.value;
      let dVal = 0;
      if (dType === 'PERCENT') {
        const pct = Number(discValIn.value || 0);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
          toast('Discount % must be between 0 and 100.', 'error');
          return;
        }
        dVal = pct;
      } else if (dType === 'FLAT') {
        const flatPaise = parseRupeesToPaise(discValIn.value || '0');
        if (flatPaise === null) {
          toast('Enter a valid discount amount.', 'error');
          return;
        }
        dVal = flatPaise;
      }

      const { grossAmount, discountAmount, amount } = calculateLineItemTotals({
        pricingType: mode,
        ratePaise,
        qty,
        sqft,
        discountType: dType,
        discountValue: dVal,
      });
      if (dType === 'FLAT' && dVal > grossAmount) {
        toast('Flat discount cannot exceed item amount.', 'error');
        return;
      }

      const nextItem = {
        serviceId,
        serviceNameSnapshot: name,
        itemKind: activeKind,
        hsnSac,
        pricingTypeSnapshot: mode,
        qty,
        sqft,
        rate: ratePaise,
        grossAmount,
        discountType: dType,
        discountValue: dVal,
        discountAmount,
        amount,
      };
      if (isEditingItem) {
        items[editIndex] = nextItem;
      } else {
        items.push(nextItem);
      }
      closeModal(true);
      renderTreatmentsAndTotals();
    });

    openModal({
      title: isEditingItem ? 'Edit Service / Treatment / Product' : 'Add Service / Treatment / Product',
      body,
      footer: [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: () => closeModal(true) }),
        saveItemBtn,
      ],
    });
  }

  function renderTreatmentsAndTotals() {
    clearNode(itemsArea);
    clearNode(totalsArea);
    const onlyProductsNow = hasOnlyProductItems();
    if (vehicleCardEl) {
      vehicleCardEl.hidden = isVehicleHidden();
    }
    if (card3TitleEl) {
      card3TitleEl.textContent = onlyProductsNow ? 'Products' : 'Services / Treatments / Products';
    }
    if (addItemBtnEl) {
      addItemBtnEl.textContent = onlyProductsNow && isProductsOnlyFlow ? '+ Add Product' : '+ Add Service / Product';
    }
    itemColHeaderText = onlyProductsNow ? 'Product' : 'Item';

    const activeSeg = !onlyProductsNow && (vehMakeIn.value.trim() || vehModelIn.value.trim() || vehRegIn.value.trim()) ? getActiveSegment() : '';

    if (items.length === 0) {
      itemsArea.appendChild(
        el('p', {
          className: 'muted-meta',
          style: 'margin: 4px 0 0;',
          text: isProductsOnlyFlow
            ? 'No products added yet. Click "+ Add Product" to add one.'
            : 'No items yet. Click "+ Add Service / Product" to add one.',
        })
      );
    } else {
      itemsArea.appendChild(
        el('div', { className: 'table-wrap' }, [
          el('table', { className: 'data-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: itemColHeaderText }),
                el('th', { className: 'text-right', text: 'Qty / SqFt' }),
                el('th', { className: 'text-right', text: 'Rate' }),
                el('th', { className: 'text-right', text: 'Discount' }),
                el('th', { className: 'text-right', text: 'Amount' }),
                el('th', { className: 'text-right', text: 'Actions' }),
              ]),
            ]),
            el(
              'tbody',
              {},
              items.map((it, idx) =>
                el('tr', {}, [
                  el('td', { style: 'font-weight: 500;' }, [
                    document.createTextNode(formatInvoiceItemName(it, activeSeg)),
                    isProductItem(it) && !onlyProductsNow
                      ? el('span', { className: 'status-tag status-inactive', style: 'margin-left: 6px; font-size: 11px;', text: 'Product' })
                      : null,
                  ]),
                  el('td', { className: 'text-right tabular-nums', text: formatQtyLabel(it) }),
                  el('td', { className: 'text-right tabular-nums', text: formatRupees(it.rate) }),
                  el('td', { className: 'text-right tabular-nums muted-meta', text: formatLineDisc(it) }),
                  el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatRupees(it.amount) }),
                  el('td', { className: 'text-right', style: 'white-space: nowrap;' }, [
                    el('div', { style: 'display: inline-flex; gap: 6px; align-items: center;' }, [
                      el('button', {
                        type: 'button',
                        className: 'btn btn-secondary btn-sm',
                        text: 'Edit',
                        onClick: () => openTreatmentModal(idx),
                      }),
                      el('button', {
                        type: 'button',
                        className: 'btn btn-ghost btn-sm',
                        style: 'color: var(--status-danger);',
                        text: 'Remove',
                        onClick: () => {
                          items.splice(idx, 1);
                          renderTreatmentsAndTotals();
                        },
                      }),
                    ]),
                  ]),
                ])
              )
            ),
          ]),
        ])
      );
    }

    const { grossSubtotal, lineDiscountTotal, totals, taxMode, taxRate } = getTotals();
    totalsArea.appendChild(
      el('div', { className: 'totals-box' }, [
        lineDiscountTotal > 0
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Gross Amount' }),
              el('span', { className: 'mono tabular-nums', text: formatRupees(grossSubtotal) }),
            ])
          : el('div', { className: 'totals-row' }, [
              el('span', { text: 'Subtotal' }),
              el('span', { className: 'mono tabular-nums', text: formatRupees(totals.subtotal) }),
            ]),
        lineDiscountTotal > 0
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Treatment Discount' }),
              el('span', { className: 'mono tabular-nums', text: `-${formatRupees(lineDiscountTotal)}` }),
            ])
          : null,
        totals.discountAmount > 0
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Invoice Discount' }),
              el('span', { className: 'mono tabular-nums', text: `-${formatRupees(totals.discountAmount)}` }),
            ])
          : null,
        taxMode !== 'NONE'
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Taxable Value' }),
              el('span', { className: 'mono tabular-nums', text: formatRupees(totals.taxableValue) }),
            ])
          : null,
        taxMode !== 'NONE'
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: `GST @ ${taxRate}% (${taxMode === 'INCLUSIVE' ? 'included' : 'added'})` }),
              el('span', { className: 'mono tabular-nums', text: formatRupees(totals.taxAmount) }),
            ])
          : null,
        totals.roundOff !== 0
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Round-off' }),
              el('span', { className: 'mono tabular-nums', text: formatRupees(totals.roundOff) }),
            ])
          : null,
        el('div', { className: 'totals-row is-grand' }, [
          el('span', { text: 'Grand Total' }),
          el('span', { className: 'mono tabular-nums', text: formatRupees(totals.grandTotal) }),
        ]),
      ])
    );
  }

  discountTypeSel.addEventListener('change', () => {
    if (discountTypeSel.value === 'NONE') discountValIn.value = '';
    syncDiscountUI();
    renderTreatmentsAndTotals();
  });
  discountValIn.addEventListener('input', renderTreatmentsAndTotals);

  const saveInvBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: isEdit ? 'Save Invoice Changes' : 'Create Invoice',
  });

  saveInvBtn.addEventListener('click', async () => {
    const custName = custNameIn.value.trim();
    if (!custName) {
      toast('Enter the customer name.', 'error');
      custNameIn.focus();
      return;
    }
    const saveOnlyProducts = !sourceJob && items.every((it) => isProductItem(it));
    const vehMake = saveOnlyProducts ? '' : vehMakeIn.value.trim();
    const vehModel = saveOnlyProducts ? '' : vehModelIn.value.trim();
    const vehReg = saveOnlyProducts ? '' : normalizeRegNo(vehRegIn.value);
    const vehSeg = getActiveSegment();
    const odometerSnapshot = saveOnlyProducts ? '' : vehOdometerIn.value.trim();
    const hasVehicleDetails = !saveOnlyProducts && Boolean(vehMake || vehModel || vehReg);

    if (items.length === 0) {
      toast(isProductsOnlyFlow ? 'Add at least one product.' : 'Add at least one service, treatment, or product.', 'error');
      return;
    }
    const { grossSubtotal, lineDiscountTotal, totals, discountType, discountValue, taxMode, taxRate } = getTotals();
    if (discountType === 'FLAT' && discountValue > totals.subtotal) {
      toast('Flat discount cannot exceed subtotal.', 'error');
      return;
    }
    if (isEdit && totals.grandTotal < (existingInv.paidAmount || 0)) {
      toast('New total cannot be less than the amount already paid.', 'error');
      return;
    }

    const updatedCustomerSnapshot = {
      ...snapCust,
      name: custName,
      phone: custPhoneIn.value.trim(),
      email: custEmailIn.value.trim(),
      gstNo: custGstIn.value.trim().toUpperCase(),
      address: custAddressIn.value.trim(),
    };
    const updatedVehicleSnapshot = hasVehicleDetails
      ? {
          ...snapVeh,
          regNo: vehReg,
          make: vehMake,
          model: vehModel,
          segment: vehSeg,
        }
      : null;

    await withSubmitLock(saveInvBtn, async () => {
      try {
        const role = getRoleLabel().toUpperCase();

        if (vehMake && vehModel && saveToListCb.checked && !isKnownCarModel(vehMake, vehModel)) {
          saveCustomCarModel({ make: vehMake, model: vehModel, segment: vehSeg });
        }

        if (isEdit) {
          const paidAmount = existingInv.paidAmount || 0;
          const balance = totals.grandTotal - paidAmount;
          const next = await db.update(
            'invoices',
            {
              ...existingInv,
              vehicleId: saveOnlyProducts ? null : selectedVehicleId || existingInv.vehicleId || null,
              odometerSnapshot,
              customerSnapshot: updatedCustomerSnapshot,
              vehicleSnapshot: updatedVehicleSnapshot,
              itemsSnapshot: items,
              grossSubtotal,
              lineDiscountTotal,
              subtotal: totals.subtotal,
              discountType,
              discountValue,
              discountAmount: totals.discountAmount,
              taxableValue: totals.taxableValue,
              taxMode,
              taxRate,
              taxAmount: totals.taxAmount,
              roundOff: totals.roundOff,
              grandTotal: totals.grandTotal,
              paidAmount,
              balance,
              paymentStatus: getPaymentStatus({ grandTotal: totals.grandTotal, paidAmount }),
            },
            role,
            existingInv.updatedAt
          );
          toast(`Invoice ${toPlainDocNumber(next.invoiceNo)} updated.`, 'success');
          window.location.hash = `#/invoices/${next.id}`;
          return;
        }

        const fyCode = getFinancialYearCode(invoiceDate);
        const now = new Date().toISOString();
        const created = await db.runTransaction(
          ['customers', 'vehicles', 'invoices', 'jobs', 'settings', 'auditLog'],
          'readwrite',
          async (tx, req) => {
            const allInvoices = await req(tx.objectStore('invoices').getAll());
            if (sourceJob) {
              const prevJobInv = allInvoices.find(
                (i) => i.jobId === sourceJob.id && (i.isDeleted || i.paymentStatus === 'VOID')
              );
              if (prevJobInv) {
                throw new Error(
                  `Job ${toPlainDocNumber(sourceJob.jobNo)} is linked to voided invoice ${toPlainDocNumber(prevJobInv.invoiceNo)}. Its number is retired — create a new job instead.`
                );
              }
            }

            let cId = selectedCustomerId || 0;
            if (!cId) {
              const custPayload = {
                name: custName,
                phone: updatedCustomerSnapshot.phone,
                email: updatedCustomerSnapshot.email,
                address: updatedCustomerSnapshot.address,
                gstNo: updatedCustomerSnapshot.gstNo,
                notes: '',
                isActive: true,
                isDeleted: false,
                createdBy: role,
                createdAt: now,
                updatedAt: now,
              };
              cId = await req(tx.objectStore('customers').add(custPayload));
              await req(tx.objectStore('auditLog').add({
                entity: 'customers',
                entityId: cId,
                action: 'CREATE',
                oldValue: null,
                newValue: { ...custPayload, id: cId },
                by: role,
                at: now,
              }));
            }

            let vId = saveOnlyProducts ? null : selectedVehicleId || null;
            if (!saveOnlyProducts && !vId && hasVehicleDetails && vehMake && vehModel) {
              const vehPayload = {
                customerId: cId,
                regNo: vehReg,
                make: vehMake,
                model: vehModel,
                segment: vehSeg,
                color: '',
                notes: '',
                isActive: true,
                createdBy: role,
                createdAt: now,
                updatedAt: now,
              };
              vId = await req(tx.objectStore('vehicles').add(vehPayload));
              await req(tx.objectStore('auditLog').add({
                entity: 'vehicles',
                entityId: vId,
                action: 'CREATE',
                oldValue: null,
                newValue: { ...vehPayload, id: vId },
                by: role,
                at: now,
              }));
            }

            const invoiceNo = await db.nextDocNumberInTx(tx, 'invoice', fyCode);
            if (jobNoText) {
              await db.bumpCounterInTx(tx, 'job', fyCode, db.extractDocSeq(jobNoText));
            }

            const payload = {
              invoiceNo,
              jobId: sourceJob?.id || null,
              jobNoSnapshot: jobNoText,
              odometerSnapshot,
              customerId: cId,
              vehicleId: vId,
              invoiceDate,
              customerSnapshot: updatedCustomerSnapshot,
              vehicleSnapshot: updatedVehicleSnapshot,
              itemsSnapshot: items,
              grossSubtotal,
              lineDiscountTotal,
              subtotal: totals.subtotal,
              discountType,
              discountValue,
              discountAmount: totals.discountAmount,
              taxableValue: totals.taxableValue,
              taxMode,
              taxRate,
              taxAmount: totals.taxAmount,
              roundOff: totals.roundOff,
              grandTotal: totals.grandTotal,
              paidAmount: 0,
              balance: totals.grandTotal,
              paymentStatus: 'UNPAID',
              voidReason: '',
              voidedAt: null,
              isDeleted: false,
              createdAt: now,
              updatedAt: now,
              createdBy: role,
            };
            const id = await req(tx.objectStore('invoices').add(payload));
            if (sourceJob) {
              const jobRec = await req(tx.objectStore('jobs').get(sourceJob.id));
              if (jobRec) {
                await req(tx.objectStore('jobs').put({ ...jobRec, invoiceId: id, updatedAt: now }));
              }
            }
            await req(tx.objectStore('auditLog').add({
              entity: 'invoices',
              entityId: id,
              action: 'CREATE',
              oldValue: null,
              newValue: { ...payload, id },
              by: role,
              at: now,
            }));
            return { ...payload, id };
          }
        );
        toast(`Invoice ${toPlainDocNumber(created.invoiceNo)} created.`, 'success');
        window.location.hash = `#/invoices/${created.id}`;
      } catch (err) {
        toast(`Could not save invoice: ${err.message}`, 'error');
      }
    });
  });

  renderTreatmentsAndTotals();

  const backHash = isEdit ? `#/invoices/${existingInv.id}` : isProductsOnlyFlow ? '#/products' : '#/invoices';
  const backLabel = isEdit ? '← Back to Invoice' : isProductsOnlyFlow ? '← Back to Products' : '← Back to Invoices';
  saveInvBtn.textContent = isEdit
    ? isProductsOnlyFlow
      ? 'Save Product Bill Changes'
      : 'Save Invoice Changes'
    : isProductsOnlyFlow
      ? 'Create Product Bill'
      : 'Create Invoice';

  container.appendChild(
    el('button', {
      type: 'button',
      className: 'detail-back',
      text: backLabel,
      onClick: () => {
        window.location.hash = backHash;
      },
    })
  );

  // Card 1: Customer Details
  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header', style: 'flex-direction: column; align-items: flex-start; gap: 4px;' }, [
        el('h2', {
          className: 'section-title',
          text: isEdit
            ? `${isProductsOnlyFlow ? 'Edit Product Bill' : 'Edit Invoice'} · ${toPlainDocNumber(existingInv.invoiceNo)}`
            : sourceJob
              ? `Create Invoice · Job ${toPlainDocNumber(sourceJob.jobNo)}`
              : isProductsOnlyFlow
                ? 'Create Product Bill'
                : 'Create Invoice',
        }),
        contextParts.length
          ? el('p', { className: 'muted-meta', style: 'margin: 0;', text: contextParts.join(' · ') })
          : null,
        isProductsOnlyFlow
          ? el('p', { className: 'muted-meta', style: 'margin: 0;', text: 'Product-only bill — no vehicle details or vehicle segment will be printed.' })
          : null,
      ]),
      el('h3', { style: 'font-size: 14px; font-weight: 700; margin: 4px 0 12px;', text: 'Customer Details' }),
      el('div', { className: 'form-grid' }, [
        !isEdit ? custPickerWrap : null,
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Customer Name *' }), custNameIn]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Phone' }), custPhoneIn]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Email' }), custEmailIn]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'GST Number' }), custGstIn]),
        el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'Address' }), custAddressIn]),
      ]),
    ])
  );

  // Card 2: Vehicle Details (hidden for product-only invoices)
  vehicleCardEl = el('div', { className: 'surface-card', hidden: isVehicleHidden() }, [
    el('div', { className: 'section-header' }, [
      el('h3', { className: 'section-title', text: 'Vehicle Details' }),
    ]),
    el('div', { className: 'form-grid' }, [
      vehPickerWrap,
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Make' }), vehMakeIn]),
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Model' }), vehModelIn]),
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Registration No.' }), vehRegIn]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Segment' }),
        vehSegmentSel,
        vehSegHint,
        saveToListRow,
      ]),
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Odometer' }), vehOdometerIn]),
      ...autoLists,
    ]),
  ]);
  container.appendChild(vehicleCardEl);

  // Card 3: Services / Treatments / Products
  card3TitleEl = el('h3', { className: 'section-title', text: hasOnlyProductItems() ? 'Products' : 'Services / Treatments / Products' });
  addItemBtnEl = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    text: hasOnlyProductItems() && isProductsOnlyFlow ? '+ Add Product' : '+ Add Service / Product',
    onClick: () => openTreatmentModal(null),
  });
  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [card3TitleEl, addItemBtnEl]),
      itemsArea,
    ])
  );

  // Card 4: Discount & Total
  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('h3', { className: 'section-title', text: 'Discount & Total' }),
      ]),
      el(
        'div',
        {
          style: 'display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 20px; align-items: start;',
        },
        [
          el('div', { style: 'display: flex; flex-direction: column; gap: 12px;' }, [
            el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Invoice Discount' }), discountTypeSel]),
            discountValWrap,
            isEdit && (existingInv.paidAmount || 0) > 0
              ? el('p', {
                  className: 'muted-meta',
                  style: 'margin: 2px 0 0;',
                  text: `Already paid: ${formatRupees(existingInv.paidAmount)}. New total cannot be lower than this amount.`,
                })
              : null,
          ]),
          totalsArea,
        ]
      ),
      el('div', { style: 'display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border-hairline);' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          text: 'Cancel',
          onClick: () => {
            window.location.hash = backHash;
          },
        }),
        saveInvBtn,
      ]),
    ])
  );
  renderTreatmentsAndTotals();
}

export async function renderInvoiceEditor(container, { invoiceId = null, query = {}, productsOnly = false } = {}) {
  clearNode(container);
  const isEdit = Boolean(invoiceId);

  const [settings, customers, vehicles, services, existingInv, sourceJob] = await Promise.all([
    db.get('settings', 1),
    db.getAll('customers'),
    db.getAll('vehicles'),
    db.getAll('services'),
    isEdit ? db.get('invoices', invoiceId) : Promise.resolve(null),
    !isEdit && query.jobId ? db.get('jobs', Number(query.jobId)) : Promise.resolve(null),
  ]);

  if (isEdit && (!existingInv || existingInv.paymentStatus === 'VOID')) {
    toast('This invoice cannot be edited.', 'error');
    window.location.hash = '#/invoices';
    return;
  }

  const svcMap = new Map(services.map((s) => [s.id, s]));
  let initialItems = [];
  if (isEdit) {
    initialItems = (existingInv.itemsSnapshot || []).map((it) => {
      const matched = it.serviceId ? svcMap.get(it.serviceId) : null;
      return {
        ...it,
        itemKind: isProductItem(it) || isProductItem(matched) ? 'PRODUCT' : 'SERVICE',
      };
    });
  } else if (sourceJob) {
    const jobItems = await db.queryByIndex('jobItems', 'jobId', sourceJob.id);
    initialItems = jobItems.map((it) => {
      const matched = it.serviceId ? svcMap.get(it.serviceId) : null;
      return {
        ...it,
        itemKind: isProductItem(it) || isProductItem(matched) ? 'PRODUCT' : 'SERVICE',
      };
    });
  }

  const isProductsMode = Boolean(
    productsOnly ||
      (!isEdit && query.mode === 'products') ||
      (isEdit && existingInv && initialItems.length > 0 && initialItems.every((it) => isProductItem(it)))
  );

  renderSimpleInvoiceForm(container, {
    isEdit,
    productsOnly: isProductsMode,
    existingInv,
    sourceJob,
    initialItems,
    query,
    customers,
    vehicles,
    services,
    settings,
  });
}

export async function renderInvoiceDetail(container, invoiceId, query = {}) {
  clearNode(container);
  const [invRaw, payments, settings, services] = await Promise.all([
    db.get('invoices', invoiceId),
    db.queryByIndex('payments', 'invoiceId', invoiceId),
    db.get('settings', 1),
    db.getAll('services'),
  ]);

  if (!invRaw) {
    container.appendChild(
      renderEmptyState({
        title: 'Invoice not found',
        text: 'This invoice record does not exist.',
        actionLabel: 'Back to Invoices',
        onAction: () => {
          window.location.hash = '#/invoices';
        },
      })
    );
    return;
  }

  // Enrich legacy invoices with linked job number/odometer & customer email if missing
  let inv = invRaw;
  if (inv.jobId && (!inv.jobNoSnapshot || !inv.odometerSnapshot)) {
    const linkedJob = await db.get('jobs', inv.jobId);
    if (linkedJob) {
      inv = {
        ...inv,
        jobNoSnapshot: inv.jobNoSnapshot || linkedJob.jobNo || '',
        odometerSnapshot: inv.odometerSnapshot || linkedJob.odometer || '',
      };
    }
  }
  if (inv.customerId && !inv.customerSnapshot?.email) {
    const cust = await db.get('customers', inv.customerId);
    if (cust?.email) {
      inv = {
        ...inv,
        customerSnapshot: { ...(inv.customerSnapshot || {}), email: cust.email },
      };
    }
  }

  // Enrich items with itemKind from catalog so legacy product invoices render cleanly
  const svcMap = new Map((services || []).map((s) => [s.id, s]));
  if (Array.isArray(inv.itemsSnapshot) && inv.itemsSnapshot.length > 0) {
    inv = {
      ...inv,
      itemsSnapshot: inv.itemsSnapshot.map((it) => {
        const matched = it.serviceId ? svcMap.get(it.serviceId) : null;
        if (isProductItem(it) || isProductItem(matched)) {
          return { ...it, itemKind: 'PRODUCT' };
        }
        return it;
      }),
    };
  }
  const productsOnly = isProductsOnlyInvoice(inv);
  const plainJobNo = toPlainDocNumber(inv.jobNoSnapshot);
  const detailBackToProducts = query?.from === 'products';

  function formatPayModeLabel(mode) {
    const m = String(mode || '').toUpperCase();
    if (m === 'CASH') return 'Cash';
    if (m === 'UPI') return 'UPI';
    return mode || '';
  }

  const nonRefundPayments = payments.filter((p) => p.type !== 'REFUND' && !p.isRefund);
  const refundPayments = payments.filter((p) => p.type === 'REFUND' || p.isRefund);
  const sumNonRefund = nonRefundPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const sumRefund = refundPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const netPaymentRowsTotal = sumNonRefund - sumRefund;
  const hasDuplicatePaymentRows =
    nonRefundPayments.length > 0 &&
    (sumNonRefund > (inv.grandTotal || 0) ||
      ((inv.paidAmount || 0) === 0 && nonRefundPayments.length > 0) ||
      Math.abs(netPaymentRowsTotal - (inv.paidAmount || 0)) > 1);

  function openPaymentModal(type = 'PAYMENT') {
    const isRefund = type === 'REFUND';
    const maxPaise = isRefund ? inv.paidAmount || 0 : inv.balance || 0;
    const modeSel = el('select', { className: 'form-select' }, [
      el('option', { value: 'CASH', text: 'Cash' }),
      el('option', { value: 'UPI', text: 'UPI' }),
      el('option', { value: 'SPLIT_CASH_UPI', text: 'Split Payment (Cash + UPI)' }),
      el('option', { value: 'SPLIT_UPI_CASH', text: 'Split Payment (UPI + Cash)' }),
    ]);

    const amtIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0.01',
      step: '0.01',
      value: paiseToInputString(maxPaise),
    });
    const amtWrap = el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', text: `Amount (₹) — Max ${formatRupees(maxPaise)}` }),
      amtIn,
    ]);

    // Split payment inputs
    const splitCashIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0.01',
      step: '0.01',
      placeholder: '0.00',
    });
    const splitUpiIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0.01',
      step: '0.01',
      placeholder: '0.00',
    });

    const fillCashBtn = el('button', {
      type: 'button',
      className: 'btn btn-ghost btn-sm',
      style: 'min-height: 24px; padding: 0 6px; font-size: 11.5px;',
      text: 'Fill remaining',
    });
    const fillUpiBtn = el('button', {
      type: 'button',
      className: 'btn btn-ghost btn-sm',
      style: 'min-height: 24px; padding: 0 6px; font-size: 11.5px;',
      text: 'Fill remaining',
    });

    const splitCashWrap = el('div', { className: 'form-field' }, [
      el('div', { style: 'display: flex; align-items: center; justify-content: space-between; gap: 6px;' }, [
        el('label', { className: 'form-label', text: 'Cash Amount (₹) *' }),
        fillCashBtn,
      ]),
      splitCashIn,
    ]);
    const splitUpiWrap = el('div', { className: 'form-field' }, [
      el('div', { style: 'display: flex; align-items: center; justify-content: space-between; gap: 6px;' }, [
        el('label', { className: 'form-label', text: 'UPI Amount (₹) *' }),
        fillUpiBtn,
      ]),
      splitUpiIn,
    ]);

    const splitContainer = el('div', { className: 'form-field is-full', hidden: true });
    const splitFieldsGrid = el('div', { className: 'form-grid' });
    const splitSummaryBox = el('div', { className: 'totals-box', style: 'max-width: none; margin-top: 12px;' });
    splitContainer.appendChild(splitFieldsGrid);
    splitContainer.appendChild(splitSummaryBox);

    const refIn = el('input', { type: 'text', className: 'form-input mono', placeholder: 'UPI reference / UTR (optional)' });
    const refWrap = el('div', { className: 'form-field is-full' }, [
      el('label', { className: 'form-label', text: 'UPI Reference (Optional)' }),
      refIn,
    ]);
    refWrap.hidden = true;

    const reasonIn = el('input', { type: 'text', className: 'form-input', placeholder: 'Reason for refund' });
    const errEl = el('div', { className: 'field-error' });

    function isSplitMode() {
      return modeSel.value === 'SPLIT_CASH_UPI' || modeSel.value === 'SPLIT_UPI_CASH';
    }

    function updateSplitSummary() {
      clearNode(splitSummaryBox);
      const cashPaise = Math.max(0, parseRupeesToPaise(splitCashIn.value || '0') ?? 0);
      const upiPaise = Math.max(0, parseRupeesToPaise(splitUpiIn.value || '0') ?? 0);
      const totalPaise = cashPaise + upiPaise;
      const remainingPaise = maxPaise - totalPaise;
      const overLimit = totalPaise > maxPaise;

      const firstLabel = modeSel.value === 'SPLIT_UPI_CASH' ? 'UPI' : 'Cash';
      const firstVal = modeSel.value === 'SPLIT_UPI_CASH' ? upiPaise : cashPaise;
      const secondLabel = modeSel.value === 'SPLIT_UPI_CASH' ? 'Cash' : 'UPI';
      const secondVal = modeSel.value === 'SPLIT_UPI_CASH' ? cashPaise : upiPaise;

      splitSummaryBox.appendChild(
        el('div', { className: 'totals-row' }, [
          el('span', { text: firstLabel }),
          el('span', { className: 'mono', text: formatRupees(firstVal) }),
        ])
      );
      splitSummaryBox.appendChild(
        el('div', { className: 'totals-row' }, [
          el('span', { text: secondLabel }),
          el('span', { className: 'mono', text: formatRupees(secondVal) }),
        ])
      );
      splitSummaryBox.appendChild(
        el('div', { className: 'totals-row is-grand' }, [
          el('span', { text: isRefund ? 'Total Refund' : 'Total Paying' }),
          el('span', {
            className: 'mono',
            style: overLimit ? 'color: var(--status-danger);' : '',
            text: formatRupees(totalPaise),
          }),
        ])
      );
      splitSummaryBox.appendChild(
        el('div', { className: 'totals-row muted-meta' }, [
          el('span', { text: overLimit ? 'Exceeds max by' : isRefund ? 'Remaining paid' : 'Balance after payment' }),
          el('span', {
            className: 'mono',
            style: overLimit ? 'color: var(--status-danger); font-weight: 600;' : '',
            text: formatRupees(Math.abs(remainingPaise)),
          }),
        ])
      );
    }

    function syncModeUI() {
      const mode = modeSel.value;
      const split = isSplitMode();
      amtWrap.hidden = split;
      splitContainer.hidden = !split;
      refWrap.hidden = mode !== 'UPI' && !split;
      if (split) {
        clearNode(splitFieldsGrid);
        if (mode === 'SPLIT_UPI_CASH') {
          splitFieldsGrid.appendChild(splitUpiWrap);
          splitFieldsGrid.appendChild(splitCashWrap);
        } else {
          splitFieldsGrid.appendChild(splitCashWrap);
          splitFieldsGrid.appendChild(splitUpiWrap);
        }
        updateSplitSummary();
      }
      errEl.textContent = '';
    }

    fillCashBtn.addEventListener('click', () => {
      const upiPaise = Math.max(0, parseRupeesToPaise(splitUpiIn.value || '0') ?? 0);
      const rem = Math.max(0, maxPaise - upiPaise);
      splitCashIn.value = paiseToInputString(rem);
      updateSplitSummary();
    });
    fillUpiBtn.addEventListener('click', () => {
      const cashPaise = Math.max(0, parseRupeesToPaise(splitCashIn.value || '0') ?? 0);
      const rem = Math.max(0, maxPaise - cashPaise);
      splitUpiIn.value = paiseToInputString(rem);
      updateSplitSummary();
    });

    splitCashIn.addEventListener('input', updateSplitSummary);
    splitUpiIn.addEventListener('input', updateSplitSummary);
    modeSel.addEventListener('change', syncModeUI);
    syncModeUI();

    const saveBtn = el('button', {
      type: 'button',
      className: `btn ${isRefund ? 'btn-danger' : 'btn-primary'}`,
      text: isRefund ? 'Record Refund' : 'Save Payment',
    });
    saveBtn.addEventListener('click', async () => {
      errEl.textContent = '';
      if (isRefund && !reasonIn.value.trim()) {
        errEl.textContent = 'Enter a reason for the refund.';
        return;
      }

      let entries = [];
      let totalPaise = 0;

      if (isSplitMode()) {
        const cashPaise = parseRupeesToPaise(splitCashIn.value || '');
        const upiPaise = parseRupeesToPaise(splitUpiIn.value || '');
        if (cashPaise === null || cashPaise <= 0) {
          errEl.textContent = 'Enter a Cash amount greater than 0 (or switch to plain UPI).';
          return;
        }
        if (upiPaise === null || upiPaise <= 0) {
          errEl.textContent = 'Enter a UPI amount greater than 0 (or switch to plain Cash).';
          return;
        }
        totalPaise = cashPaise + upiPaise;
        if (totalPaise > maxPaise) {
          errEl.textContent = isRefund
            ? `Split refund (${formatRupees(totalPaise)}) exceeds paid amount of ${formatRupees(maxPaise)}.`
            : `Split total (${formatRupees(totalPaise)}) exceeds balance of ${formatRupees(maxPaise)}.`;
          return;
        }
        const cashEntry = { mode: 'CASH', amount: cashPaise, upiRef: '' };
        const upiEntry = { mode: 'UPI', amount: upiPaise, upiRef: refIn.value.trim() };
        entries = modeSel.value === 'SPLIT_UPI_CASH' ? [upiEntry, cashEntry] : [cashEntry, upiEntry];
      } else {
        const amtPaise = parseRupeesToPaise(amtIn.value);
        if (amtPaise === null || amtPaise <= 0) {
          errEl.textContent = 'Enter a valid amount greater than 0.';
          return;
        }
        if (amtPaise > maxPaise) {
          errEl.textContent = isRefund
            ? `Refund exceeds paid amount of ${formatRupees(maxPaise)}.`
            : `Amount exceeds balance of ${formatRupees(maxPaise)}.`;
          return;
        }
        totalPaise = amtPaise;
        entries = [
          {
            mode: modeSel.value,
            amount: amtPaise,
            upiRef: modeSel.value === 'UPI' ? refIn.value.trim() : '',
          },
        ];
      }

      await withSubmitLock(saveBtn, async () => {
        try {
          const role = getRoleLabel().toUpperCase();
          const now = new Date().toISOString();
          const isSplitEntry = entries.length > 1;
          await db.runTransaction(['payments', 'invoices', 'auditLog'], 'readwrite', async (tx, req) => {
            const invStore = tx.objectStore('invoices');
            const currentInv = await req(invStore.get(inv.id));
            if (!currentInv) throw new Error('Invoice not found.');
            if (currentInv.paymentStatus === 'VOID' || currentInv.isDeleted) {
              throw new Error('Cannot record payment on a voided/deleted invoice.');
            }
            const curPaid = currentInv.paidAmount || 0;
            const curBalance = currentInv.balance ?? ((currentInv.grandTotal || 0) - curPaid);
            const curMax = isRefund ? curPaid : curBalance;
            if (totalPaise > curMax) {
              throw new Error(
                isRefund
                  ? `Refund exceeds current paid amount of ${formatRupees(curMax)}.`
                  : `Payment exceeds current balance of ${formatRupees(curMax)}.`
              );
            }

            const payStore = tx.objectStore('payments');
            const auditStore = tx.objectStore('auditLog');

            // Guard against double-recording a payment that already covers the invoice,
            // and automatically remove any stale orphaned rows left from earlier failed saves.
            const allPays = await req(payStore.getAll());
            const existingForInv = allPays.filter((p) => p.invoiceId === currentInv.id);
            const existingNonRefund = existingForInv.filter((p) => p.type !== 'REFUND' && !p.isRefund);

            if (!isRefund) {
              if (curPaid === 0 && existingForInv.length > 0) {
                for (const stale of existingForInv) {
                  await req(payStore.delete(stale.id));
                }
                await req(auditStore.add({
                  entity: 'payments',
                  entityId: currentInv.id,
                  action: 'DELETE',
                  oldValue: { clearedStaleCount: existingForInv.length },
                  newValue: null,
                  by: role,
                  at: now,
                }));
              } else if (curPaid >= (currentInv.grandTotal || 0) || (curBalance <= 0 && existingNonRefund.length > 0)) {
                throw new Error('Payment is already recorded for this invoice. Use "Change Payment Mode" to update it.');
              }
            }

            for (const entry of entries) {
              const payPayload = {
                invoiceId: currentInv.id,
                mode: entry.mode,
                amount: entry.amount,
                upiRef: entry.upiRef,
                paidAt: now,
                type,
                isSplit: isSplitEntry,
                isRefund,
                reason: reasonIn.value.trim(),
                receivedBy: role,
                createdBy: role,
                createdAt: now,
                updatedAt: now,
              };
              const payId = await req(payStore.add(payPayload));
              await req(auditStore.add({
                entity: 'payments',
                entityId: payId,
                action: 'CREATE',
                oldValue: null,
                newValue: { ...payPayload, id: payId },
                by: role,
                at: now,
              }));
            }

            const nextPaid = isRefund ? curPaid - totalPaise : curPaid + totalPaise;
            const nextBalance = (currentInv.grandTotal || 0) - nextPaid;
            const nextInv = {
              ...currentInv,
              paidAmount: nextPaid,
              balance: nextBalance,
              paymentStatus: getPaymentStatus({ grandTotal: currentInv.grandTotal, paidAmount: nextPaid }),
              updatedAt: now,
            };
            await req(invStore.put(nextInv));
            await req(auditStore.add({
              entity: 'invoices',
              entityId: currentInv.id,
              action: 'UPDATE',
              oldValue: currentInv,
              newValue: nextInv,
              by: role,
              at: now,
            }));
          });
          closeModal(true);
          toast(
            entries.length > 1
              ? isRefund
                ? 'Split refund recorded.'
                : 'Split payment recorded.'
              : isRefund
              ? 'Refund recorded.'
              : 'Payment recorded.',
            'success'
          );
          renderInvoiceDetail(container, invoiceId);
        } catch (err) {
          toast(`Could not save payment: ${err.message}`, 'error');
        }
      });
    });

    openModal({
      title: isRefund ? `Refund · ${inv.invoiceNo}` : `Record Payment · ${inv.invoiceNo}`,
      body: el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Payment Option' }), modeSel]),
        amtWrap,
        splitContainer,
        refWrap,
        isRefund ? el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'Reason *' }), reasonIn]) : null,
        el('div', { className: 'form-field is-full' }, [errEl]),
      ]),
      footer: [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: () => closeModal(false) }),
        saveBtn,
      ],
    });
  }

  function openChangePaymentModal() {
    const targetMax = inv.grandTotal || 0;
    const defaultTotal =
      inv.paidAmount > 0 && inv.paidAmount <= targetMax ? inv.paidAmount : targetMax;

    // Pre-fill current mode cleanly when there is 1 payment or a clean Cash+UPI split
    let initialMode = 'CASH';
    let initialCashPaise = 0;
    let initialUpiPaise = 0;
    let initialRef = '';
    if (!hasDuplicatePaymentRows && nonRefundPayments.length === 1) {
      const only = nonRefundPayments[0];
      initialMode = String(only.mode || '').toUpperCase() === 'UPI' ? 'UPI' : 'CASH';
      initialRef = only.upiRef || '';
    } else if (!hasDuplicatePaymentRows && nonRefundPayments.length === 2) {
      const firstMode = String(nonRefundPayments[0].mode || '').toUpperCase();
      const secondMode = String(nonRefundPayments[1].mode || '').toUpperCase();
      if (firstMode !== secondMode && ['CASH', 'UPI'].includes(firstMode) && ['CASH', 'UPI'].includes(secondMode)) {
        initialMode = firstMode === 'UPI' ? 'SPLIT_UPI_CASH' : 'SPLIT_CASH_UPI';
        const cashRow = nonRefundPayments.find((p) => String(p.mode || '').toUpperCase() === 'CASH');
        const upiRow = nonRefundPayments.find((p) => String(p.mode || '').toUpperCase() === 'UPI');
        initialCashPaise = cashRow?.amount || 0;
        initialUpiPaise = upiRow?.amount || 0;
        initialRef = upiRow?.upiRef || '';
      }
    }

    const modeSel = el('select', { className: 'form-select' }, [
      el('option', { value: 'CASH', text: 'Cash' }),
      el('option', { value: 'UPI', text: 'UPI' }),
      el('option', { value: 'SPLIT_CASH_UPI', text: 'Split Payment (Cash + UPI)' }),
      el('option', { value: 'SPLIT_UPI_CASH', text: 'Split Payment (UPI + Cash)' }),
    ]);
    modeSel.value = initialMode;

    const amtIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0.01',
      step: '0.01',
      value: paiseToInputString(defaultTotal),
    });
    const amtWrap = el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', text: `Amount (₹) — Max ${formatRupees(targetMax)}` }),
      amtIn,
    ]);

    const splitCashIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0.01',
      step: '0.01',
      placeholder: '0.00',
      value: initialCashPaise > 0 ? paiseToInputString(initialCashPaise) : '',
    });
    const splitUpiIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0.01',
      step: '0.01',
      placeholder: '0.00',
      value: initialUpiPaise > 0 ? paiseToInputString(initialUpiPaise) : '',
    });

    const fillCashBtn = el('button', {
      type: 'button',
      className: 'btn btn-ghost btn-sm',
      style: 'min-height: 24px; padding: 0 6px; font-size: 11.5px;',
      text: 'Fill remaining',
    });
    const fillUpiBtn = el('button', {
      type: 'button',
      className: 'btn btn-ghost btn-sm',
      style: 'min-height: 24px; padding: 0 6px; font-size: 11.5px;',
      text: 'Fill remaining',
    });

    const splitCashWrap = el('div', { className: 'form-field' }, [
      el('div', { style: 'display: flex; align-items: center; justify-content: space-between; gap: 6px;' }, [
        el('label', { className: 'form-label', text: 'Cash Amount (₹) *' }),
        fillCashBtn,
      ]),
      splitCashIn,
    ]);
    const splitUpiWrap = el('div', { className: 'form-field' }, [
      el('div', { style: 'display: flex; align-items: center; justify-content: space-between; gap: 6px;' }, [
        el('label', { className: 'form-label', text: 'UPI Amount (₹) *' }),
        fillUpiBtn,
      ]),
      splitUpiIn,
    ]);

    const splitContainer = el('div', { className: 'form-field is-full', hidden: true });
    const splitFieldsGrid = el('div', { className: 'form-grid' });
    const splitSummaryBox = el('div', { className: 'totals-box', style: 'max-width: none; margin-top: 12px;' });
    splitContainer.appendChild(splitFieldsGrid);
    splitContainer.appendChild(splitSummaryBox);

    const refIn = el('input', {
      type: 'text',
      className: 'form-input mono',
      placeholder: 'UPI reference / UTR (optional)',
      value: initialRef,
    });
    const refWrap = el('div', { className: 'form-field is-full' }, [
      el('label', { className: 'form-label', text: 'UPI Reference (Optional)' }),
      refIn,
    ]);
    const errEl = el('div', { className: 'field-error' });

    function isSplitMode() {
      return modeSel.value === 'SPLIT_CASH_UPI' || modeSel.value === 'SPLIT_UPI_CASH';
    }

    function updateSplitSummary() {
      clearNode(splitSummaryBox);
      const cashPaise = Math.max(0, parseRupeesToPaise(splitCashIn.value || '0') ?? 0);
      const upiPaise = Math.max(0, parseRupeesToPaise(splitUpiIn.value || '0') ?? 0);
      const totalPaise = cashPaise + upiPaise;
      const remainingPaise = targetMax - totalPaise;
      const overLimit = totalPaise > targetMax;
      const firstLabel = modeSel.value === 'SPLIT_UPI_CASH' ? 'UPI' : 'Cash';
      const firstVal = modeSel.value === 'SPLIT_UPI_CASH' ? upiPaise : cashPaise;
      const secondLabel = modeSel.value === 'SPLIT_UPI_CASH' ? 'Cash' : 'UPI';
      const secondVal = modeSel.value === 'SPLIT_UPI_CASH' ? cashPaise : upiPaise;

      splitSummaryBox.appendChild(
        el('div', { className: 'totals-row' }, [
          el('span', { text: firstLabel }),
          el('span', { className: 'mono', text: formatRupees(firstVal) }),
        ])
      );
      splitSummaryBox.appendChild(
        el('div', { className: 'totals-row' }, [
          el('span', { text: secondLabel }),
          el('span', { className: 'mono', text: formatRupees(secondVal) }),
        ])
      );
      splitSummaryBox.appendChild(
        el('div', { className: 'totals-row is-grand' }, [
          el('span', { text: 'Total Payment' }),
          el('span', {
            className: 'mono',
            style: overLimit ? 'color: var(--status-danger);' : '',
            text: formatRupees(totalPaise),
          }),
        ])
      );
      splitSummaryBox.appendChild(
        el('div', { className: 'totals-row muted-meta' }, [
          el('span', { text: overLimit ? 'Exceeds invoice total by' : 'Balance after payment' }),
          el('span', {
            className: 'mono',
            style: overLimit ? 'color: var(--status-danger); font-weight: 600;' : '',
            text: formatRupees(Math.abs(remainingPaise)),
          }),
        ])
      );
    }

    function syncModeUI() {
      const mode = modeSel.value;
      const split = isSplitMode();
      amtWrap.hidden = split;
      splitContainer.hidden = !split;
      refWrap.hidden = mode !== 'UPI' && !split;
      if (split) {
        clearNode(splitFieldsGrid);
        if (mode === 'SPLIT_UPI_CASH') {
          splitFieldsGrid.appendChild(splitUpiWrap);
          splitFieldsGrid.appendChild(splitCashWrap);
        } else {
          splitFieldsGrid.appendChild(splitCashWrap);
          splitFieldsGrid.appendChild(splitUpiWrap);
        }
        updateSplitSummary();
      }
      errEl.textContent = '';
    }

    fillCashBtn.addEventListener('click', () => {
      const upiPaise = Math.max(0, parseRupeesToPaise(splitUpiIn.value || '0') ?? 0);
      splitCashIn.value = paiseToInputString(Math.max(0, targetMax - upiPaise));
      updateSplitSummary();
    });
    fillUpiBtn.addEventListener('click', () => {
      const cashPaise = Math.max(0, parseRupeesToPaise(splitCashIn.value || '0') ?? 0);
      splitUpiIn.value = paiseToInputString(Math.max(0, targetMax - cashPaise));
      updateSplitSummary();
    });

    splitCashIn.addEventListener('input', updateSplitSummary);
    splitUpiIn.addEventListener('input', updateSplitSummary);
    modeSel.addEventListener('change', syncModeUI);
    syncModeUI();

    const saveBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: 'Save Payment Option',
    });

    saveBtn.addEventListener('click', async () => {
      errEl.textContent = '';
      let entries = [];
      let totalPaise = 0;

      if (isSplitMode()) {
        const cashPaise = parseRupeesToPaise(splitCashIn.value || '');
        const upiPaise = parseRupeesToPaise(splitUpiIn.value || '');
        if (cashPaise === null || cashPaise <= 0) {
          errEl.textContent = 'Enter a Cash amount greater than 0 (or switch to plain UPI).';
          return;
        }
        if (upiPaise === null || upiPaise <= 0) {
          errEl.textContent = 'Enter a UPI amount greater than 0 (or switch to plain Cash).';
          return;
        }
        totalPaise = cashPaise + upiPaise;
        if (totalPaise > targetMax) {
          errEl.textContent = `Split total (${formatRupees(totalPaise)}) exceeds invoice total of ${formatRupees(targetMax)}.`;
          return;
        }
        const cashEntry = { mode: 'CASH', amount: cashPaise, upiRef: '' };
        const upiEntry = { mode: 'UPI', amount: upiPaise, upiRef: refIn.value.trim() };
        entries = modeSel.value === 'SPLIT_UPI_CASH' ? [upiEntry, cashEntry] : [cashEntry, upiEntry];
      } else {
        const amtPaise = parseRupeesToPaise(amtIn.value);
        if (amtPaise === null || amtPaise <= 0) {
          errEl.textContent = 'Enter a valid amount greater than 0.';
          return;
        }
        if (amtPaise > targetMax) {
          errEl.textContent = `Amount exceeds invoice total of ${formatRupees(targetMax)}.`;
          return;
        }
        totalPaise = amtPaise;
        entries = [
          {
            mode: modeSel.value,
            amount: amtPaise,
            upiRef: modeSel.value === 'UPI' ? refIn.value.trim() : '',
          },
        ];
      }

      await withSubmitLock(saveBtn, async () => {
        try {
          const role = getRoleLabel().toUpperCase();
          const now = new Date().toISOString();
          const isSplitEntry = entries.length > 1;
          await db.runTransaction(['payments', 'invoices', 'auditLog'], 'readwrite', async (tx, req) => {
            const invStore = tx.objectStore('invoices');
            const currentInv = await req(invStore.get(inv.id));
            if (!currentInv) throw new Error('Invoice not found.');
            if (currentInv.paymentStatus === 'VOID' || currentInv.isDeleted) {
              throw new Error('Cannot update payment on a voided/deleted invoice.');
            }
            if (totalPaise > (currentInv.grandTotal || 0)) {
              throw new Error(`Payment exceeds invoice total of ${formatRupees(currentInv.grandTotal || 0)}.`);
            }

            const payStore = tx.objectStore('payments');
            const auditStore = tx.objectStore('auditLog');
            const allPays = await req(payStore.getAll());
            const existingForInv = allPays.filter((p) => p.invoiceId === currentInv.id);
            const preservedPaidAt =
              existingForInv[0]?.paidAt || existingForInv[0]?.paidOn || now;

            // Replace ALL prior payment records on this invoice atomically so only one clean payment exists.
            for (const oldPay of existingForInv) {
              await req(payStore.delete(oldPay.id));
            }
            if (existingForInv.length > 0) {
              await req(auditStore.add({
                entity: 'payments',
                entityId: currentInv.id,
                action: 'DELETE',
                oldValue: { replacedCount: existingForInv.length },
                newValue: null,
                by: role,
                at: now,
              }));
            }

            for (const entry of entries) {
              const payPayload = {
                invoiceId: currentInv.id,
                mode: entry.mode,
                amount: entry.amount,
                upiRef: entry.upiRef,
                paidAt: preservedPaidAt,
                type: 'PAYMENT',
                isSplit: isSplitEntry,
                isRefund: false,
                reason: '',
                receivedBy: role,
                createdBy: role,
                createdAt: now,
                updatedAt: now,
              };
              const payId = await req(payStore.add(payPayload));
              await req(auditStore.add({
                entity: 'payments',
                entityId: payId,
                action: 'CREATE',
                oldValue: null,
                newValue: { ...payPayload, id: payId },
                by: role,
                at: now,
              }));
            }

            const nextBalance = (currentInv.grandTotal || 0) - totalPaise;
            const nextInv = {
              ...currentInv,
              paidAmount: totalPaise,
              balance: nextBalance,
              paymentStatus: getPaymentStatus({ grandTotal: currentInv.grandTotal, paidAmount: totalPaise }),
              updatedAt: now,
            };
            await req(invStore.put(nextInv));
            await req(auditStore.add({
              entity: 'invoices',
              entityId: currentInv.id,
              action: 'UPDATE',
              oldValue: currentInv,
              newValue: nextInv,
              by: role,
              at: now,
            }));
          });
          closeModal(true);
          toast('Payment mode updated cleanly.', 'success');
          renderInvoiceDetail(container, invoiceId);
        } catch (err) {
          toast(`Could not update payment: ${err.message}`, 'error');
        }
      });
    });

    const noticeText = hasDuplicatePaymentRows
      ? `This will remove the ${payments.length} extra/duplicate payment rows and keep only the single payment entered below.`
      : 'This replaces the current payment entry so the payment stays recorded only once.';

    openModal({
      title: `Change Payment Mode · ${inv.invoiceNo}`,
      body: el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field is-full' }, [
          el('div', { className: 'dup-alert-strip', style: 'margin: 0;' }, [
            el('span', { className: 'dup-alert-icon', 'aria-hidden': 'true', text: '!' }),
            el('div', { text: noticeText }),
          ]),
        ]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Payment Option' }), modeSel]),
        amtWrap,
        splitContainer,
        refWrap,
        el('div', { className: 'form-field is-full' }, [errEl]),
      ]),
      footer: [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: () => closeModal(false) }),
        saveBtn,
      ],
    });
  }

  // Action bar (hidden when printing)
  container.appendChild(
    el('div', { className: 'no-print', style: 'display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px;' }, [
      el('button', {
        type: 'button',
        className: 'detail-back',
        style: 'margin-bottom: 0;',
        text: detailBackToProducts ? '← Back to Products' : '← Back to Invoices',
        onClick: () => {
          window.location.hash = detailBackToProducts ? '#/products' : '#/invoices';
        },
      }),
      el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px;' }, [
        inv.paymentStatus !== 'VOID'
          ? el(
              'button',
              {
                type: 'button',
                className: 'btn btn-whatsapp btn-sm',
                onClick: () =>
                  openWhatsAppShareModal(inv, settings, {
                    payments,
                    onPrint: () => setTimeout(() => window.print(), 100),
                  }),
              },
              [createSvgIcon(WHATSAPP_PATH), el('span', { text: 'Share on WhatsApp' })]
            )
          : null,
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            onClick: () => openInvoicePdfModal(inv, payments, settings),
          },
          [createSvgIcon(PDF_PATH), el('span', { text: 'Preview PDF' })]
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            onClick: () => {
              try {
                const fname = downloadInvoicePdf(inv, payments, settings);
                toast(`Downloaded ${fname}.`, 'success');
              } catch (err) {
                toast(`Could not download PDF: ${err.message}`, 'error');
              }
            },
          },
          [createSvgIcon(DOWNLOAD_PATH), el('span', { text: 'Download PDF' })]
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            onClick: () => window.print(),
          },
          [createSvgIcon(PRINT_PATH), el('span', { text: 'Print' })]
        ),
        inv.paymentStatus !== 'VOID'
          ? el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              text: 'Edit',
              onClick: () => {
                window.location.hash = `#/invoices/${inv.id}/edit`;
              },
            })
          : null,
        inv.paymentStatus !== 'VOID' && inv.balance > 0 && !hasDuplicatePaymentRows
          ? el('button', {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              text: inv.paidAmount > 0 ? 'Record Remaining' : 'Record Payment',
              onClick: () => openPaymentModal('PAYMENT'),
            })
          : null,
        inv.paymentStatus !== 'VOID' && (payments.length > 0 || inv.paidAmount > 0)
          ? el('button', {
              type: 'button',
              className: hasDuplicatePaymentRows ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm',
              text: hasDuplicatePaymentRows ? 'Fix Duplicate Payments' : 'Change Payment Mode',
              onClick: () => openChangePaymentModal(),
            })
          : null,
        inv.paymentStatus !== 'VOID' && isAdmin() && inv.paidAmount > 0 && !hasDuplicatePaymentRows
          ? el('button', { type: 'button', className: 'btn btn-secondary btn-sm', text: 'Refund', onClick: () => openPaymentModal('REFUND') })
          : null,
        inv.paymentStatus !== 'VOID'
          ? el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              text: 'Delete / Void',
              onClick: async () => {
                const deleted = await deleteInvoiceRecord(inv);
                if (deleted) renderInvoiceDetail(container, invoiceId);
              },
            })
          : null,
      ]),
    ])
  );

  if (inv.paymentStatus !== 'VOID' && hasDuplicatePaymentRows) {
    container.appendChild(
      el('div', { className: 'dup-alert-strip no-print', style: 'margin-bottom: 14px; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;' }, [
        el('div', { style: 'display: flex; align-items: flex-start; gap: 10px; flex: 1; min-width: 220px;' }, [
          el('span', { className: 'dup-alert-icon', 'aria-hidden': 'true', text: '!' }),
          el('div', {
            text: `Found ${payments.length} extra/duplicate payment rows on this invoice from an earlier failed save. Click "Fix Duplicate Payments" to replace them with one clean payment record.`,
          }),
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          text: 'Fix Duplicate Payments',
          onClick: () => openChangePaymentModal(),
        }),
      ])
    );
  }

  // Printable A4 Tax Invoice (matches K.K.AUTOSHINE / 3M Car Care Studio official PDF format)
  const fmtPlain = (paise) => (Math.round(Number(paise || 0)) / 100).toFixed(2);
  const defaultHsn = settings?.defaultHsnSac || '998729';
  const taxRateNum = inv.taxMode === 'NONE' ? 0 : Number(inv.taxRate || 0);
  const items = inv.itemsSnapshot || [];
  const invDisc = inv.discountAmount || 0;
  const afterDisc = Math.max(0, (inv.subtotal ?? 0) - invDisc);
  const computedTaxable =
    inv.taxableValue ??
    (inv.taxMode === 'INCLUSIVE'
      ? Math.round(afterDisc / (1 + taxRateNum / 100))
      : afterDisc);
  const gst = computeGstBreakup({
    taxAmount: inv.taxAmount || 0,
    taxRate: taxRateNum,
    taxMode: inv.taxMode,
    studioStateCode: settings?.stateCode || '27',
    customerGstNo: inv.customerSnapshot?.gstNo || '',
  });
  const rawLegalName = String(settings?.legalName || '').trim();
  const legalName =
    !rawLegalName || ['K.K.PUBLICITY', 'K.K.AUTOSHINE'].includes(rawLegalName.toUpperCase())
      ? 'K.K.AUTOSHINE'
      : rawLegalName;
  const studioAddr =
    settings?.address ||
    '3M Car care Studio Aundh-Balewadi, Sr.No 157/158 Kalamkar Corner, near Jupiter Hospital, Opposite Rutupurna Society, Baner, Pune 411045, PUNE - 411045';

  const sheet = el('div', { className: `print-sheet inv-sheet surface-card ${inv.paymentStatus === 'VOID' ? 'is-void' : ''}` }, [
    inv.paymentStatus === 'VOID' ? el('div', { className: 'void-watermark', text: 'VOID' }) : null,

    // 1. Centered Letterhead with exact extracted 3M CAR CARE STUDIO+ logo
    el('div', { className: 'inv-letterhead' }, [
      el('img', {
        src: STUDIO_LOGO_DATA_URL,
        alt: '3M Car Care Studio',
        className: 'inv-logo-img',
      }),
      el('div', { className: 'inv-firm-name', text: legalName }),
      el('div', { className: 'inv-studio-addr', text: studioAddr }),
      settings?.phone
        ? el('div', { className: 'inv-studio-line' }, [el('strong', { text: 'Phone :' }), document.createTextNode(` ${settings.phone}`)])
        : null,
      el('div', { className: 'inv-studio-line' }, [el('strong', { text: 'StateCode :' }), document.createTextNode(` ${settings?.stateCode || '27'}`)]),
      el('div', { className: 'inv-studio-line' }, [el('strong', { text: 'PAN :' }), document.createTextNode(settings?.panNo ? ` ${settings.panNo}` : '')]),
      el('div', { className: 'inv-studio-line' }, [el('strong', { text: 'GSTN :' }), document.createTextNode(settings?.gstNo ? ` ${settings.gstNo}` : '')]),
      el('div', { className: 'inv-doc-title', text: 'TAX INVOICE' }),
      el('div', { className: 'inv-doc-meta' }, [el('strong', { text: 'Tax Invoice No : ' }), document.createTextNode(toPlainDocNumber(inv.invoiceNo))]),
      !productsOnly || plainJobNo
        ? el('div', { className: 'inv-doc-meta' }, [el('strong', { text: 'Job No : ' }), document.createTextNode(plainJobNo || '-')])
        : null,
    ]),

    // 2. Customer & Vehicle metadata (Vehicle Details hidden on product-only invoices)
    el('div', { className: 'inv-meta-grid', style: productsOnly ? 'grid-template-columns: 1fr;' : '' }, [
      el('div', {}, [
        el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'Date:' }), document.createTextNode(inv.invoiceDate ? `${formatDateIST(inv.invoiceDate)}.` : '')]),
        el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'Name:' }), el('strong', { text: inv.customerSnapshot?.name || '' })]),
        el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'Phone-no:' }), document.createTextNode(inv.customerSnapshot?.phone || '')]),
        el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'Email:' }), document.createTextNode(inv.customerSnapshot?.email || '')]),
        el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'Address:' }), document.createTextNode(inv.customerSnapshot?.address || ',,')]),
        el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'GST:' }), document.createTextNode(inv.customerSnapshot?.gstNo || '')]),
      ]),
      !productsOnly
        ? el('div', { className: 'inv-meta-grid is-right', style: 'display: block; margin: 0;' }, [
            el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'Make:' }), document.createTextNode(inv.vehicleSnapshot?.make || '')]),
            el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'Model:' }), document.createTextNode(inv.vehicleSnapshot?.model || '')]),
            el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'Reg-no:' }), document.createTextNode(inv.vehicleSnapshot?.regNo || '')]),
            el('div', { className: 'inv-meta-row' }, [el('strong', { text: 'Odometer:' }), document.createTextNode(inv.odometerSnapshot ? ` ${inv.odometerSnapshot}` : ' -')]),
          ])
        : null,
    ]),

    // 3. SERVICE / TREATMENT / PRODUCTS Table (exact PDF column widths)
    el('div', { className: 'inv-section-heading', text: getInvoiceSectionHeading(inv) }),
    el('div', { className: 'inv-table-wrap' }, [
      el('table', { className: 'inv-table is-service' }, [
        el('colgroup', {}, [
          el('col', { style: 'width: 26.52%;' }),
          el('col', { style: 'width: 12.50%;' }),
          el('col', { style: 'width: 11.56%;' }),
          el('col', { style: 'width: 11.75%;' }),
          el('col', { style: 'width: 10.23%;' }),
          el('col', { style: 'width: 12.50%;' }),
          el('col', { style: 'width: 14.94%;' }),
        ]),
        el('thead', {}, [
          el('tr', {}, [
            el('th', { className: 'text-center', text: 'Item' }),
            el('th', { className: 'text-center', text: 'HSN/SAC' }),
            el('th', { className: 'text-center', text: 'Qty' }),
            el('th', { className: 'text-center', text: 'Price' }),
            el('th', { className: 'text-center', text: 'Tax %' }),
            el('th', { className: 'text-center', text: 'Discount' }),
            el('th', { className: 'text-center', text: 'Final Price' }),
          ]),
        ]),
        el('tbody', {}, [
          ...items.map((it) => {
            const isDec = it.pricingTypeSnapshot === 'PER_SQFT';
            const qtyDisplay = isDec ? Number(it.sqft || 0).toFixed(4) : Number(it.qty || 1).toFixed(4);
            const discDisplay = it.discountAmount
              ? it.discountType === 'PERCENT'
                ? Number(it.discountValue || 0).toFixed(2)
                : `Rs.${fmtPlain(it.discountAmount)}`
              : '0.00';
            return el('tr', {}, [
              el('td', { className: 'text-left', text: formatInvoiceItemName(it, inv.vehicleSnapshot?.segment) }),
              el('td', { className: 'text-center', text: it.hsnSac || defaultHsn }),
              el('td', { className: `text-center ${isDec ? 'is-qty-decimal' : ''}`, text: qtyDisplay }),
              el('td', { className: 'text-center', text: fmtPlain(it.rate) }),
              el('td', { className: 'text-center', text: `${taxRateNum}%` }),
              el('td', { className: 'text-center', text: discDisplay }),
              el('td', { className: 'text-right', text: fmtPlain(it.amount) }),
            ]);
          }),
          el('tr', { className: 'inv-total-row' }, [
            el('td', { colSpan: '6', className: 'text-left', text: 'Total' }),
            el('td', { className: 'text-right', text: fmtPlain(inv.subtotal) }),
          ]),
        ]),
      ]),
    ]),

    // 4. GST Breakup Table (exact PDF column widths)
    el('div', { className: 'inv-table-wrap' }, [
      el('table', { className: 'inv-table is-gst' }, [
        el('colgroup', {}, [
          el('col', { style: 'width: 12.64%;' }),
          el('col', { style: 'width: 8.43%;' }),
          el('col', { style: 'width: 12.64%;' }),
          el('col', { style: 'width: 8.42%;' }),
          el('col', { style: 'width: 17.09%;' }),
          el('col', { style: 'width: 11.38%;' }),
          el('col', { style: 'width: 18.01%;' }),
          el('col', { style: 'width: 11.40%;' }),
        ]),
        el('thead', {}, [
          el('tr', {}, [
            el('th', { className: 'text-center', text: 'Amount' }),
            el('th', { className: 'text-center' }, [document.createTextNode('CGST'), el('br'), document.createTextNode('%')]),
            el('th', { className: 'text-center' }, [document.createTextNode('CGST'), el('br'), document.createTextNode('Amt')]),
            el('th', { className: 'text-center' }, [document.createTextNode('SGST'), el('br'), document.createTextNode('%')]),
            el('th', { className: 'text-center', text: 'SGST Amt' }),
            el('th', { className: 'text-center', text: 'IGST %' }),
            el('th', { className: 'text-center', text: 'IGST Amt' }),
            el('th', { className: 'text-center', text: 'Tax' }),
          ]),
        ]),
        el('tbody', {}, [
          el('tr', {}, [
            el('td', { className: 'text-center', text: fmtPlain(computedTaxable) }),
            el('td', { className: 'text-center', text: `${gst.cgstRate} %` }),
            el('td', { className: 'text-center', text: fmtPlain(gst.cgstAmount) }),
            el('td', { className: 'text-center', text: `${gst.sgstRate} %` }),
            el('td', { className: 'text-center', text: fmtPlain(gst.sgstAmount) }),
            el('td', { className: 'text-center', text: `${gst.igstRate} %` }),
            el('td', { className: 'text-center', text: fmtPlain(gst.igstAmount) }),
            el('td', { className: 'text-right', text: fmtPlain(gst.totalTax) }),
          ]),
          el('tr', { className: 'inv-total-gray' }, [
            el('td', { colSpan: '7', className: 'text-left', text: 'Total' }),
            el('td', { className: 'text-right', text: fmtPlain(computedTaxable) }),
          ]),
        ]),
      ]),
    ]),

    // 5. Shaded Summary Rows (clean 4-row whole-rupee match to reference PDFs)
    (() => {
      const roundedTaxable = Math.round(computedTaxable / 100) * 100;
      const roundedTax = Math.round((inv.taxAmount || 0) / 100) * 100;
      const canUseWholeSummary = roundedTaxable + roundedTax === inv.grandTotal;
      return el('table', { className: 'inv-summary' }, [
        el('tbody', {}, [
          invDisc > 0
            ? el('tr', {}, [
                el('td', { className: 'text-left', text: 'Invoice Discount' }),
                el('td', { className: 'text-right', text: `-${fmtPlain(invDisc)}` }),
              ])
            : null,
          el('tr', {}, [
            el('td', { className: 'text-left', text: 'Net Total' }),
            el('td', { className: 'text-right', text: fmtPlain(inv.grandTotal) }),
          ]),
          el('tr', {}, [
            el('td', { className: 'text-left', text: 'Total Amount Without Tax' }),
            el('td', { className: 'text-right', text: fmtPlain(canUseWholeSummary ? roundedTaxable : computedTaxable) }),
          ]),
          el('tr', {}, [
            el('td', { className: 'text-left', text: 'Total Tax Amount' }),
            el('td', { className: 'text-right', text: fmtPlain(canUseWholeSummary ? roundedTax : inv.taxAmount) }),
          ]),
          !canUseWholeSummary && inv.roundOff
            ? el('tr', {}, [
                el('td', { className: 'text-left', text: 'Round-off' }),
                el('td', { className: 'text-right', text: fmtPlain(inv.roundOff) }),
              ])
            : null,
          el('tr', { className: 'is-payable' }, [
            el('td', { className: 'text-left is-label', text: 'Total Amount Payable' }),
            el('td', { className: 'text-right', text: fmtPlain(inv.grandTotal) }),
          ]),
        (inv.paidAmount || 0) > 0 && (inv.balance || 0) > 0
          ? el('tr', { className: 'is-subtle' }, [
              el('td', { className: 'text-left', text: 'Amount Paid' }),
              el('td', { className: 'text-right', text: fmtPlain(inv.paidAmount) }),
            ])
          : null,
        (inv.paidAmount || 0) > 0 && (inv.balance || 0) > 0
          ? el('tr', { className: 'is-subtle' }, [
              el('td', { className: 'text-left', text: 'Balance Due' }),
              el('td', { className: 'text-right', text: fmtPlain(inv.balance) }),
            ])
          : null,
      ]),
    ]);
    })(),

    // 6. Payments Table (exact PDF column widths)
    el('div', { className: 'inv-payments-title', text: 'Payments' }),
    el('div', { className: 'inv-table-wrap' }, [
      el('table', { className: 'inv-table is-payments' }, [
        el('colgroup', {}, [
          el('col', { style: 'width: 29.49%;' }),
          el('col', { style: 'width: 12.64%;' }),
          el('col', { style: 'width: 17.09%;' }),
          el('col', { style: 'width: 17.08%;' }),
          el('col', { style: 'width: 12.31%;' }),
          el('col', { style: 'width: 11.40%;' }),
        ]),
        el('thead', {}, [
          el('tr', {}, [
            el('th', { className: 'text-center', text: 'Payment Option' }),
            el('th', { className: 'text-center', text: 'Number' }),
            el('th', { className: 'text-center', text: 'Amount' }),
            el('th', { className: 'text-center', text: 'Paid On' }),
            el('th', { className: 'text-center', text: 'Date' }),
            el('th', { className: 'text-center is-name-head', text: 'Name' }),
          ]),
        ]),
        el(
          'tbody',
          {},
          payments.length === 0
            ? [
                el('tr', {}, [
                  el('td', { colSpan: '6', className: 'text-left', style: 'color: #6b7280;', text: 'No payments recorded yet.' }),
                ]),
              ]
            : (() => {
                const distinctModes = new Set(
                  payments.filter((x) => x.type !== 'REFUND').map((x) => String(x.mode || '').toUpperCase())
                );
                return payments.map((p) => {
                  const isSplitPayment = Boolean(p.isSplit) || (payments.length > 1 && distinctModes.size > 1);
                  const nameClean = isSplitPayment
                    ? ''
                    : String(inv.customerSnapshot?.name || '')
                        .replace(/^(Mr\.|Mrs\.|Ms\.)\s*/i, '')
                        .replace(/\.$/, '');
                  const modeLabel = formatPayModeLabel(p.mode);
                  return el('tr', {}, [
                    el('td', { className: 'text-left', text: p.type === 'REFUND' ? `${modeLabel} (R)` : modeLabel }),
                    el('td', { className: 'text-center', text: p.upiRef || '' }),
                    el('td', {
                      className: 'text-center',
                      style: p.type === 'REFUND' ? 'color: #dc2626;' : '',
                      text: p.type === 'REFUND' ? `-${fmtPlain(p.amount)}` : fmtPlain(p.amount),
                    }),
                    el('td', { className: 'text-center', text: '' }),
                    el('td', { className: 'text-center', text: formatDateIST(p.paidAt) }),
                    el('td', { className: 'text-center', text: nameClean }),
                  ]);
                });
              })()
        ),
      ]),
    ]),

    // 7. Signature line (exact text from original PDF)
    el('div', {
      className: 'inv-signatures',
      text: 'Authorised Signatory___________________    Customer Signature: ____________________',
    }),
  ]);

  container.appendChild(sheet);

  if (query && query.print === '1') {
    setTimeout(() => window.print(), 250);
  }
}
