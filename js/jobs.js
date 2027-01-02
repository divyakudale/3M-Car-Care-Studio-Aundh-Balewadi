// Jobs Dashboard: Create, Edit, Delete, View, Print Job Card, Status Workflow (Spec §4.4, §4.5, §5, §8.5 + User Request).
import * as db from './db.js';
import { getRoleLabel, isAdmin } from './auth.js';
import {
  calculateLineItemTotals,
  canMoveJobStatus,
  formatSegmentLabel,
  getFinancialYearCode,
  isProductItem,
  normalizeSegment,
  parseRupeesToPaise,
  resolveServiceRate,
} from './models.js';
import { formatDateIST, formatPhoneDisplay, formatRupees, paiseToInputString, todayISODateIST } from './format.js';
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
import { openVehicleModal } from './vehicles.js';

let jobListState = { status: 'ALL', search: '' };

function statusTagClass(status) {
  if (status === 'COMPLETE') return 'status-active';
  if (status === 'WIP') return 'status-warn';
  if (status === 'CANCELLED') return 'status-danger';
  return 'status-inactive';
}

export async function deleteJobRecord(job, onDone = null) {
  const invoices = await db.queryByIndex('invoices', 'jobId', job.id);
  const activeInv = invoices.find((i) => !i.isDeleted && i.paymentStatus !== 'VOID');
  if (activeInv) {
    toast(`Delete/void invoice ${activeInv.invoiceNo} before deleting this job.`, 'error');
    return false;
  }

  const ok = await confirmDialog({
    title: `Delete Job ${job.jobNo}?`,
    message: `Mark ${job.jobNo} as deleted/cancelled and remove it from active jobs? Audit logs remain intact.`,
    confirmLabel: 'Delete Job',
    danger: true,
  });
  if (!ok) return false;

  try {
    await db.update(
      'jobs',
      {
        ...job,
        status: 'CANCELLED',
        cancelReason: job.cancelReason || 'Deleted by user',
        isDeleted: true,
        deletedAt: new Date().toISOString(),
      },
      getRoleLabel().toUpperCase(),
      job.updatedAt
    );
    toast(`Job ${job.jobNo} deleted.`, 'success');
    if (onDone) await onDone();
    return true;
  } catch (err) {
    toast(`Could not delete job: ${err.message}`, 'error');
    return false;
  }
}

