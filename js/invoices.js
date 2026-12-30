// Invoices Dashboard: Create, Edit, Delete (Void), View, Print A4, Payments (Cash/UPI) (Spec §4.6, §4.7, §6, §8.6, §8.7 + User Request).
import * as db from './db.js';
import { getRoleLabel, isAdmin } from './auth.js';
import {
  buildInvoiceWhatsAppMessage,
  buildWhatsAppUrl,
  calculateInvoiceTotals,
  calculateLineItemTotals,
  getFinancialYearCode,
  getPaymentStatus,
  parseRupeesToPaise,
  resolveServiceRate,
} from './models.js';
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
import { openCustomerModal } from './customers.js';
import { canSharePdfFile, createInvoicePdfBundle, downloadInvoicePdf, getInvoicePdfFilename } from './invoicePdf.js';

let invFilter = { status: 'ACTIVE', search: '' };

function paymentBadgeClass(status) {
  if (status === 'PAID') return 'status-active';
  if (status === 'PARTIAL') return 'status-warn';
  if (status === 'VOID') return 'status-inactive';
  return 'status-danger';
}

function createSvgIcon(pathData) {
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

const WHATSAPP_PATH =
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

const PDF_PATH =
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

  const ok = await confirmDialog({
    title: `Delete / Void Invoice ${inv.invoiceNo}?`,
    message: `This marks ${inv.invoiceNo} as VOID so it is excluded from sales and active invoices. The invoice number stays permanently reserved for audit.`,
    confirmLabel: 'Delete / Void',
    danger: true,
  });
  if (!ok) return false;

  try {
    await db.update(
      'invoices',
      {
        ...inv,
        paymentStatus: 'VOID',
        voidReason: inv.voidReason || 'Deleted/voided by user',
        voidedAt: new Date().toISOString(),
        isDeleted: true,
      },
      getRoleLabel().toUpperCase(),
      inv.updatedAt
    );
    toast(`Invoice ${inv.invoiceNo} deleted (marked VOID).`, 'success');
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
          text: 'Create an invoice directly for any customer or from a completed service job.',
          actionLabel: '+ Create Invoice',
          onAction: () => {
            window.location.hash = '#/invoices/new';
          },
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
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: '+ Create Invoice',
        onClick: () => {
          window.location.hash = '#/invoices/new';
        },
      }),
    ])
  );
  container.appendChild(listWrap);
  renderTable();
}

