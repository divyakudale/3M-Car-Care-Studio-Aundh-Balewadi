// Services, Treatments & Products Master Catalog (Official 3M PDF Price List + Custom CRUD).
import * as db from './db.js';
import { getRoleLabel, isAdmin } from './auth.js';
import { PRICING_TYPES, SEGMENTS, SEGMENT_LABELS, isProductItem, validateServiceInput } from './models.js';
import { formatRupees, paiseToInputString } from './format.js';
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

const CATEGORIES = [
  'Interior',
  'Exterior',
  'Glass',
  'Anti-Rust',
  'Wash',
  'Combo',
  'Ceramic',
  'Graphene',
  'PPF',
  'Sunfilm',
  'Product',
  'Other',
];
let serviceFilter = { search: '', status: 'active', category: 'ALL' };

function formatServicePrice(svc) {
  if (svc.pricingType === 'FIXED') return formatRupees(svc.basePrice);
  if (svc.pricingType === 'PER_SQFT') return `${formatRupees(svc.basePrice)} / sq ft`;
  const seg = svc.segmentPrices || {};
  const vals = SEGMENTS.map((k) => Number(seg[k] || 0)).filter((v) => v > 0);
  if (vals.length === 0) return formatRupees(0);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  if (min === max) return formatRupees(min);
  return `${formatRupees(min)} – ${formatRupees(max)}`;
}

function formatSegmentBreakdown(svc) {
  if (svc.pricingType !== 'PER_SEGMENT') return '';
  const seg = svc.segmentPrices || {};
  return SEGMENTS.map((k) => `${SEGMENT_LABELS[k][0]}: ${formatRupees(seg[k] || 0, false).replace(/\.00$/, '')}`).join(' · ');
}