export async function openJobItemModal({ job, vehicle, item = null, onSaved }) {
  const services = (await db.getAll('services')).filter((s) => !s.isDeleted && (s.isActive !== false || item?.serviceId === s.id));
  const isEdit = Boolean(item);
  const segment = normalizeSegment(vehicle?.segment || 'MEDIUM');
  let activeMode = item?.pricingTypeSnapshot || 'FIXED';
  const matchedInitSvc = item?.serviceId ? services.find((s) => s.id === item.serviceId) : null;
  let activeKind = isEdit
    ? (isProductItem(item) || isProductItem(matchedInitSvc) ? 'PRODUCT' : 'SERVICE')
    : 'SERVICE';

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

  const svcSelect = el('select', { className: 'form-select' });
  const customNameLabel = el('label', { className: 'form-label', text: 'Service / Treatment Name *' });
  const customNameIn = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'Service or treatment name',
    value: item?.serviceNameSnapshot || '',
  });

  function populateCatalogOptions(keepId = '') {
    clearNode(svcSelect);
    const filtered = services.filter((s) => (activeKind === 'PRODUCT' ? isProductItem(s) : !isProductItem(s)));
    svcSelect.appendChild(
      el('option', {
        value: '',
        text: activeKind === 'PRODUCT'
          ? '— Custom product / type manually —'
          : '— Custom service / type manually —',
      })
    );
    for (const s of filtered) {
      svcSelect.appendChild(
        el('option', { value: String(s.id), text: `${s.name}${s.category ? ` · ${s.category}` : ''}` })
      );
    }
    if (keepId && filtered.some((s) => String(s.id) === String(keepId))) {
      svcSelect.value = String(keepId);
    } else {
      svcSelect.value = '';
    }
  }
  populateCatalogOptions(item?.serviceId || '');

  const kindHint = el('div', { className: 'field-hint', text: '' });
  function syncKindUI({ resetSelection = false } = {}) {
    svcKindBtn.classList.toggle('is-active', activeKind === 'SERVICE');
    prodKindBtn.classList.toggle('is-active', activeKind === 'PRODUCT');
    if (activeKind === 'PRODUCT') {
      customNameLabel.textContent = 'Product Name *';
      customNameIn.placeholder = 'e.g. 3M Nomad Mats, Car Perfume';
      kindHint.textContent = 'Product — vehicle segment will NOT be printed on the invoice.';
    } else {
      customNameLabel.textContent = 'Service / Treatment Name *';
      customNameIn.placeholder = 'Service or treatment name';
      kindHint.textContent = `Rate auto-picks for ${formatSegmentLabel(segment)} segment when selected from catalog.`;
    }
    if (resetSelection) {
      populateCatalogOptions('');
      customNameIn.value = '';
      activeMode = 'FIXED';
      rateIn.value = '0.00';
      qtyIn.value = '1';
      errorEl.textContent = '';
    }
    updatePreview();
  }
  const qtyLabel = el('label', { className: 'form-label', text: activeMode === 'PER_SQFT' ? 'Area (Sq. Ft.) *' : 'Qty *' });
  const qtyIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: '0.01',
    step: activeMode === 'PER_SQFT' ? '0.01' : '1',
    value: activeMode === 'PER_SQFT' ? (item?.sqft ? String(item.sqft) : '') : String(item?.qty || 1),
    placeholder: activeMode === 'PER_SQFT' ? 'e.g. 40.5' : '1',
  });
  const rateIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: '0',
    step: '0.01',
    value: item ? paiseToInputString(item.rate) : '0.00',
  });
  const discTypeSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'NONE', text: 'No Discount' }),
    el('option', { value: 'PERCENT', text: 'Discount %' }),
    el('option', { value: 'FLAT', text: 'Discount Amount (₹)' }),
  ]);
  discTypeSel.value = item?.discountType || 'NONE';

  const discValIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: '0',
    step: '0.01',
    placeholder: '0',
    value:
      item?.discountType === 'FLAT'
        ? paiseToInputString(item.discountValue || 0)
        : String(item?.discountValue || ''),
  });

  const notesIn = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'Optional note (panel, coat, warranty)',
    value: item?.notes || '',
  });

  const previewGross = el('span', { className: 'mono tabular-nums', text: '₹0.00' });
  const previewDisc = el('span', { className: 'mono tabular-nums', text: '₹0.00' });
  const previewNet = el('span', { className: 'mono tabular-nums', text: '₹0.00' });
  const errorEl = el('div', { className: 'field-error' });

  function getLineCalc() {
    const ratePaise = parseRupeesToPaise(rateIn.value) ?? 0;
    const rawQty = Number(qtyIn.value || 0);
    const isSqft = activeMode === 'PER_SQFT';
    const qty = isSqft ? 1 : Math.max(0, rawQty);
    const sqft = isSqft ? Math.max(0, rawQty) : 0;
    const dType = discTypeSel.value;
    let dVal = 0;
    if (dType === 'PERCENT') dVal = Math.min(100, Math.max(0, Number(discValIn.value || 0)));
    if (dType === 'FLAT') dVal = parseRupeesToPaise(discValIn.value || '0') ?? 0;
    const calc = calculateLineItemTotals({
      pricingType: activeMode,
      ratePaise,
      qty,
      sqft,
      discountType: dType,
      discountValue: dVal,
    });
    return { calc, isSqft, qty, sqft, ratePaise, dType, dVal };
  }

  function updatePreview() {
    const isSqft = activeMode === 'PER_SQFT';
    qtyLabel.textContent = isSqft ? 'Area (Sq. Ft.) *' : 'Qty *';
    qtyIn.step = isSqft ? '0.01' : '1';
    qtyIn.placeholder = isSqft ? 'e.g. 40.5' : '1';
    discValIn.disabled = discTypeSel.value === 'NONE';
    if (discTypeSel.value === 'NONE') discValIn.value = '';
    const { calc } = getLineCalc();
    previewGross.textContent = formatRupees(calc.grossAmount);
    previewDisc.textContent = calc.discountAmount > 0 ? `-${formatRupees(calc.discountAmount)}` : '₹0.00';
    previewNet.textContent = formatRupees(calc.amount);
  }

  svcSelect.addEventListener('change', () => {
    const chosen = services.find((s) => String(s.id) === svcSelect.value);
    if (chosen) {
      customNameIn.value = chosen.name;
      activeMode = chosen.pricingType || 'FIXED';
      const rate = resolveServiceRate(chosen, segment);
      rateIn.value = paiseToInputString(rate);
      if (activeMode === 'PER_SQFT') {
        qtyIn.value = '';
      } else {
        qtyIn.value = '1';
      }
      if (activeKind !== 'PRODUCT' && chosen.pricingType === 'PER_SEGMENT' && rate === 0) {
        errorEl.textContent = `No rate saved for ${formatSegmentLabel(segment)}. Please enter a rate manually.`;
      } else {
        errorEl.textContent = '';
      }
    } else {
      activeMode = 'FIXED';
      qtyIn.value = '1';
    }
    updatePreview();
  });

  svcKindBtn.addEventListener('click', () => {
    if (activeKind === 'SERVICE') return;
    activeKind = 'SERVICE';
    syncKindUI({ resetSelection: !isEdit });
  });
  prodKindBtn.addEventListener('click', () => {
    if (activeKind === 'PRODUCT') return;
    activeKind = 'PRODUCT';
    syncKindUI({ resetSelection: !isEdit });
  });

  [qtyIn, rateIn, discTypeSel, discValIn].forEach((n) => n.addEventListener('input', updatePreview));
  discTypeSel.addEventListener('change', updatePreview);
  syncKindUI({ resetSelection: false });

  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary', text: isEdit ? 'Save Item' : 'Add to Job' });
  saveBtn.addEventListener('click', async () => {
    errorEl.textContent = '';
    const name = customNameIn.value.trim();
    const ratePaise = parseRupeesToPaise(rateIn.value);
    const rawQty = Number(qtyIn.value || 0);
    const isSqft = activeMode === 'PER_SQFT';
    const dType = discTypeSel.value;

    if (!name) {
      errorEl.textContent = 'Enter or select a service/treatment/product.';
      return;
    }
    if (ratePaise === null) {
      errorEl.textContent = 'Enter a valid rate (max 2 decimals).';
      return;
    }
    if (ratePaise === 0 && !isAdmin()) {
      errorEl.textContent = 'Only Admin can add a ₹0 free item.';
      return;
    }
    if (!Number.isFinite(rawQty) || rawQty <= 0) {
      errorEl.textContent = isSqft ? 'Enter an area greater than 0 sq. ft.' : 'Quantity must be greater than 0.';
      return;
    }

    const { calc, dVal } = getLineCalc();
    if (dType === 'PERCENT' && (Number(discValIn.value || 0) < 0 || Number(discValIn.value || 0) > 100)) {
      errorEl.textContent = 'Discount % must be between 0 and 100.';
      return;
    }
    if (dType === 'FLAT' && dVal > calc.grossAmount) {
      errorEl.textContent = 'Discount amount cannot exceed gross line value.';
      return;
    }

    const payload = {
      jobId: job.id,
      serviceId: svcSelect.value ? Number(svcSelect.value) : null,
      serviceNameSnapshot: name,
      itemKind: activeKind,
      pricingTypeSnapshot: activeMode,
      qty: isSqft ? 1 : Math.round(rawQty * 100) / 100,
      sqft: isSqft ? Math.round(rawQty * 100) / 100 : 0,
      rate: ratePaise,
      grossAmount: calc.grossAmount,
      discountType: dType,
      discountValue: dType === 'NONE' ? 0 : dVal,
      discountAmount: calc.discountAmount,
      amount: calc.amount,
      notes: notesIn.value.trim(),
    };

    await withSubmitLock(saveBtn, async () => {
      try {
        const role = getRoleLabel().toUpperCase();
        if (isEdit) {
          await db.update('jobItems', { ...item, ...payload }, role, item.updatedAt);
          toast('Line item updated.', 'success');
        } else {
          await db.add('jobItems', payload, role);
          toast(`${activeKind === 'PRODUCT' ? 'Product' : 'Service / treatment'} added to job.`, 'success');
        }
        closeModal(true);
        if (onSaved) await onSaved();
      } catch (err) {
        toast(`Could not save item: ${err.message}`, 'error');
      }
    });
  });

  openModal({
    title: isEdit ? 'Edit Job Item' : 'Add Service / Treatment / Product',
    body: el('div', { className: 'form-grid' }, [
      el('div', { className: 'form-field is-full' }, [
        el('div', { className: 'segmented', style: 'width: 100%; display: grid; grid-template-columns: 1fr 1fr;' }, [svcKindBtn, prodKindBtn]),
        kindHint,
      ]),
      el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'Select from Catalog' }), svcSelect]),
      el('div', { className: 'form-field is-full' }, [customNameLabel, customNameIn]),
      el('div', { className: 'form-field' }, [qtyLabel, qtyIn]),
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Rate (₹)' }), rateIn]),
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Discount Type' }), discTypeSel]),
      el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Discount (% or ₹)' }), discValIn]),
      el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'Notes' }), notesIn]),
      el('div', { className: 'form-field is-full totals-box', style: 'max-width: none;' }, [
        el('div', { className: 'totals-row' }, [el('span', { text: 'Gross Line Value (Qty × Rate)' }), previewGross]),
        el('div', { className: 'totals-row' }, [el('span', { text: 'Discount' }), previewDisc]),
        el('div', { className: 'totals-row is-grand' }, [el('span', { text: 'Line Amount After Discount' }), previewNet]),
      ]),
      el('div', { className: 'form-field is-full' }, [errorEl]),
    ]),
    footer: [
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: () => closeModal(false) }),
      saveBtn,
    ],
  });
}

