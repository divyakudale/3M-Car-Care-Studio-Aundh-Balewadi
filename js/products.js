// Dedicated Products Tab: Product-only bills (no vehicle details) and Product catalog.
import * as db from './db.js';
import { getRoleLabel } from './auth.js';
import { SEGMENTS, isProductItem, isProductsOnlyInvoice } from './models.js';
import { formatDateIST, formatRupees } from './format.js';
import { el, clearNode, toast, confirmDialog, renderEmptyState } from './ui.js';
import { openServiceModal } from './services.js';
import {
  PDF_PATH,
  WHATSAPP_PATH,
  createSvgIcon,
  deleteInvoiceRecord,
  openInvoicePdfModal,
  openWhatsAppShareModal,
  paymentBadgeClass,
} from './invoices.js';

let prodView = 'bills'; // 'bills' | 'catalog'
let prodBillFilter = { status: 'ACTIVE', search: '' };
let prodCatalogFilter = { status: 'active', search: '' };

function formatProductRate(svc) {
  if (svc.pricingType === 'FIXED') return formatRupees(svc.basePrice);
  if (svc.pricingType === 'PER_SQFT') return `${formatRupees(svc.basePrice)} / sq ft`;
  const seg = svc.segmentPrices || {};
  const vals = SEGMENTS.map((k) => Number(seg[k] || 0)).filter((v) => v > 0);
  if (vals.length === 0) return formatRupees(0);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  return min === max ? formatRupees(min) : `${formatRupees(min)} – ${formatRupees(max)}`;
}

function enrichInvoiceItemKinds(inv, svcMap) {
  if (!Array.isArray(inv?.itemsSnapshot) || inv.itemsSnapshot.length === 0) return inv;
  let changed = false;
  const nextItems = inv.itemsSnapshot.map((it) => {
    const matched = it.serviceId ? svcMap.get(it.serviceId) : null;
    if (isProductItem(it) || isProductItem(matched)) {
      if (it.itemKind !== 'PRODUCT') changed = true;
      return { ...it, itemKind: 'PRODUCT' };
    }
    return it;
  });
  return changed ? { ...inv, itemsSnapshot: nextItems } : inv;
}

function summarizeProducts(inv) {
  const names = (inv.itemsSnapshot || [])
    .map((it) => String(it.serviceNameSnapshot || '').trim())
    .filter(Boolean);
  if (names.length === 0) return '—';
  if (names.length <= 2) return names.join(', ');
  return `${names.slice(0, 2).join(', ')} +${names.length - 2} more`;
}