export function openServiceModal({ service = null, defaultKind = 'SERVICE', onSaved = null }) {
  const isEdit = Boolean(service);
  let activeKind = isEdit
    ? isProductItem(service) ? 'PRODUCT' : 'SERVICE'
    : defaultKind === 'PRODUCT' ? 'PRODUCT' : 'SERVICE';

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

  const nameIn = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: activeKind === 'PRODUCT' ? 'e.g. 3M Nomad Mats, Car Perfume' : 'e.g. PPF 100 Gloss, Ceramic Coating',
    value: service?.name || '',
  });

  const categorySelect = el(
    'select',
    { className: 'form-select' },
    CATEGORIES.map((c) => el('option', { value: c, text: c }))
  );
  categorySelect.value = service?.category || (activeKind === 'PRODUCT' ? 'Product' : 'Other');

  const pricingSelect = el(
    'select',
    { className: 'form-select' },
    PRICING_TYPES.map((p) =>
      el('option', {
        value: p,
        text: p === 'FIXED' ? 'Fixed Price' : p === 'PER_SQFT' ? 'Per Sq. Ft.' : 'Per Segment (S/M/L/XL)',
      })
    )
  );
  pricingSelect.value = service?.pricingType || (activeKind === 'PRODUCT' ? 'FIXED' : 'PER_SEGMENT');

  const basePriceIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: '0',
    step: '0.01',
    value: service ? paiseToInputString(service.basePrice || 0) : '0.00',
  });
  const basePriceLabel = el('label', { className: 'form-label', text: 'Price (₹)' });

  const segInputs = {};
  for (const seg of SEGMENTS) {
    segInputs[seg] = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '0',
      step: '0.01',
      value: service ? paiseToInputString(service.segmentPrices?.[seg] || 0) : '0.00',
    });
  }

  const fixedBox = el('div', { className: 'form-field is-full' }, [basePriceLabel, basePriceIn]);
  const segmentBox = el('div', { className: 'form-field is-full' }, [
    el(
      'div',
      { className: 'form-grid' },
      SEGMENTS.map((seg) =>
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: `${SEGMENT_LABELS[seg]} (₹)` }),
          segInputs[seg],
        ])
      )
    ),
  ]);

  const errorBox = el('div', { className: 'field-error' });

  function syncPricingFields() {
    const mode = pricingSelect.value;
    if (mode === 'PER_SEGMENT') {
      fixedBox.hidden = true;
      segmentBox.hidden = false;
    } else {
      fixedBox.hidden = false;
      segmentBox.hidden = true;
      basePriceLabel.textContent = mode === 'PER_SQFT' ? 'Price per Sq. Ft. (₹)' : 'Fixed Price (₹)';
    }
  }
  pricingSelect.addEventListener('change', syncPricingFields);
  syncPricingFields();

  function syncKindUI() {
    svcKindBtn.classList.toggle('is-active', activeKind === 'SERVICE');
    prodKindBtn.classList.toggle('is-active', activeKind === 'PRODUCT');
    nameIn.placeholder = activeKind === 'PRODUCT' ? 'e.g. 3M Nomad Mats, Car Perfume' : 'e.g. PPF 100 Gloss, Ceramic Coating';
    if (activeKind === 'PRODUCT') {
      if (!isEdit) {
        categorySelect.value = 'Product';
        pricingSelect.value = 'FIXED';
      }
      hintEl.textContent = 'Products are billed without a vehicle segment on invoices. For product-only sales, use the Products tab.';
    } else {
      if (!isEdit && categorySelect.value === 'Product') {
        categorySelect.value = 'Other';
        pricingSelect.value = 'PER_SEGMENT';
      }
      hintEl.textContent = 'Changing prices only affects new jobs and invoices.';
    }
    syncPricingFields();
  }
  const hintEl = el('div', { className: 'field-hint', text: 'Changing prices only affects new jobs and invoices.' });
  svcKindBtn.addEventListener('click', () => {
    activeKind = 'SERVICE';
    syncKindUI();
  });
  prodKindBtn.addEventListener('click', () => {
    activeKind = 'PRODUCT';
    syncKindUI();
  });
  syncKindUI();

  const saveBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: isEdit ? 'Save Changes' : 'Add Item',
  });

  saveBtn.addEventListener('click', async () => {
    errorBox.textContent = '';
    const check = validateServiceInput({
      name: nameIn.value,
      itemKind: activeKind,
      category: categorySelect.value,
      pricingType: pricingSelect.value,
      basePrice: basePriceIn.value,
      segmentPrices: {
        SMALL: segInputs.SMALL.value,
        MEDIUM: segInputs.MEDIUM.value,
        LARGE: segInputs.LARGE.value,
        XLARGE: segInputs.XLARGE.value,
      },
      isActive: service ? service.isActive : true,
    });

    if (!check.valid) {
      errorBox.textContent = Object.values(check.errors)[0];
      return;
    }

    await withSubmitLock(saveBtn, async () => {
      try {
        const all = await db.getAll('services');
        const duplicate = all.find(
          (s) =>
            s.name.toLowerCase() === check.data.name.toLowerCase() &&
            s.id !== (service?.id || null) &&
            !s.isDeleted
        );
        if (duplicate) {
          errorBox.textContent = `"${check.data.name}" already exists.`;
          return;
        }

        const role = getRoleLabel().toUpperCase();
        let saved;
        if (isEdit) {
          saved = await db.update('services', { ...service, ...check.data }, role, service.updatedAt);
          toast('Service/product updated. Existing jobs and invoices remain unchanged.', 'success');
        } else {
          saved = await db.add('services', { ...check.data, isDeleted: false }, role);
          toast('Service/product added.', 'success');
        }
        closeModal(true);
        if (onSaved) await onSaved(saved);
      } catch (err) {
        toast(`Could not save item: ${err.message}`, 'error');
      }
    });
  });

  openModal({
    title: isEdit ? `Edit · ${service.name}` : 'Add Service / Treatment / Product',
    body: el('div', { className: 'form-grid' }, [
      el('div', { className: 'form-field is-full' }, [
        el('div', { className: 'segmented', style: 'width: 100%; display: grid; grid-template-columns: 1fr 1fr;' }, [svcKindBtn, prodKindBtn]),
      ]),
      el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'Name *' }), nameIn]),
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Category' }), categorySelect]),
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Pricing Type' }), pricingSelect]),
      fixedBox,
      segmentBox,
      el('div', { className: 'form-field is-full' }, [
        hintEl,
        errorBox,
      ]),
    ]),
    footer: [
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: () => closeModal(false) }),
      saveBtn,
    ],
  });
}