export async function renderJobsList(container) {
  clearNode(container);
  const [jobs, customers, vehicles, jobItems, invoices] = await Promise.all([
    db.getAll('jobs'),
    db.getAll('customers'),
    db.getAll('vehicles'),
    db.getAll('jobItems'),
    db.getAll('invoices'),
  ]);

  const activeJobs = jobs.filter((j) => !j.isDeleted);
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const vehMap = new Map(vehicles.map((v) => [v.id, v]));
  const subtotalMap = new Map();
  for (const it of jobItems) {
    subtotalMap.set(it.jobId, (subtotalMap.get(it.jobId) || 0) + (it.amount || 0));
  }
  const activeInvByJob = new Map();
  for (const inv of invoices) {
    if (!inv.isDeleted && inv.paymentStatus !== 'VOID' && inv.jobId) activeInvByJob.set(inv.jobId, inv);
  }

  // Jobs Dashboard KPI strip
  container.appendChild(
    el('div', { className: 'kpi-strip' }, [
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Open Jobs' }),
        el('div', { className: 'kpi-value', text: String(activeJobs.filter((j) => j.status === 'OPEN').length) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Work in Progress' }),
        el('div', { className: 'kpi-value', text: String(activeJobs.filter((j) => j.status === 'WIP').length) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Completed' }),
        el('div', { className: 'kpi-value', text: String(activeJobs.filter((j) => j.status === 'COMPLETE').length) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Total Active Jobs' }),
        el('div', { className: 'kpi-value', text: String(activeJobs.length) }),
      ]),
    ])
  );

  const searchIn = el('input', {
    type: 'search',
    className: 'search-input',
    placeholder: 'Search job no., customer, phone, vehicle...',
    value: jobListState.search,
  });

  const tabs = ['ALL', 'OPEN', 'WIP', 'COMPLETE', 'CANCELLED'];
  const tabBtns = tabs.map((t) =>
    el('button', {
      type: 'button',
      className: `segmented-btn ${jobListState.status === t ? 'is-active' : ''}`,
      text: t === 'WIP' ? 'In Progress' : t === 'ALL' ? 'All' : t[0] + t.slice(1).toLowerCase(),
      onClick: () => {
        jobListState.status = t;
        tabBtns.forEach((b, i) => b.classList.toggle('is-active', tabs[i] === t));
        renderTable();
      },
    })
  );

  const listWrap = el('div');

  function renderTable() {
    clearNode(listWrap);
    const q = jobListState.search.trim().toLowerCase();
    const rows = activeJobs
      .filter((j) => (jobListState.status === 'ALL' ? true : j.status === jobListState.status))
      .filter((j) => {
        if (!q) return true;
        const c = custMap.get(j.customerId);
        const v = vehMap.get(j.vehicleId);
        return (
          (j.jobNo || '').toLowerCase().includes(q) ||
          (c?.name || '').toLowerCase().includes(q) ||
          (c?.phone || '').includes(q) ||
          (v?.regNo || '').toLowerCase().includes(q) ||
          `${v?.make || ''} ${v?.model || ''}`.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.id - a.id);

    if (rows.length === 0) {
      listWrap.appendChild(
        renderEmptyState({
          title: 'No jobs found',
          text: 'Create a job card to add services/treatments/products, track progress, print, and generate invoices.',
          actionLabel: '+ New Job',
          onAction: () => {
            window.location.hash = '#/jobs/new';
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
              el('th', { text: 'Job No.' }),
              el('th', { text: 'Customer & Vehicle' }),
              el('th', { className: 'hide-mobile', text: 'Date' }),
              el('th', { className: 'text-right', text: 'Subtotal' }),
              el('th', { text: 'Status' }),
              el('th', { className: 'text-right', text: 'Actions' }),
            ]),
          ]),
          el(
            'tbody',
            {},
            rows.map((j) => {
              const c = custMap.get(j.customerId);
              const v = vehMap.get(j.vehicleId);
              const subtotal = subtotalMap.get(j.id) || 0;
              const inv = activeInvByJob.get(j.id);

              return el('tr', {}, [
                el('td', {}, [
                  el('a', { href: `#/jobs/${j.id}`, className: 'mono', style: 'font-weight: 600;', text: j.jobNo }),
                  inv ? el('div', { className: 'muted-meta mono', text: inv.invoiceNo }) : null,
                ]),
                el('td', {}, [
                  el('div', { style: 'font-weight: 600;', text: c?.name || 'Customer' }),
                  el('div', {
                    className: 'muted-meta',
                    text: v ? `${v.make} ${v.model}${v.regNo ? ` · ${v.regNo}` : ''}` : 'No vehicle',
                  }),
                ]),
                el('td', { className: 'hide-mobile', text: formatDateIST(j.jobDate) }),
                el('td', { className: 'text-right tabular-nums', text: formatRupees(subtotal) }),
                el('td', {}, [el('span', { className: `status-tag ${statusTagClass(j.status)}`, text: j.status })]),
                el('td', {}, [
                  el('div', { className: 'row-actions' }, [
                    el('button', {
                      type: 'button',
                      className: 'btn btn-primary btn-sm',
                      text: '+ New Job',
                      title: `Create a new job for ${c?.name || 'this customer'}`,
                      onClick: () => {
                        const params = new URLSearchParams();
                        if (j.customerId) params.set('customerId', String(j.customerId));
                        if (j.vehicleId) params.set('vehicleId', String(j.vehicleId));
                        window.location.hash = `#/jobs/new?${params.toString()}`;
                      },
                    }),
                    el('button', {
                      type: 'button',
                      className: 'btn btn-secondary btn-sm',
                      text: 'View',
                      onClick: () => {
                        window.location.hash = `#/jobs/${j.id}`;
                      },
                    }),
                    el('button', {
                      type: 'button',
                      className: 'btn btn-ghost btn-sm hide-mobile',
                      text: 'Print',
                      onClick: () => {
                        window.location.hash = `#/jobs/${j.id}?print=1`;
                      },
                    }),
                    el('button', {
                      type: 'button',
                      className: 'btn btn-ghost btn-sm hide-mobile',
                      style: 'color: var(--status-danger);',
                      text: 'Delete',
                      onClick: () => deleteJobRecord(j, () => renderJobsList(container)),
                    }),
                  ]),
                ]),
              ]);
            })
          ),
        ]),
      ])
    );
  }

  searchIn.addEventListener('input', () => {
    jobListState.search = searchIn.value;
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
        text: '+ New Job',
        onClick: () => {
          window.location.hash = '#/jobs/new';
        },
      }),
    ])
  );
  container.appendChild(listWrap);
  renderTable();
}