export async function renderInvoiceEditor(container, { invoiceId = null, query = {} } = {}) {
  clearNode(container);
  const isEdit = Boolean(invoiceId);

  let [settings, customers, vehicles, services, existingInv, sourceJob] = await Promise.all([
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

  customers = customers.filter((c) => !c.isDeleted && c.isActive !== false).sort((a, b) => a.name.localeCompare(b.name));
  const activeServices = services.filter((s) => !s.isDeleted && s.isActive !== false);

  let items = [];
  let selectedCustomerId = existingInv?.customerId || sourceJob?.customerId || Number(query.customerId) || (customers[0]?.id ?? 0);
  let selectedVehicleId = existingInv?.vehicleId || sourceJob?.vehicleId || 0;

  if (isEdit) {
    items = (existingInv.itemsSnapshot || []).map((it) => ({ ...it }));
  } else if (sourceJob) {
    const jobItems = await db.queryByIndex('jobItems', 'jobId', sourceJob.id);
    items = jobItems.map((it) => ({ ...it }));
  }

  const custSelect = el('select', { className: 'form-select' });
  const vehSelect = el('select', { className: 'form-select' });

  function syncCustomers() {
    clearNode(custSelect);
    custSelect.appendChild(el('option', { value: '', text: 'Select customer...' }));
    for (const c of customers) {
      custSelect.appendChild(el('option', { value: String(c.id), text: c.phone ? `${c.name} (${c.phone})` : c.name }));
    }
    custSelect.value = selectedCustomerId ? String(selectedCustomerId) : '';
  }

  function syncVehicles() {
    clearNode(vehSelect);
    const list = vehicles.filter((v) => v.customerId === Number(custSelect.value) && v.isActive !== false);
    vehSelect.appendChild(el('option', { value: '', text: list.length ? 'Select vehicle...' : 'No vehicle registered' }));
    for (const v of list) {
      vehSelect.appendChild(
        el('option', { value: String(v.id), text: `${v.make} ${v.model}${v.regNo ? ` (${v.regNo})` : ''}` })
      );
    }
    if (selectedVehicleId && list.some((v) => v.id === selectedVehicleId)) {
      vehSelect.value = String(selectedVehicleId);
    } else if (list.length > 0) {
      selectedVehicleId = list[0].id;
      vehSelect.value = String(selectedVehicleId);
    } else {
      selectedVehicleId = 0;
    }
  }

  custSelect.addEventListener('change', () => {
    selectedCustomerId = Number(custSelect.value) || 0;
    selectedVehicleId = 0;
    syncVehicles();
  });
  vehSelect.addEventListener('change', () => {
    selectedVehicleId = Number(vehSelect.value) || 0;
  });

  syncCustomers();
  syncVehicles();

  const invDateIn = el('input', {
    type: 'date',
    className: 'form-input',
    value: existingInv?.invoiceDate || todayISODateIST(),
  });
  const discountTypeSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'NONE', text: 'No Discount' }),
    el('option', { value: 'PERCENT', text: 'Percent (%)' }),
    el('option', { value: 'FLAT', text: 'Flat Amount (₹)' }),
  ]);
  discountTypeSel.value = existingInv?.discountType || 'NONE';

  const discountValIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: '0',
    step: '0.01',
    value:
      existingInv?.discountType === 'FLAT'
        ? paiseToInputString(existingInv.discountValue || 0)
        : String(existingInv?.discountValue || 0),
  });

  const initialTaxMode = existingInv?.taxMode || settings?.taxMode || 'INCLUSIVE';
  const initialTaxRate = initialTaxMode === 'NONE' ? 0 : (existingInv?.taxRate ?? settings?.taxRate ?? 18);

  const taxRateIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: '0',
    max: '28',
    step: '0.5',
    value: String(initialTaxRate),
  });

  const gstInclusiveCb = el('input', {
    type: 'checkbox',
    id: 'inv-gst-inclusive-cb',
    checked: initialTaxMode === 'INCLUSIVE',
  });
  const gstInclusiveLabel = el('span', {
    style: 'font-weight: 600;',
    text: `Price list rates include ${initialTaxRate || 18}% GST`,
  });
  const gstInclusiveWrap = el(
    'label',
    {
      for: 'inv-gst-inclusive-cb',
      style: 'display: flex; align-items: center; gap: 8px; cursor: pointer; min-height: 40px; padding: 6px 10px; border: 1px solid var(--border-hairline); border-radius: var(--radius-sm); background: var(--bg-subtle);',
    },
    [gstInclusiveCb, gstInclusiveLabel]
  );

  function syncGstCheckboxLabel() {
    const rate = Math.max(0, Number(taxRateIn.value || 0));
    gstInclusiveCb.disabled = rate <= 0;
    gstInclusiveLabel.textContent =
      rate <= 0 ? 'No GST applied (0%)' : `Price list rates include ${rate}% GST`;
  }
  syncGstCheckboxLabel();

  // Add Service / Treatment / Product bar (no Pricing Type dropdown; includes line-level discount)
  let activeLineMode = 'FIXED';
  const svcPicker = el('select', { className: 'form-select' }, [
    el('option', { value: '', text: '— Select service / treatment / product or type custom —' }),
    ...activeServices.map((s) => el('option', { value: String(s.id), text: `${s.name} — ${s.category || 'Other'}` })),
  ]);
  const lineNameIn = el('input', { type: 'text', className: 'form-input', placeholder: 'Service / treatment / product name' });
  const lineQtyLabel = el('label', { className: 'form-label', text: 'Qty *' });
  const lineQtyIn = el('input', { type: 'number', className: 'form-input mono', min: '0.01', step: '0.01', value: '1', placeholder: 'Qty' });
  const lineRateIn = el('input', { type: 'number', className: 'form-input mono', min: '0', step: '0.01', placeholder: 'Rate (₹)' });

  const lineDiscTypeSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'NONE', text: 'No Discount' }),
    el('option', { value: 'PERCENT', text: 'Discount %' }),
    el('option', { value: 'FLAT', text: 'Discount Amount (₹)' }),
  ]);
  const lineDiscValLabel = el('label', { className: 'form-label', text: 'Discount Value' });
  const lineDiscValIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: '0',
    step: '0.01',
    placeholder: '0',
    disabled: true,
  });

  const linePreview = el('div', {
    style: 'display: flex; flex-wrap: wrap; gap: 14px; align-items: center; padding: 8px 12px; border-radius: var(--radius-sm); background: var(--bg-subtle); border: 1px solid var(--border-hairline); font-size: 13px;',
  });

  function syncLineQtyAndDiscUI() {
    const isSqft = activeLineMode === 'PER_SQFT';
    lineQtyLabel.textContent = isSqft ? 'Area (Sq. Ft.) *' : 'Qty *';
    lineQtyIn.placeholder = isSqft ? 'Sq. Ft.' : 'Qty';
    const dType = lineDiscTypeSel.value;
    if (dType === 'NONE') {
      lineDiscValIn.disabled = true;
      lineDiscValIn.value = '';
      lineDiscValLabel.textContent = 'Discount Value';
      lineDiscValIn.placeholder = '0';
    } else if (dType === 'PERCENT') {
      lineDiscValIn.disabled = false;
      lineDiscValLabel.textContent = 'Discount (%)';
      lineDiscValIn.placeholder = 'e.g. 10';
    } else {
      lineDiscValIn.disabled = false;
      lineDiscValLabel.textContent = 'Discount Amount (₹)';
      lineDiscValIn.placeholder = 'e.g. 500';
    }
  }

  function updateLinePreview() {
    clearNode(linePreview);
    const ratePaise = parseRupeesToPaise(lineRateIn.value || '0') ?? 0;
    const val = Math.max(0, Number(lineQtyIn.value || 0));
    const isSqft = activeLineMode === 'PER_SQFT';
    const qty = isSqft ? 1 : val;
    const sqft = isSqft ? val : 0;
    const dType = lineDiscTypeSel.value;
    let dVal = 0;
    if (dType === 'PERCENT') dVal = Math.min(100, Math.max(0, Number(lineDiscValIn.value || 0)));
    if (dType === 'FLAT') dVal = parseRupeesToPaise(lineDiscValIn.value || '0') ?? 0;

    const { grossAmount, discountAmount, amount } = calculateLineItemTotals({
      pricingType: activeLineMode,
      ratePaise,
      qty,
      sqft,
      discountType: dType,
      discountValue: dVal,
    });
    linePreview.appendChild(el('span', { className: 'muted-meta', text: `Gross: ${formatRupees(grossAmount)}` }));
    if (discountAmount > 0) {
      linePreview.appendChild(el('span', { style: 'color: var(--status-success); font-weight: 600;', text: `Discount: -${formatRupees(discountAmount)}` }));
    }
    linePreview.appendChild(el('span', { className: 'mono', style: 'font-weight: 700;', text: `Line Total: ${formatRupees(amount)}` }));
  }

  syncLineQtyAndDiscUI();
  updateLinePreview();

  svcPicker.addEventListener('change', () => {
    const svc = activeServices.find((s) => String(s.id) === svcPicker.value);
    if (!svc) {
      activeLineMode = 'FIXED';
      syncLineQtyAndDiscUI();
      updateLinePreview();
      return;
    }
    const veh = vehicles.find((v) => v.id === Number(vehSelect.value));
    activeLineMode = svc.pricingType || 'FIXED';
    lineNameIn.value = svc.name;
    lineRateIn.value = paiseToInputString(resolveServiceRate(svc, veh?.segment || 'MEDIUM'));
    lineQtyIn.value = '1';
    syncLineQtyAndDiscUI();
    updateLinePreview();
  });

  [lineQtyIn, lineRateIn, lineDiscValIn].forEach((n) => n.addEventListener('input', updateLinePreview));
  lineDiscTypeSel.addEventListener('change', () => {
    syncLineQtyAndDiscUI();
    updateLinePreview();
  });

  const itemsArea = el('div');
  const totalsArea = el('div');

  function getComputedTotals() {
    const grossSubtotal = items.reduce((s, it) => s + (it.grossAmount ?? it.amount ?? 0), 0);
    const lineDiscountTotal = items.reduce((s, it) => s + (it.discountAmount || 0), 0);
    const subtotal = items.reduce((s, it) => s + (it.amount || 0), 0);
    const dType = discountTypeSel.value;
    let dVal = 0;
    if (dType === 'PERCENT') dVal = Math.min(100, Math.max(0, Number(discountValIn.value || 0)));
    if (dType === 'FLAT') dVal = parseRupeesToPaise(discountValIn.value || '0') ?? 0;
    const taxRate = Math.max(0, Number(taxRateIn.value || 0));
    const taxMode = taxRate <= 0 ? 'NONE' : gstInclusiveCb.checked ? 'INCLUSIVE' : 'EXCLUSIVE';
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

  function formatLineDiscCell(it) {
    if (!it.discountAmount) return '—';
    if (it.discountType === 'PERCENT') {
      return `${it.discountValue}% (-${formatRupees(it.discountAmount)})`;
    }
    return `-${formatRupees(it.discountAmount)}`;
  }

  function renderItemsAndTotals() {
    clearNode(itemsArea);
    clearNode(totalsArea);

    if (items.length === 0) {
      itemsArea.appendChild(el('p', { className: 'muted-meta', style: 'margin: 0;', text: 'No line items yet. Add services, treatments, or products above.' }));
    } else {
      itemsArea.appendChild(
        el('div', { className: 'table-wrap' }, [
          el('table', { className: 'data-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: 'Description' }),
                el('th', { className: 'text-right', text: 'Qty / SqFt' }),
                el('th', { className: 'text-right', text: 'Rate' }),
                el('th', { className: 'text-right', text: 'Disc' }),
                el('th', { className: 'text-right', text: 'Amount' }),
                el('th', { className: 'text-right', text: 'Remove' }),
              ]),
            ]),
            el(
              'tbody',
              {},
              items.map((it, idx) =>
                el('tr', {}, [
                  el('td', { style: 'font-weight: 500;', text: it.serviceNameSnapshot }),
                  el('td', {
                    className: 'text-right tabular-nums',
                    text: it.pricingTypeSnapshot === 'PER_SQFT' ? `${it.sqft} sq ft` : String(it.qty || 1),
                  }),
                  el('td', { className: 'text-right tabular-nums', text: formatRupees(it.rate) }),
                  el('td', {
                    className: 'text-right tabular-nums muted-meta',
                    text: formatLineDiscCell(it),
                  }),
                  el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatRupees(it.amount) }),
                  el('td', { className: 'text-right' }, [
                    el('button', {
                      type: 'button',
                      className: 'btn btn-ghost btn-sm',
                      style: 'color: var(--status-danger);',
                      text: '×',
                      onClick: () => {
                        items.splice(idx, 1);
                        renderItemsAndTotals();
                      },
                    }),
                  ]),
                ])
              )
            ),
          ]),
        ])
      );
    }

    const { grossSubtotal, lineDiscountTotal, totals, taxMode, taxRate } = getComputedTotals();
    const hasAnyDiscount = lineDiscountTotal > 0 || totals.discountAmount > 0;
    totalsArea.appendChild(
      el('div', { className: 'totals-box' }, [
        lineDiscountTotal > 0
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Gross Amount' }),
              el('span', { className: 'mono tabular-nums', text: formatRupees(grossSubtotal) }),
            ])
          : null,
        lineDiscountTotal > 0
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Line Discount' }),
              el('span', { className: 'mono tabular-nums', text: `-${formatRupees(lineDiscountTotal)}` }),
            ])
          : null,
        lineDiscountTotal === 0
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Gross Amount' }),
              el('span', { className: 'mono tabular-nums', text: formatRupees(totals.subtotal) }),
            ])
          : null,
        totals.discountAmount > 0
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Invoice Discount' }),
              el('span', { className: 'mono tabular-nums', text: `-${formatRupees(totals.discountAmount)}` }),
            ])
          : null,
        hasAnyDiscount
          ? el('div', { className: 'totals-row' }, [
              el('span', { text: 'Discounted Amount' }),
              el('span', { className: 'mono tabular-nums', text: formatRupees(totals.afterDiscount) }),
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
          ? el('div', { className: 'totals-row' }, [el('span', { text: 'Round-off' }), el('span', { className: 'mono tabular-nums', text: formatRupees(totals.roundOff) })])
          : null,
        el('div', { className: 'totals-row is-grand' }, [
          el('span', { text: 'Grand Total' }),
          el('span', { className: 'mono tabular-nums', text: formatRupees(totals.grandTotal) }),
        ]),
      ])
    );
  }

  const addLineBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: '+ Add Line',
    onClick: () => {
      const name = lineNameIn.value.trim();
      const mode = activeLineMode || 'FIXED';
      const ratePaise = parseRupeesToPaise(lineRateIn.value);
      const val = Number(lineQtyIn.value || 1);
      if (!name) {
        toast('Select or type a service/product name.', 'error');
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

      const dType = lineDiscTypeSel.value;
      let dVal = 0;
      if (dType === 'PERCENT') {
        const pct = Number(lineDiscValIn.value || 0);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
          toast('Discount % must be between 0 and 100.', 'error');
          return;
        }
        dVal = pct;
      } else if (dType === 'FLAT') {
        const flatPaise = parseRupeesToPaise(lineDiscValIn.value || '0');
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
        toast('Flat discount cannot exceed line gross value.', 'error');
        return;
      }

      items.push({
        serviceId: svcPicker.value ? Number(svcPicker.value) : null,
        serviceNameSnapshot: name,
        pricingTypeSnapshot: mode,
        qty,
        sqft,
        rate: ratePaise,
        grossAmount,
        discountType: dType,
        discountValue: dVal,
        discountAmount,
        amount,
      });
      svcPicker.value = '';
      activeLineMode = 'FIXED';
      lineNameIn.value = '';
      lineRateIn.value = '';
      lineQtyIn.value = '1';
      lineDiscTypeSel.value = 'NONE';
      syncLineQtyAndDiscUI();
      updateLinePreview();
      renderItemsAndTotals();
    },
  });

  [discountTypeSel, discountValIn, taxRateIn].forEach((n) =>
    n.addEventListener('input', () => {
      syncGstCheckboxLabel();
      renderItemsAndTotals();
    })
  );
  gstInclusiveCb.addEventListener('change', renderItemsAndTotals);
  renderItemsAndTotals();

  const saveInvBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: isEdit ? 'Save Invoice Changes' : 'Create Invoice',
  });

  saveInvBtn.addEventListener('click', async () => {
    const cId = Number(custSelect.value);
    if (!cId) {
      toast('Select or add a customer.', 'error');
      return;
    }
    if (items.length === 0) {
      toast('Add at least one service, treatment, or product.', 'error');
      return;
    }
    const { grossSubtotal, lineDiscountTotal, totals, discountType, discountValue, taxMode, taxRate } = getComputedTotals();
    if (discountType === 'FLAT' && discountValue > totals.subtotal) {
      toast('Flat discount cannot exceed subtotal.', 'error');
      return;
    }
    if (isEdit && totals.grandTotal < (existingInv.paidAmount || 0)) {
      toast('New total cannot be less than the amount already paid.', 'error');
      return;
    }

    const customer = customers.find((c) => c.id === cId);
    const vehicle = vehicles.find((v) => v.id === Number(vehSelect.value)) || null;

    const customerSnapshot = {
      name: customer?.name || '',
      phone: customer?.phone || '',
      address: customer?.address || '',
      gstNo: customer?.gstNo || '',
    };
    const vehicleSnapshot = vehicle
      ? { regNo: vehicle.regNo || '', make: vehicle.make || '', model: vehicle.model || '', segment: vehicle.segment || '' }
      : null;

    await withSubmitLock(saveInvBtn, async () => {
      try {
        const role = getRoleLabel().toUpperCase();
        if (isEdit) {
          const paidAmount = existingInv.paidAmount || 0;
          const balance = totals.grandTotal - paidAmount;
          const next = await db.update(
            'invoices',
            {
              ...existingInv,
              customerId: cId,
              vehicleId: vehicle?.id || null,
              invoiceDate: invDateIn.value,
              customerSnapshot,
              vehicleSnapshot,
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
          toast(`Invoice ${next.invoiceNo} updated.`, 'success');
          window.location.hash = `#/invoices/${next.id}`;
        } else {
          const fyCode = getFinancialYearCode(invDateIn.value);
          const now = new Date().toISOString();
          const created = await db.runTransaction(['invoices', 'jobs', 'settings', 'auditLog'], 'readwrite', async (tx, req) => {
            const invoiceNo = await db.nextDocNumberInTx(tx, 'invoice', fyCode);
            const payload = {
              invoiceNo,
              jobId: sourceJob?.id || null,
              customerId: cId,
              vehicleId: vehicle?.id || null,
              invoiceDate: invDateIn.value,
              customerSnapshot,
              vehicleSnapshot,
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
            tx.objectStore('auditLog').add({
              entity: 'invoices',
              entityId: id,
              action: 'CREATE',
              oldValue: null,
              newValue: { ...payload, id },
              by: role,
              at: now,
            });
            return { ...payload, id };
          });
          toast(`Invoice ${created.invoiceNo} created.`, 'success');
          window.location.hash = `#/invoices/${created.id}`;
        }
      } catch (err) {
        toast(`Could not save invoice: ${err.message}`, 'error');
      }
    });
  });

  container.appendChild(
    el('button', {
      type: 'button',
      className: 'detail-back',
      text: isEdit ? '← Back to Invoice' : '← Back to Invoices',
      onClick: () => {
        window.location.hash = isEdit ? `#/invoices/${existingInv.id}` : '#/invoices';
      },
    })
  );

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', text: isEdit ? `Edit Invoice · ${existingInv.invoiceNo}` : sourceJob ? `Create Invoice from ${sourceJob.jobNo}` : 'Create Invoice' }),
      ]),
      el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field' }, [
          el('div', { style: 'display: flex; justify-content: space-between; align-items: center;' }, [
            el('label', { className: 'form-label', text: 'Customer *' }),
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              text: '+ New Customer',
              onClick: () =>
                openCustomerModal({
                  showNextStepBtn: false,
                  onSaved: async (savedC, savedV) => {
                    if (!savedC) return;
                    customers = (await db.getAll('customers')).filter((c) => !c.isDeleted && c.isActive !== false);
                    vehicles = await db.getAll('vehicles');
                    selectedCustomerId = savedC.id;
                    selectedVehicleId = savedV?.id || 0;
                    syncCustomers();
                    syncVehicles();
                  },
                }),
            }),
          ]),
          custSelect,
        ]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Vehicle' }), vehSelect]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Invoice Date' }), invDateIn]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'GST Rate (%)' }), taxRateIn]),
        el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'GST Pricing Rule' }), gstInclusiveWrap]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Extra Invoice Discount' }), discountTypeSel]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Discount Value' }), discountValIn]),
      ]),
    ])
  );

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('h3', { className: 'section-title', text: 'Services / Treatments / Products' }),
      ]),
      el('div', { className: 'form-grid', style: 'margin-bottom: 14px;' }, [
        el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'Catalog Item' }), svcPicker]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Description *' }), lineNameIn]),
        el('div', { className: 'form-field' }, [lineQtyLabel, lineQtyIn]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Rate (₹) *' }), lineRateIn]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Discount Type' }), lineDiscTypeSel]),
        el('div', { className: 'form-field' }, [lineDiscValLabel, lineDiscValIn]),
        el('div', { className: 'form-field is-full', style: 'display: flex; flex-direction: row; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px;' }, [linePreview, addLineBtn]),
      ]),
      itemsArea,
      el('div', { style: 'display: flex; justify-content: flex-end; margin-top: 16px;' }, [totalsArea]),
      el('div', { style: 'display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px;' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          text: 'Cancel',
          onClick: () => {
            window.location.hash = isEdit ? `#/invoices/${existingInv.id}` : '#/invoices';
          },
        }),
        saveInvBtn,
      ]),
    ])
  );
}