export async function renderServices(container) {
  clearNode(container);
  const services = await db.getAll('services');

  const searchIn = el('input', {
    type: 'search',
    className: 'search-input',
    placeholder: 'Search services, treatments, or products...',
    value: serviceFilter.search,
  });

  const catSelect = el(
    'select',
    { className: 'form-select', style: 'width: auto; min-width: 140px;' },
    [
      el('option', { value: 'ALL', text: 'All Categories' }),
      ...CATEGORIES.map((c) => el('option', { value: c, text: c })),
    ]
  );
  catSelect.value = serviceFilter.category;

  const activeBtn = el('button', {
    type: 'button',
    className: `segmented-btn ${serviceFilter.status === 'active' ? 'is-active' : ''}`,
    text: 'Active',
  });
  const allBtn = el('button', {
    type: 'button',
    className: `segmented-btn ${serviceFilter.status === 'all' ? 'is-active' : ''}`,
    text: 'All',
  });

  const listWrap = el('div');

  function renderTable() {
    clearNode(listWrap);
    const q = serviceFilter.search.trim().toLowerCase();
    const rows = services
      .filter((s) => (serviceFilter.status === 'active' ? s.isActive !== false && !s.isDeleted : true))
      .filter((s) => (serviceFilter.category === 'ALL' ? true : s.category === serviceFilter.category))
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          (s.category || '').toLowerCase().includes(q) ||
          (s.itemKind || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name));

    if (rows.length === 0) {
      listWrap.appendChild(
        renderEmptyState({
          title: 'No services or products found',
          text: 'Try another category/search or add a new service, treatment, or product.',
          actionLabel: '+ Add Item',
          onAction: () => openServiceModal({ onSaved: () => renderServices(container) }),
        })
      );
      return;
    }

    listWrap.appendChild(
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Name' }),
              el('th', { className: 'hide-mobile', text: 'Category' }),
              el('th', { className: 'hide-mobile', text: 'Pricing' }),
              el('th', { className: 'text-right', text: 'Rate (₹)' }),
              el('th', { className: 'text-right', text: 'Actions' }),
            ]),
          ]),
          el(
            'tbody',
            {},
            rows.map((svc) =>
              el('tr', {}, [
                el('td', {}, [
                  el('div', { style: 'display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-weight: 600;' }, [
                    el('span', { text: svc.name }),
                    isProductItem(svc)
                      ? el('span', { className: 'status-tag status-inactive', style: 'font-size: 10.5px; padding: 1px 7px;', text: 'Product' })
                      : null,
                  ]),
                  svc.pricingType === 'PER_SEGMENT'
                    ? el('div', { className: 'muted-meta mono', text: formatSegmentBreakdown(svc) })
                    : null,
                ]),
                el('td', { className: 'hide-mobile', text: svc.category || 'Other' }),
                el('td', { className: 'hide-mobile', text: svc.pricingType === 'PER_SEGMENT' ? 'S / M / L / XL' : svc.pricingType }),
                el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatServicePrice(svc) }),
                el('td', {}, [
                  el('div', { className: 'row-actions' }, [
                    el('button', {
                      type: 'button',
                      className: 'btn btn-secondary btn-sm',
                      text: 'Edit',
                      onClick: () => openServiceModal({ service: svc, onSaved: () => renderServices(container) }),
                    }),
                    el('button', {
                      type: 'button',
                      className: 'btn btn-ghost btn-sm',
                      style: svc.isActive !== false ? 'color: var(--status-danger);' : '',
                      text: svc.isActive !== false ? 'Delete' : 'Restore',
                      onClick: async () => {
                        const deactivate = svc.isActive !== false;
                        const ok = await confirmDialog({
                          title: deactivate ? 'Delete / Deactivate Item?' : 'Restore Item?',
                          message: deactivate
                            ? `Remove "${svc.name}" from active choices? Existing jobs and invoices stay intact.`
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
                        toast(deactivate ? 'Item removed from active catalog.' : 'Item restored.', 'success');
                        renderServices(container);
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
    serviceFilter.search = searchIn.value;
    renderTable();
  });
  catSelect.addEventListener('change', () => {
    serviceFilter.category = catSelect.value;
    renderTable();
  });
  activeBtn.addEventListener('click', () => {
    serviceFilter.status = 'active';
    activeBtn.classList.add('is-active');
    allBtn.classList.remove('is-active');
    renderTable();
  });
  allBtn.addEventListener('click', () => {
    serviceFilter.status = 'all';
    allBtn.classList.add('is-active');
    activeBtn.classList.remove('is-active');
    renderTable();
  });

  container.appendChild(
    el('div', { className: 'toolbar' }, [
      el('div', { className: 'toolbar-group' }, [
        el('div', { className: 'search-input-wrap' }, [searchIn]),
        catSelect,
        el('div', { className: 'segmented' }, [activeBtn, allBtn]),
      ]),
      el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px;' }, [
        isAdmin()
          ? el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              text: 'Reload PDF Prices',
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Reload Official 3M PDF Price List?',
                  message: 'Restore all 49 official services and rates from the uploaded Price List PDF? Custom services and existing invoices are not affected.',
                  confirmLabel: 'Reload Prices',
                });
                if (!ok) return;
                const res = await db.syncOfficialPriceList({ overwriteExisting: true });
                toast(`Official price list synced (${res.added} added, ${res.updated} updated).`, 'success');
                renderServices(container);
              },
            })
          : null,
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: '+ Add Service / Product',
          onClick: () => openServiceModal({ onSaved: () => renderServices(container) }),
        }),
      ]),
    ])
  );
  container.appendChild(listWrap);
  renderTable();
}