export async function renderNewJobForm(container, query = {}) {
  clearNode(container);
  let [customers, vehicles] = await Promise.all([db.getAll('customers'), db.getAll('vehicles')]);
  customers = customers.filter((c) => !c.isDeleted && c.isActive !== false).sort((a, b) => a.name.localeCompare(b.name));

  let selectedCustomerId = Number(query.customerId) || (customers[0]?.id ?? 0);
  let selectedVehicleId = Number(query.vehicleId) || 0;

  const custSelect = el('select', { className: 'form-select' });
  const vehSelect = el('select', { className: 'form-select' });

  function syncCustomerOptions() {
    clearNode(custSelect);
    custSelect.appendChild(el('option', { value: '', text: 'Select customer...' }));
    for (const c of customers) {
      custSelect.appendChild(
        el('option', { value: String(c.id), text: c.phone ? `${c.name} (${c.phone})` : `${c.name} (Walk-in)` })
      );
    }
    custSelect.value = selectedCustomerId ? String(selectedCustomerId) : '';
  }

  function syncVehicleOptions() {
    clearNode(vehSelect);
    const list = vehicles.filter((v) => v.customerId === Number(custSelect.value) && v.isActive !== false);
    if (list.length === 0) {
      vehSelect.appendChild(el('option', { value: '', text: 'No vehicle — add one' }));
    } else {
      for (const v of list) {
        vehSelect.appendChild(
          el('option', { value: String(v.id), text: `${v.make} ${v.model}${v.regNo ? ` (${v.regNo})` : ''}` })
        );
      }
      if (selectedVehicleId && list.some((v) => v.id === selectedVehicleId)) {
        vehSelect.value = String(selectedVehicleId);
      } else {
        selectedVehicleId = list[0].id;
        vehSelect.value = String(selectedVehicleId);
      }
    }
  }

  custSelect.addEventListener('change', () => {
    selectedCustomerId = Number(custSelect.value) || 0;
    selectedVehicleId = 0;
    syncVehicleOptions();
  });
  vehSelect.addEventListener('change', () => {
    selectedVehicleId = Number(vehSelect.value) || 0;
  });

  syncCustomerOptions();
  syncVehicleOptions();

  const jobDateIn = el('input', { type: 'date', className: 'form-input', value: todayISODateIST() });
  const expectedIn = el('input', { type: 'date', className: 'form-input', value: todayISODateIST() });
  const remarksIn = el('textarea', { className: 'form-textarea', placeholder: 'Customer instructions, scratches, or special notes' });
  const errEl = el('div', { className: 'field-error' });

  const createBtn = el('button', { type: 'button', className: 'btn btn-primary', text: 'Create Job & Add Services →' });
  createBtn.addEventListener('click', async () => {
    errEl.textContent = '';
    const cId = Number(custSelect.value);
    const vId = Number(vehSelect.value);
    if (!cId) {
      errEl.textContent = 'Please select or add a customer.';
      return;
    }
    if (!vId) {
      errEl.textContent = 'Please select or add a vehicle for this customer.';
      return;
    }
    if (expectedIn.value && expectedIn.value < jobDateIn.value) {
      errEl.textContent = 'Expected delivery date must be on or after the job date.';
      return;
    }

    await withSubmitLock(createBtn, async () => {
      try {
        const fyCode = getFinancialYearCode(jobDateIn.value);
        const now = new Date().toISOString();
        const role = getRoleLabel().toUpperCase();
        const created = await db.runTransaction(['jobs', 'invoices', 'settings', 'auditLog'], 'readwrite', async (tx, req) => {
          const jobNo = await db.nextDocNumberInTx(tx, 'job', fyCode);
          const payload = {
            jobNo,
            customerId: cId,
            vehicleId: vId,
            status: 'OPEN',
            jobDate: jobDateIn.value,
            expectedDelivery: expectedIn.value || '',
            remarks: remarksIn.value.trim(),
            invoiceId: null,
            isDeleted: false,
            createdAt: now,
            updatedAt: now,
            createdBy: role,
          };
          const id = await req(tx.objectStore('jobs').add(payload));
          await req(tx.objectStore('auditLog').add({
            entity: 'jobs',
            entityId: id,
            action: 'CREATE',
            oldValue: null,
            newValue: { ...payload, id },
            by: role,
            at: now,
          }));
          return { ...payload, id };
        });
        toast(`Job ${created.jobNo} created. Add services below.`, 'success');
        window.location.hash = `#/jobs/${created.id}`;
      } catch (err) {
        toast(`Could not create job: ${err.message}`, 'error');
      }
    });
  });

  container.appendChild(
    el('button', {
      type: 'button',
      className: 'detail-back',
      text: '← Back to Jobs',
      onClick: () => {
        window.location.hash = '#/jobs';
      },
    })
  );

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header', style: 'flex-direction: column; align-items: flex-start; gap: 4px;' }, [
        el('h2', { className: 'section-title', text: 'Create New Job Card' }),
        el('p', { className: 'muted-meta', style: 'margin: 0;' }, [
          document.createTextNode('For treatments or treatments + products. For product-only sales, use the '),
          el('a', { href: '#/products', text: 'Products tab' }),
          document.createTextNode('.'),
        ]),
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
                    syncCustomerOptions();
                    syncVehicleOptions();
                  },
                }),
            }),
          ]),
          custSelect,
        ]),
        el('div', { className: 'form-field' }, [
          el('div', { style: 'display: flex; justify-content: space-between; align-items: center;' }, [
            el('label', { className: 'form-label', text: 'Vehicle *' }),
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              text: '+ New Vehicle',
              onClick: () => {
                const cId = Number(custSelect.value);
                if (!cId) {
                  toast('Select a customer first.', 'warning');
                  return;
                }
                openVehicleModal({
                  customerId: cId,
                  onSaved: async (savedV) => {
                    if (!savedV) return;
                    vehicles = await db.getAll('vehicles');
                    selectedVehicleId = savedV.id;
                    syncVehicleOptions();
                  },
                });
              },
            }),
          ]),
          vehSelect,
        ]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Job Date *' }), jobDateIn]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Expected Delivery' }), expectedIn]),
        el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'Remarks / Notes' }), remarksIn]),
        el('div', { className: 'form-field is-full' }, [errEl]),
      ]),
      el('div', { style: 'display: flex; justify-content: flex-end; gap: 10px; margin-top: 12px;' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          text: 'Cancel',
          onClick: () => {
            window.location.hash = '#/jobs';
          },
        }),
        createBtn,
      ]),
    ])
  );
}