export async function renderInvoiceDetail(container, invoiceId, query = {}) {
  clearNode(container);
  const [inv, payments, settings] = await Promise.all([
    db.get('invoices', invoiceId),
    db.queryByIndex('payments', 'invoiceId', invoiceId),
    db.get('settings', 1),
  ]);

  if (!inv) {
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

  function openPaymentModal(type = 'PAYMENT') {
    const isRefund = type === 'REFUND';
    const maxPaise = isRefund ? inv.paidAmount || 0 : inv.balance || 0;
    const modeSel = el('select', { className: 'form-select' }, [
      el('option', { value: 'CASH', text: 'Cash' }),
      el('option', { value: 'UPI', text: 'UPI' }),
    ]);
    const amtIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0.01',
      step: '0.01',
      value: paiseToInputString(maxPaise),
    });
    const refIn = el('input', { type: 'text', className: 'form-input mono', placeholder: 'UPI reference / UTR (optional)' });
    const reasonIn = el('input', { type: 'text', className: 'form-input', placeholder: 'Reason for refund' });
    const errEl = el('div', { className: 'field-error' });
    const refWrap = el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'UPI Reference (Optional)' }), refIn]);
    refWrap.hidden = true;
    modeSel.addEventListener('change', () => {
      refWrap.hidden = modeSel.value !== 'UPI';
    });

    const saveBtn = el('button', { type: 'button', className: `btn ${isRefund ? 'btn-danger' : 'btn-primary'}`, text: isRefund ? 'Record Refund' : 'Save Payment' });
    saveBtn.addEventListener('click', async () => {
      errEl.textContent = '';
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
      if (isRefund && !reasonIn.value.trim()) {
        errEl.textContent = 'Enter a reason for the refund.';
        return;
      }

      await withSubmitLock(saveBtn, async () => {
        try {
          const role = getRoleLabel().toUpperCase();
          const now = new Date().toISOString();
          await db.add(
            'payments',
            {
              invoiceId: inv.id,
              mode: modeSel.value,
              amount: amtPaise,
              upiRef: refIn.value.trim(),
              paidAt: now,
              type,
              reason: reasonIn.value.trim(),
              receivedBy: role,
            },
            role
          );
          const nextPaid = isRefund ? (inv.paidAmount || 0) - amtPaise : (inv.paidAmount || 0) + amtPaise;
          const nextBalance = (inv.grandTotal || 0) - nextPaid;
          await db.update(
            'invoices',
            {
              ...inv,
              paidAmount: nextPaid,
              balance: nextBalance,
              paymentStatus: getPaymentStatus({ grandTotal: inv.grandTotal, paidAmount: nextPaid }),
            },
            role,
            inv.updatedAt
          );
          closeModal(true);
          toast(isRefund ? 'Refund recorded.' : 'Payment recorded.', 'success');
          renderInvoiceDetail(container, invoiceId);
        } catch (err) {
          toast(`Could not save payment: ${err.message}`, 'error');
        }
      });
    });

    openModal({
      title: isRefund ? `Refund · ${inv.invoiceNo}` : `Record Payment · ${inv.invoiceNo}`,
      body: el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Mode' }), modeSel]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: `Amount (₹) — Max ${formatRupees(maxPaise)}` }), amtIn]),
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

  // Action bar (hidden when printing)
  container.appendChild(
    el('div', { className: 'no-print', style: 'display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px;' }, [
      el('button', {
        type: 'button',
        className: 'detail-back',
        style: 'margin-bottom: 0;',
        text: '← Back to Invoices',
        onClick: () => {
          window.location.hash = '#/invoices';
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
        inv.paymentStatus !== 'VOID' && inv.balance > 0
          ? el('button', { type: 'button', className: 'btn btn-primary btn-sm', text: 'Record Payment', onClick: () => openPaymentModal('PAYMENT') })
          : null,
        inv.paymentStatus !== 'VOID' && isAdmin() && inv.paidAmount > 0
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

  // Printable A4 Invoice
  const sheet = el('div', { className: `print-sheet surface-card ${inv.paymentStatus === 'VOID' ? 'is-void' : ''}` }, [
    inv.paymentStatus === 'VOID' ? el('div', { className: 'void-watermark', text: 'VOID' }) : null,
    el('div', { className: 'print-header' }, [
      el('div', {}, [
        el('div', { className: 'print-brand', text: settings?.businessName || '3M CAR CARE STUDIO AUNDH-BALEWADI' }),
        el('div', { className: 'muted-meta', text: settings?.address || '' }),
        el('div', { className: 'muted-meta mono', text: `${settings?.phone || ''}${settings?.gstNo ? ` · GSTIN: ${settings.gstNo}` : ''}` }),
      ]),
      el('div', { style: 'text-align: right;' }, [
        el('div', { className: 'print-doc-title', text: 'TAX INVOICE' }),
        el('div', { className: 'mono', style: 'font-weight: 700; font-size: 16px;', text: inv.invoiceNo }),
        el('div', { className: 'muted-meta', text: formatDateIST(inv.invoiceDate) }),
      ]),
    ]),
    el('div', { className: 'info-grid', style: 'margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-hairline);' }, [
      el('div', {}, [
        el('div', { className: 'info-item-label', text: 'Billed To' }),
        el('div', { className: 'info-item-value', style: 'font-weight: 700;', text: inv.customerSnapshot?.name || '—' }),
        el('div', { className: 'muted-meta mono', text: formatPhoneDisplay(inv.customerSnapshot?.phone) }),
        inv.customerSnapshot?.address ? el('div', { className: 'muted-meta', text: inv.customerSnapshot.address }) : null,
        inv.customerSnapshot?.gstNo ? el('div', { className: 'muted-meta mono', text: `GSTIN: ${inv.customerSnapshot.gstNo}` }) : null,
      ]),
      el('div', {}, [
        el('div', { className: 'info-item-label', text: 'Vehicle Details' }),
        el('div', {
          className: 'info-item-value',
          text: inv.vehicleSnapshot ? `${inv.vehicleSnapshot.make || ''} ${inv.vehicleSnapshot.model || ''}`.trim() || '—' : '—',
        }),
        inv.vehicleSnapshot?.regNo ? el('div', { className: 'muted-meta mono', text: inv.vehicleSnapshot.regNo }) : null,
      ]),
      el('div', {}, [
        el('div', { className: 'info-item-label', text: 'Payment Status' }),
        el('span', { className: `status-tag ${paymentBadgeClass(inv.paymentStatus)}`, text: inv.paymentStatus }),
      ]),
    ]),
    el('div', { className: 'table-wrap', style: 'margin-top: 20px;' }, [
      el('table', { className: 'data-table' }, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', { text: '#' }),
            el('th', { text: 'Service / Treatment / Product' }),
            el('th', { className: 'text-right', text: 'Qty / Sq. Ft.' }),
            el('th', { className: 'text-right', text: 'Rate' }),
            el('th', { className: 'text-right', text: 'Disc' }),
            el('th', { className: 'text-right', text: 'Amount' }),
          ]),
        ]),
        el(
          'tbody',
          {},
          (inv.itemsSnapshot || []).map((it, idx) =>
            el('tr', {}, [
              el('td', { className: 'tabular-nums', text: String(idx + 1) }),
              el('td', { style: 'font-weight: 500;', text: it.serviceNameSnapshot }),
              el('td', { className: 'text-right tabular-nums', text: it.pricingTypeSnapshot === 'PER_SQFT' ? `${it.sqft} sq ft` : String(it.qty || 1) }),
              el('td', { className: 'text-right tabular-nums', text: formatRupees(it.rate) }),
              el('td', {
                className: 'text-right tabular-nums muted-meta',
                text: it.discountAmount
                  ? it.discountType === 'PERCENT'
                    ? `${it.discountValue}% (-${formatRupees(it.discountAmount)})`
                    : `-${formatRupees(it.discountAmount)}`
                  : '—',
              }),
              el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatRupees(it.amount) }),
            ])
          )
        ),
      ]),
    ]),
    (() => {
      const grossSub =
        inv.grossSubtotal ??
        (inv.itemsSnapshot || []).reduce((s, it) => s + (it.grossAmount ?? it.amount ?? 0), 0);
      const lineDisc =
        inv.lineDiscountTotal ??
        (inv.itemsSnapshot || []).reduce((s, it) => s + (it.discountAmount || 0), 0);
      const invDisc = inv.discountAmount || 0;
      const afterDisc = Math.max(0, (inv.subtotal ?? 0) - invDisc);
      const hasAnyDisc = lineDisc > 0 || invDisc > 0;
      const computedTaxable =
        inv.taxableValue ??
        (inv.taxMode === 'INCLUSIVE'
          ? Math.round(afterDisc / (1 + Number(inv.taxRate || 0) / 100))
          : afterDisc);
      const footerLine =
        inv.taxMode === 'EXCLUSIVE'
          ? `GST @ ${inv.taxRate}% added extra on taxable value.`
          : inv.taxMode === 'NONE'
            ? 'No GST applied.'
            : settings?.footerText || 'The above mentioned price is inclusive of GST';

      return el('div', { style: 'display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 16px; margin-top: 18px;' }, [
        el('div', { className: 'muted-meta', style: 'max-width: 340px;' }, [
          settings?.upiId ? el('div', { className: 'mono', text: `UPI ID: ${settings.upiId}` }) : null,
          el('div', { style: 'margin-top: 8px;', text: footerLine }),
          el('div', { style: 'margin-top: 4px;', text: 'Thank you for choosing 3M Car Care Studio.' }),
        ]),
        el('div', { className: 'totals-box' }, [
          el('div', { className: 'totals-row' }, [
            el('span', { text: 'Gross Amount' }),
            el('span', { className: 'mono tabular-nums', text: formatRupees(lineDisc > 0 ? grossSub : inv.subtotal) }),
          ]),
          lineDisc > 0
            ? el('div', { className: 'totals-row' }, [
                el('span', { text: 'Line Discount' }),
                el('span', { className: 'mono tabular-nums', text: `-${formatRupees(lineDisc)}` }),
              ])
            : null,
          invDisc > 0
            ? el('div', { className: 'totals-row' }, [
                el('span', { text: 'Invoice Discount' }),
                el('span', { className: 'mono tabular-nums', text: `-${formatRupees(invDisc)}` }),
              ])
            : null,
          hasAnyDisc
            ? el('div', { className: 'totals-row' }, [
                el('span', { text: 'Discounted Amount' }),
                el('span', { className: 'mono tabular-nums', text: formatRupees(afterDisc) }),
              ])
            : null,
          inv.taxMode !== 'NONE'
            ? el('div', { className: 'totals-row' }, [
                el('span', { text: 'Taxable Value' }),
                el('span', { className: 'mono tabular-nums', text: formatRupees(computedTaxable) }),
              ])
            : null,
          inv.taxMode !== 'NONE'
            ? el('div', { className: 'totals-row' }, [
                el('span', { text: `GST @ ${inv.taxRate}% (${inv.taxMode === 'INCLUSIVE' ? 'included' : 'added'})` }),
                el('span', { className: 'mono tabular-nums', text: formatRupees(inv.taxAmount) }),
              ])
            : null,
          inv.roundOff !== 0
            ? el('div', { className: 'totals-row' }, [el('span', { text: 'Round-off' }), el('span', { className: 'mono tabular-nums', text: formatRupees(inv.roundOff) })])
            : null,
          el('div', { className: 'totals-row is-grand' }, [el('span', { text: 'Grand Total' }), el('span', { className: 'mono tabular-nums', text: formatRupees(inv.grandTotal) })]),
          el('div', { className: 'totals-row' }, [el('span', { text: 'Paid' }), el('span', { className: 'mono tabular-nums', text: formatRupees(inv.paidAmount) })]),
          el('div', { className: 'totals-row', style: 'font-weight: 700;' }, [el('span', { text: 'Balance Due' }), el('span', { className: 'mono tabular-nums', text: formatRupees(inv.balance) })]),
        ]),
      ]);
    })(),
    payments.length > 0
      ? el('div', { style: 'margin-top: 22px; padding-top: 14px; border-top: 1px solid var(--border-hairline);' }, [
          el('h4', { style: 'margin: 0 0 10px; font-size: 14px;', text: 'Payments Received' }),
          el('div', { className: 'table-wrap' }, [
            el('table', { className: 'data-table' }, [
              el('thead', {}, [
                el('tr', {}, [
                  el('th', { text: 'Date' }),
                  el('th', { text: 'Type' }),
                  el('th', { text: 'Mode' }),
                  el('th', { text: 'Reference / Reason' }),
                  el('th', { className: 'text-right', text: 'Amount' }),
                ]),
              ]),
              el(
                'tbody',
                {},
                payments.map((p) =>
                  el('tr', {}, [
                    el('td', { text: formatDateTimeIST(p.paidAt) }),
                    el('td', { text: p.type }),
                    el('td', { text: p.mode }),
                    el('td', { className: 'mono', text: p.upiRef || p.reason || '—' }),
                    el('td', {
                      className: 'text-right tabular-nums',
                      style: p.type === 'REFUND' ? 'color: var(--status-danger);' : '',
                      text: p.type === 'REFUND' ? `-${formatRupees(p.amount)}` : formatRupees(p.amount),
                    }),
                  ])
                )
              ),
            ]),
          ]),
        ])
      : null,
  ]);

  container.appendChild(sheet);

  if (query && query.print === '1') {
    setTimeout(() => window.print(), 250);
  }
}