export async function renderProducts(container) {
  clearNode(container);
  const [invoicesRaw, services, settings] = await Promise.all([
    db.getAll('invoices'),
    db.getAll('services'),
    db.get('settings', 1),
  ]);

  const svcMap = new Map(services.map((s) => [s.id, s]));
  const productBills = invoicesRaw
    .map((inv) => enrichInvoiceItemKinds(inv, svcMap))
    .filter((inv) => isProductsOnlyInvoice(inv));
  const productCatalog = services.filter((s) => isProductItem(s));

  const billsTabBtn = el('button', {
    type: 'button',
    className: `segmented-btn ${prodView === 'bills' ? 'is-active' : ''}`,
    text: 'Product Bills',
  });
  const catalogTabBtn = el('button', {
    type: 'button',
    className: `segmented-btn ${prodView === 'catalog' ? 'is-active' : ''}`,
    text: 'Product Catalog',
  });

  const viewHeader = el('div', { className: 'toolbar', style: 'margin-bottom: 14px;' }, [
    el('div', { className: 'toolbar-group' }, [
      el('div', { className: 'segmented' }, [billsTabBtn, catalogTabBtn]),
      el('span', {
        className: 'muted-meta',
        text: 'Use Products for product-only sales (no vehicle details). Use Jobs for treatments or treatment + products.',
      }),
    ]),
    el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px;' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: '+ Add Product',
        onClick: () =>
          openServiceModal({
            defaultKind: 'PRODUCT',
            onSaved: () => renderProducts(container),
          }),
      }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: '+ New Product Bill',
        onClick: () => {
          window.location.hash = '#/products/new';
        },
      }),
    ]),
  ]);

  const contentWrap = el('div');

  function renderBillsView() {
    clearNode(contentWrap);
    const activeBills = productBills.filter((i) => i.paymentStatus !== 'VOID' && !i.isDeleted);
    const totalSales = activeBills.reduce((s, i) => s + (i.grandTotal || 0), 0);
    const totalCollected = activeBills.reduce((s, i) => s + (i.paidAmount || 0), 0);
    const totalBalance = activeBills.reduce((s, i) => s + (i.balance || 0), 0);

    contentWrap.appendChild(
      el('div', { className: 'kpi-strip' }, [
        el('div', { className: 'kpi-box' }, [
          el('div', { className: 'kpi-label', text: 'Product Sales' }),
          el('div', { className: 'kpi-value', text: formatRupees(totalSales) }),
        ]),
        el('div', { className: 'kpi-box' }, [
          el('div', { className: 'kpi-label', text: 'Collected' }),
          el('div', { className: 'kpi-value', style: 'color: var(--status-success);', text: formatRupees(totalCollected) }),
        ]),
        el('div', { className: 'kpi-box' }, [
          el('div', { className: 'kpi-label', text: 'Balance Due' }),
          el('div', {
            className: 'kpi-value',
            style: totalBalance > 0 ? 'color: var(--status-danger);' : '',
            text: formatRupees(totalBalance),
          }),
        ]),
        el('div', { className: 'kpi-box' }, [
          el('div', { className: 'kpi-label', text: 'Product Bills' }),
          el('div', { className: 'kpi-value', text: String(activeBills.length) }),
        ]),
      ])
    );

    const searchIn = el('input', {
      type: 'search',
      className: 'search-input',
      placeholder: 'Search bill no., customer, phone, product...',
      value: prodBillFilter.search,
    });
    const tabs = ['ACTIVE', 'UNPAID', 'PARTIAL', 'PAID', 'VOID'];
    const tabBtns = tabs.map((t) =>
      el('button', {
        type: 'button',
        className: `segmented-btn ${prodBillFilter.status === t ? 'is-active' : ''}`,
        text: t === 'ACTIVE' ? 'Active' : t[0] + t.slice(1).toLowerCase(),
        onClick: () => {
          prodBillFilter.status = t;
          tabBtns.forEach((b, idx) => b.classList.toggle('is-active', tabs[idx] === t));
          renderBillTable();
        },
      })
    );
    const listWrap = el('div');

    function renderBillTable() {
      clearNode(listWrap);
      const q = prodBillFilter.search.trim().toLowerCase();
      const rows = productBills
        .filter((i) => {
          if (prodBillFilter.status === 'ACTIVE') return i.paymentStatus !== 'VOID' && !i.isDeleted;
          if (prodBillFilter.status === 'VOID') return i.paymentStatus === 'VOID' || i.isDeleted;
          return i.paymentStatus === prodBillFilter.status && !i.isDeleted;
        })
        .filter((i) => {
          if (!q) return true;
          const itemsText = (i.itemsSnapshot || [])
            .map((it) => it.serviceNameSnapshot || '')
            .join(' ')
            .toLowerCase();
          return (
            (i.invoiceNo || '').toLowerCase().includes(q) ||
            (i.customerSnapshot?.name || '').toLowerCase().includes(q) ||
            (i.customerSnapshot?.phone || '').includes(q) ||
            itemsText.includes(q)
          );
        })
        .sort((a, b) => b.id - a.id);

      if (rows.length === 0) {
        listWrap.appendChild(
          renderEmptyState({
            title: 'No product bills yet',
            text: 'Create a product-only bill without vehicle details or vehicle segments.',
            actionLabel: '+ New Product Bill',
            onAction: () => {
              window.location.hash = '#/products/new';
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
                el('th', { text: 'Customer' }),
                el('th', { className: 'hide-mobile', text: 'Products' }),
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
                    el('a', { href: `#/invoices/${inv.id}?from=products`, text: inv.invoiceNo }),
                  ]),
                  el('td', {}, [
                    el('div', { style: 'font-weight: 600;', text: inv.customerSnapshot?.name || 'Customer' }),
                    inv.customerSnapshot?.phone
                      ? el('div', { className: 'muted-meta mono', text: inv.customerSnapshot.phone })
                      : null,
                  ]),
                  el('td', { className: 'hide-mobile muted-meta', text: summarizeProducts(inv) }),
                  el('td', { className: 'hide-mobile', text: formatDateIST(inv.invoiceDate) }),
                  el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatRupees(inv.grandTotal) }),
                  el('td', {
                    className: 'text-right tabular-nums hide-mobile',
                    style: inv.balance > 0 && inv.paymentStatus !== 'VOID' ? 'color: var(--status-danger);' : '',
                    text: formatRupees(inv.balance),
                  }),
                  el('td', {}, [
                    el('span', { className: `status-tag ${paymentBadgeClass(inv.paymentStatus)}`, text: inv.paymentStatus }),
                  ]),
                  el('td', {}, [
                    el('div', { className: 'row-actions' }, [
                      el('button', {
                        type: 'button',
                        className: 'btn btn-secondary btn-sm',
                        text: 'View',
                        onClick: () => {
                          window.location.hash = `#/invoices/${inv.id}?from=products`;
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
                            onClick: () => deleteInvoiceRecord(inv, () => renderProducts(container)),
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
      prodBillFilter.search = searchIn.value;
      renderBillTable();
    });

    contentWrap.appendChild(
      el('div', { className: 'toolbar' }, [
        el('div', { className: 'toolbar-group' }, [
          el('div', { className: 'search-input-wrap' }, [searchIn]),
          el('div', { className: 'segmented', style: 'overflow-x: auto;' }, tabBtns),
        ]),
      ])
    );
    contentWrap.appendChild(listWrap);
    renderBillTable();
  }

  function renderCatalogView() {
    clearNode(contentWrap);
    const searchIn = el('input', {
      type: 'search',
      className: 'search-input',
      placeholder: 'Search products...',
      value: prodCatalogFilter.search,
    });
    const activeBtn = el('button', {
      type: 'button',
      className: `segmented-btn ${prodCatalogFilter.status === 'active' ? 'is-active' : ''}`,
      text: 'Active',
    });
    const allBtn = el('button', {
      type: 'button',
      className: `segmented-btn ${prodCatalogFilter.status === 'all' ? 'is-active' : ''}`,
      text: 'All',
    });
    const listWrap = el('div');

    function renderCatalogTable() {
      clearNode(listWrap);
      const q = prodCatalogFilter.search.trim().toLowerCase();
      const rows = productCatalog
        .filter((s) => (prodCatalogFilter.status === 'active' ? s.isActive !== false && !s.isDeleted : true))
        .filter((s) => {
          if (!q) return true;
          return (s.name || '').toLowerCase().includes(q) || (s.category || '').toLowerCase().includes(q);
        })
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

      if (rows.length === 0) {
        listWrap.appendChild(
          renderEmptyState({
            title: 'No products in catalog',
            text: 'Add retail products like mats, perfumes, wipes, or accessories here.',
            actionLabel: '+ Add Product',
            onAction: () =>
              openServiceModal({
                defaultKind: 'PRODUCT',
                onSaved: () => renderProducts(container),
              }),
          })
        );
        return;
      }

      listWrap.appendChild(
        el('div', { className: 'table-wrap' }, [
          el('table', { className: 'data-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: 'Product Name' }),
                el('th', { className: 'hide-mobile', text: 'Pricing' }),
                el('th', { className: 'text-right', text: 'Rate (₹)' }),
                el('th', { className: 'hide-mobile', text: 'Status' }),
                el('th', { className: 'text-right', text: 'Actions' }),
              ]),
            ]),
            el(
              'tbody',
              {},
              rows.map((svc) =>
                el('tr', {}, [
                  el('td', { style: 'font-weight: 600;', text: svc.name }),
                  el('td', {
                    className: 'hide-mobile',
                    text: svc.pricingType === 'FIXED' ? 'Fixed' : svc.pricingType === 'PER_SQFT' ? 'Per Sq. Ft.' : 'Per Segment',
                  }),
                  el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatProductRate(svc) }),
                  el('td', { className: 'hide-mobile' }, [
                    el('span', {
                      className: `status-tag ${svc.isActive !== false && !svc.isDeleted ? 'status-active' : 'status-inactive'}`,
                      text: svc.isActive !== false && !svc.isDeleted ? 'ACTIVE' : 'INACTIVE',
                    }),
                  ]),
                  el('td', {}, [
                    el('div', { className: 'row-actions' }, [
                      el('button', {
                        type: 'button',
                        className: 'btn btn-secondary btn-sm',
                        text: 'Edit',
                        onClick: () =>
                          openServiceModal({
                            service: svc,
                            defaultKind: 'PRODUCT',
                            onSaved: () => renderProducts(container),
                          }),
                      }),
                      el('button', {
                        type: 'button',
                        className: 'btn btn-ghost btn-sm',
                        style: svc.isActive !== false ? 'color: var(--status-danger);' : '',
                        text: svc.isActive !== false ? 'Delete' : 'Restore',
                        onClick: async () => {
                          const deactivate = svc.isActive !== false;
                          const ok = await confirmDialog({
                            title: deactivate ? 'Delete / Deactivate Product?' : 'Restore Product?',
                            message: deactivate
                              ? `Remove "${svc.name}" from active product choices? Existing bills stay intact.`
                              : `Make "${svc.name}" active again?`,
                            confirmLabel: deactivate ? 'Delete' : 'Restore',
                            danger: deactivate,
                          });
                          if (!ok) return;
                          await db.update(
                            'services',
                            { ...svc, isActive: !deactivate, isDeleted: deactivate },
                            getRoleLabel().toUpperCase(),
                            svc.updatedAt
                          );
                          toast(deactivate ? 'Product removed from active catalog.' : 'Product restored.', 'success');
                          renderProducts(container);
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

    searchIn.addEventListener('input', () => {
      prodCatalogFilter.search = searchIn.value;
      renderCatalogTable();
    });
    activeBtn.addEventListener('click', () => {
      prodCatalogFilter.status = 'active';
      activeBtn.classList.add('is-active');
      allBtn.classList.remove('is-active');
      renderCatalogTable();
    });
    allBtn.addEventListener('click', () => {
      prodCatalogFilter.status = 'all';
      allBtn.classList.add('is-active');
      activeBtn.classList.remove('is-active');
      renderCatalogTable();
    });

    contentWrap.appendChild(
      el('div', { className: 'toolbar' }, [
        el('div', { className: 'toolbar-group' }, [
          el('div', { className: 'search-input-wrap' }, [searchIn]),
          el('div', { className: 'segmented' }, [activeBtn, allBtn]),
        ]),
      ])
    );
    contentWrap.appendChild(listWrap);
    renderCatalogTable();
  }

  function switchView(next) {
    prodView = next;
    billsTabBtn.classList.toggle('is-active', prodView === 'bills');
    catalogTabBtn.classList.toggle('is-active', prodView === 'catalog');
    if (prodView === 'bills') renderBillsView();
    else renderCatalogView();
  }

  billsTabBtn.addEventListener('click', () => switchView('bills'));
  catalogTabBtn.addEventListener('click', () => switchView('catalog'));

  container.appendChild(viewHeader);
  container.appendChild(contentWrap);
  switchView(prodView);
}