export async function renderJobDetail(container, jobId, query = {}) {
  clearNode(container);
  const job = await db.get('jobs', jobId);
  if (!job) {
    container.appendChild(
      renderEmptyState({
        title: 'Job not found',
        text: 'This job record does not exist.',
        actionLabel: 'Back to Jobs',
        onAction: () => {
          window.location.hash = '#/jobs';
        },
      })
    );
    return;
  }

  const [customer, vehicle, items, invoices, settings] = await Promise.all([
    db.get('customers', job.customerId),
    db.get('vehicles', job.vehicleId),
    db.queryByIndex('jobItems', 'jobId', jobId),
    db.queryByIndex('invoices', 'jobId', jobId),
    db.get('settings', 1),
  ]);

  const activeInvoice = invoices.find((i) => !i.isDeleted && i.paymentStatus !== 'VOID') || null;
  const voidedInvoice = invoices.find((i) => i.isDeleted || i.paymentStatus === 'VOID') || null;
  const isRetiredByVoid = !activeInvoice && Boolean(voidedInvoice);
  const subtotal = items.reduce((s, it) => s + (it.amount || 0), 0);
  const editable = !isRetiredByVoid && (job.status === 'OPEN' || job.status === 'WIP');

  async function changeStatus(targetStatus) {
    const check = canMoveJobStatus(job.status, targetStatus, {
      itemCount: items.length,
      hasActiveInvoice: Boolean(activeInvoice),
      isAdmin: isAdmin(),
    });
    if (!check.allowed) {
      toast(check.reason, 'error');
      return;
    }
    if (targetStatus === 'COMPLETE' && subtotal === 0) {
      const ok = await confirmDialog({
        title: 'Complete job with ₹0 total?',
        message: 'This job currently totals ₹0.00. Mark it as Complete anyway?',
        confirmLabel: 'Mark Complete',
      });
      if (!ok) return;
    }
    const patch = {
      ...job,
      status: targetStatus,
      completedAt: targetStatus === 'COMPLETE' ? new Date().toISOString() : job.completedAt,
    };
    await db.update('jobs', patch, getRoleLabel().toUpperCase(), job.updatedAt);
    toast(`Job moved to ${targetStatus}.`, 'success');
    renderJobDetail(container, jobId);
  }

  function openEditJobMetaModal() {
    const dateIn = el('input', { type: 'date', className: 'form-input', value: job.jobDate || todayISODateIST() });
    const expIn = el('input', { type: 'date', className: 'form-input', value: job.expectedDelivery || '' });
    const remIn = el('textarea', { className: 'form-textarea', value: job.remarks || '' });
    const saveBtn = el('button', { type: 'button', className: 'btn btn-primary', text: 'Save Job' });
    saveBtn.addEventListener('click', async () => {
      if (expIn.value && expIn.value < dateIn.value) {
        toast('Expected delivery must be on or after job date.', 'error');
        return;
      }
      await withSubmitLock(saveBtn, async () => {
        await db.update(
          'jobs',
          { ...job, jobDate: dateIn.value, expectedDelivery: expIn.value, remarks: remIn.value.trim() },
          getRoleLabel().toUpperCase(),
          job.updatedAt
        );
        closeModal(true);
        toast('Job updated.', 'success');
        renderJobDetail(container, jobId);
      });
    });
    openModal({
      title: `Edit ${job.jobNo}`,
      body: el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Job Date' }), dateIn]),
        el('div', { className: 'form-field' }, [el('label', { className: 'form-label', text: 'Expected Delivery' }), expIn]),
        el('div', { className: 'form-field is-full' }, [el('label', { className: 'form-label', text: 'Remarks' }), remIn]),
      ]),
      footer: [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: () => closeModal(false) }),
        saveBtn,
      ],
    });
  }

  // Action bar (hidden in print)
  container.appendChild(
    el('div', { className: 'no-print', style: 'display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px;' }, [
      el('button', {
        type: 'button',
        className: 'detail-back',
        style: 'margin-bottom: 0;',
        text: '← Back to Jobs',
        onClick: () => {
          window.location.hash = '#/jobs';
        },
      }),
      el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px;' }, [
        editable ? el('button', { type: 'button', className: 'btn btn-secondary btn-sm', text: 'Edit Details', onClick: openEditJobMetaModal }) : null,
        el('button', { type: 'button', className: 'btn btn-secondary btn-sm', text: 'Print Job Card', onClick: () => window.print() }),
        job.status === 'OPEN' && !isRetiredByVoid
          ? el('button', { type: 'button', className: 'btn btn-secondary btn-sm', text: 'Start Work', onClick: () => changeStatus('WIP') })
          : null,
        (job.status === 'OPEN' || job.status === 'WIP') && !isRetiredByVoid
          ? el('button', { type: 'button', className: 'btn btn-primary btn-sm', text: 'Mark Complete', onClick: () => changeStatus('COMPLETE') })
          : null,
        activeInvoice
          ? el('button', {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              text: `Open ${activeInvoice.invoiceNo}`,
              onClick: () => {
                window.location.hash = `#/invoices/${activeInvoice.id}`;
              },
            })
          : isRetiredByVoid
            ? el('button', {
                type: 'button',
                className: 'btn btn-primary btn-sm',
                text: '+ New Job',
                onClick: () => {
                  window.location.hash = `#/jobs/new?customerId=${job.customerId}${job.vehicleId ? `&vehicleId=${job.vehicleId}` : ''}`;
                },
              })
            : el('button', {
                type: 'button',
                className: 'btn btn-primary btn-sm',
                text: 'Create Invoice →',
                onClick: () => {
                  window.location.hash = `#/invoices/new?jobId=${job.id}`;
                },
              }),
        isRetiredByVoid && voidedInvoice
          ? el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              text: `Voided ${voidedInvoice.invoiceNo}`,
              onClick: () => {
                window.location.hash = `#/invoices/${voidedInvoice.id}`;
              },
            })
          : null,
        job.status === 'COMPLETE' && isAdmin() && !activeInvoice && !isRetiredByVoid
          ? el('button', { type: 'button', className: 'btn btn-secondary btn-sm', text: 'Reopen', onClick: () => changeStatus('WIP') })
          : null,
        !activeInvoice && !job.isDeleted
          ? el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              text: 'Delete',
              onClick: async () => {
                const deleted = await deleteJobRecord(job);
                if (deleted) window.location.hash = '#/jobs';
              },
            })
          : null,
      ]),
    ])
  );

  if (isRetiredByVoid && voidedInvoice) {
    container.appendChild(
      el('div', { className: 'dup-alert-strip no-print' }, [
        el('span', { className: 'dup-alert-icon', 'aria-hidden': 'true', text: '!' }),
        el('div', {
          text: `Invoice ${voidedInvoice.invoiceNo} linked to this job was deleted/voided. Both invoice number ${voidedInvoice.invoiceNo} and job number ${job.jobNo} are permanently retired and cannot be reused. Click "+ New Job" to create a fresh job and invoice.`,
        }),
      ])
    );
  }

  // Printable Job Card surface
  const card = el('div', { className: 'print-sheet surface-card' }, [
    el('div', { className: 'print-header' }, [
      el('div', {}, [
        el('div', { className: 'print-brand', text: settings?.businessName || '3M CAR CARE STUDIO AUNDH-BALEWADI' }),
        el('div', { className: 'muted-meta', text: `${settings?.address || ''} · ${settings?.phone || ''}` }),
      ]),
      el('div', { style: 'text-align: right;' }, [
        el('div', { className: 'print-doc-title', text: 'JOB CARD' }),
        el('div', { className: 'mono', style: 'font-weight: 600;', text: job.jobNo }),
        el('span', { className: `status-tag ${statusTagClass(job.status)}`, text: job.status }),
      ]),
    ]),
    el('div', { className: 'info-grid', style: 'margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-hairline);' }, [
      el('div', {}, [
        el('div', { className: 'info-item-label', text: 'Customer' }),
        el('div', { className: 'info-item-value', text: customer?.name || '—' }),
        el('div', { className: 'muted-meta mono', text: formatPhoneDisplay(customer?.phone) }),
      ]),
      el('div', {}, [
        el('div', { className: 'info-item-label', text: 'Vehicle' }),
        el('div', { className: 'info-item-value', text: vehicle ? `${vehicle.make} ${vehicle.model}` : '—' }),
        el('div', { className: 'muted-meta mono', text: `${vehicle?.regNo || 'No plate'} · ${vehicle?.segment ? formatSegmentLabel(vehicle.segment) : ''}` }),
      ]),
      el('div', {}, [
        el('div', { className: 'info-item-label', text: 'Job Date' }),
        el('div', { className: 'info-item-value', text: formatDateIST(job.jobDate) }),
      ]),
      el('div', {}, [
        el('div', { className: 'info-item-label', text: 'Expected Delivery' }),
        el('div', { className: 'info-item-value', text: job.expectedDelivery ? formatDateIST(job.expectedDelivery) : '—' }),
      ]),
    ]),
    job.remarks
      ? el('div', { style: 'margin-top: 12px; font-size: 13px; color: var(--text-secondary);' }, [
          el('strong', { text: 'Remarks: ' }),
          job.remarks,
        ])
      : null,
    el('div', { className: 'section-header', style: 'margin-top: 22px;' }, [
      el('h3', { className: 'section-title', text: 'Services / Treatments / Products' }),
      editable
        ? el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm no-print',
            text: '+ Add Item',
            onClick: () => openJobItemModal({ job, vehicle, onSaved: () => renderJobDetail(container, jobId) }),
          })
        : null,
    ]),
    items.length === 0
      ? el('p', { className: 'muted-meta', style: 'margin: 0;', text: 'No services or products added yet. Click "+ Add Item" to begin.' })
      : el('div', { className: 'table-wrap' }, [
          el('table', { className: 'data-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: '#' }),
                el('th', { text: 'Description' }),
                el('th', { className: 'text-right', text: 'Qty / Sq. Ft.' }),
                el('th', { className: 'text-right', text: 'Rate' }),
                el('th', { className: 'text-right hide-mobile', text: 'Disc' }),
                el('th', { className: 'text-right', text: 'Amount' }),
                editable ? el('th', { className: 'text-right no-print', text: 'Actions' }) : null,
              ]),
            ]),
            el(
              'tbody',
              {},
              items.map((it, idx) =>
                el('tr', {}, [
                  el('td', { className: 'tabular-nums', text: String(idx + 1) }),
                  el('td', {}, [
                    el('div', { style: 'display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-weight: 600;' }, [
                      el('span', { text: it.serviceNameSnapshot }),
                      isProductItem(it)
                        ? el('span', { className: 'status-tag status-inactive', style: 'font-size: 10.5px; padding: 1px 7px;', text: 'Product' })
                        : null,
                    ]),
                    it.notes ? el('div', { className: 'muted-meta', text: it.notes }) : null,
                  ]),
                  el('td', {
                    className: 'text-right tabular-nums',
                    text: it.pricingTypeSnapshot === 'PER_SQFT' ? `${it.sqft} sq ft` : String(it.qty || 1),
                  }),
                  el('td', { className: 'text-right tabular-nums', text: formatRupees(it.rate) }),
                  el('td', {
                    className: 'text-right tabular-nums hide-mobile',
                    text: it.discountAmount > 0
                      ? it.discountType === 'PERCENT'
                        ? `${it.discountValue}%`
                        : formatRupees(it.discountAmount)
                      : '—',
                  }),
                  el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatRupees(it.amount) }),
                  editable
                    ? el('td', { className: 'no-print' }, [
                        el('div', { className: 'row-actions' }, [
                          el('button', {
                            type: 'button',
                            className: 'btn btn-ghost btn-sm',
                            text: 'Edit',
                            onClick: () => openJobItemModal({ job, vehicle, item: it, onSaved: () => renderJobDetail(container, jobId) }),
                          }),
                          el('button', {
                            type: 'button',
                            className: 'btn btn-ghost btn-sm',
                            style: 'color: var(--status-danger);',
                            text: 'Remove',
                            onClick: async () => {
                              const ok = await confirmDialog({
                                title: 'Remove item?',
                                message: `Remove "${it.serviceNameSnapshot}" from this job?`,
                                confirmLabel: 'Remove',
                                danger: true,
                              });
                              if (!ok) return;
                              await db.remove('jobItems', it.id, getRoleLabel().toUpperCase());
                              toast('Item removed.', 'success');
                              renderJobDetail(container, jobId);
                            },
                          }),
                        ]),
                      ])
                    : null,
                ])
              )
            ),
          ]),
        ]),
    el('div', { style: 'display: flex; justify-content: flex-end; margin-top: 16px;' }, [
      el('div', { className: 'totals-box' }, [
        el('div', { className: 'totals-row is-grand' }, [
          el('span', { text: 'Estimated Subtotal' }),
          el('span', { className: 'mono tabular-nums', text: formatRupees(subtotal) }),
        ]),
      ]),
    ]),
  ]);

  container.appendChild(card);

  if (query.print === '1') {
    window.setTimeout(() => window.print(), 250);
  }
}
