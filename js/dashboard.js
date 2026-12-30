// Main Dashboard: Live KPIs, Cash/UPI split, Active Jobs, Unpaid Invoices, Quick Actions (Spec §8.2).
import * as db from './db.js';
import { formatDateIST, formatRupees, todayISODateIST } from './format.js';
import { el, clearNode } from './ui.js';
import { openCustomerModal } from './customers.js';

let dashRange = 'MONTH';

function getStartDateForRange(range) {
  const today = todayISODateIST();
  if (range === 'TODAY') return today;
  if (range === 'WEEK') {
    const d = new Date(today + 'T00:00:00+05:30');
    d.setDate(d.getDate() - 6);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  }
  if (range === 'MONTH') {
    return `${today.slice(0, 7)}-01`;
  }
  return '0000-01-01';
}

function renderMiniBars(items, emptyText) {
  if (items.length === 0) {
    return el('p', { className: 'muted-meta', style: 'margin: 0;', text: emptyText });
  }
  const maxVal = Math.max(1, ...items.map((x) => x.value));
  return el(
    'div',
    { className: 'bar-list' },
    items.map((it) =>
      el('div', { className: 'bar-row' }, [
        el('div', { className: 'bar-label', text: it.label }),
        el('div', { className: 'bar-track' }, [
          el('div', {
            className: 'bar-fill',
            style: `width: ${Math.max(2, Math.round((it.value / maxVal) * 100))}%;`,
          }),
        ]),
        el('div', { className: 'bar-val mono tabular-nums', text: it.display }),
      ])
    )
  );
}

export async function renderDashboard(container) {
  clearNode(container);
  const [customers, vehicles, jobs, invoices, payments] = await Promise.all([
    db.getAll('customers'),
    db.getAll('vehicles'),
    db.getAll('jobs'),
    db.getAll('invoices'),
    db.getAll('payments'),
  ]);

  const startDate = getStartDateForRange(dashRange);
  const activeJobs = jobs.filter((j) => !j.isDeleted);
  const activeInvoices = invoices.filter((i) => i.paymentStatus !== 'VOID' && !i.isDeleted);
  const rangeInvoices = activeInvoices.filter((i) => (i.invoiceDate || '') >= startDate);
  const rangePayments = payments.filter((p) => (p.paidAt || '').slice(0, 10) >= startDate);

  const totalSales = rangeInvoices.reduce((s, i) => s + (i.grandTotal || 0), 0);
  const cashNet = rangePayments
    .filter((p) => p.mode === 'CASH')
    .reduce((s, p) => s + (p.type === 'REFUND' ? -p.amount : p.amount), 0);
  const upiNet = rangePayments
    .filter((p) => p.mode === 'UPI')
    .reduce((s, p) => s + (p.type === 'REFUND' ? -p.amount : p.amount), 0);
  const collected = cashNet + upiNet;
  const pendingAll = activeInvoices.reduce((s, i) => s + (i.balance || 0), 0);

  const openCount = activeJobs.filter((j) => j.status === 'OPEN').length;
  const wipCount = activeJobs.filter((j) => j.status === 'WIP').length;
  const doneCount = activeJobs.filter((j) => j.status === 'COMPLETE').length;

  // Quick workflow bar: Add Customer -> Add Service/Treatment/Products -> Create Invoice
  container.appendChild(
    el('div', { className: 'surface-card', style: 'margin-bottom: 18px;' }, [
      el('div', { className: 'section-header', style: 'margin-bottom: 0;' }, [
        el('div', {}, [
          el('h2', { className: 'section-title', text: '3M Car Care Studio, Aundh-Balewadi' }),
          el('div', { className: 'muted-meta', text: 'Add Customer · Add Service / Treatment / Products · Create Invoice' }),
        ]),
        el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px;' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            text: '+ Add Customer',
            onClick: () => openCustomerModal({ onSaved: () => renderDashboard(container) }),
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            text: '+ New Job',
            onClick: () => {
              window.location.hash = '#/jobs/new';
            },
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            text: '+ Create Invoice',
            onClick: () => {
              window.location.hash = '#/invoices/new';
            },
          }),
        ]),
      ]),
    ])
  );

  // Range switcher
  const ranges = [
    ['TODAY', 'Today'],
    ['WEEK', '7 Days'],
    ['MONTH', 'This Month'],
    ['ALL', 'All Time'],
  ];
  container.appendChild(
    el('div', { className: 'toolbar' }, [
      el('div', { className: 'segmented' },
        ranges.map(([code, label]) =>
          el('button', {
            type: 'button',
            className: `segmented-btn ${dashRange === code ? 'is-active' : ''}`,
            text: label,
            onClick: () => {
              dashRange = code;
              renderDashboard(container);
            },
          })
        )
      ),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        text: 'Open Reports →',
        onClick: () => {
          window.location.hash = '#/reports';
        },
      }),
    ])
  );

  // KPI strip
  container.appendChild(
    el('div', { className: 'kpi-strip' }, [
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Total Sales' }),
        el('div', { className: 'kpi-value', text: formatRupees(totalSales) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Collected (Cash / UPI)' }),
        el('div', { className: 'kpi-value', style: 'color: var(--status-success);', text: formatRupees(collected) }),
        el('div', { className: 'muted-meta mono', text: `Cash ${formatRupees(cashNet)} · UPI ${formatRupees(upiNet)}` }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Pending Balance' }),
        el('div', { className: 'kpi-value', style: pendingAll > 0 ? 'color: var(--status-danger);' : '', text: formatRupees(pendingAll) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Jobs (Open / WIP / Done)' }),
        el('div', { className: 'kpi-value', text: `${openCount} / ${wipCount} / ${doneCount}` }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Invoices' }),
        el('div', { className: 'kpi-value', text: String(rangeInvoices.length) }),
      ]),
    ])
  );

  // Top treatments & payment split
  const treatmentRevenue = new Map();
  for (const inv of rangeInvoices) {
    for (const it of inv.itemsSnapshot || []) {
      const k = it.serviceNameSnapshot || 'Item';
      treatmentRevenue.set(k, (treatmentRevenue.get(k) || 0) + (it.amount || 0));
    }
  }
  const topTreatments = Array.from(treatmentRevenue.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, value]) => ({ label, value, display: formatRupees(value) }));

  const paymentSplit =
    cashNet > 0 || upiNet > 0
      ? [
          { label: 'Cash', value: Math.max(0, cashNet), display: formatRupees(cashNet) },
          { label: 'UPI', value: Math.max(0, upiNet), display: formatRupees(upiNet) },
        ]
      : [];

  container.appendChild(
    el('div', { className: 'dash-grid' }, [
      el('div', { className: 'surface-card' }, [
        el('h3', { className: 'section-title', style: 'margin-bottom: 14px;', text: 'Top Services & Products' }),
        renderMiniBars(topTreatments, 'No sales recorded for this period.'),
      ]),
      el('div', { className: 'surface-card' }, [
        el('h3', { className: 'section-title', style: 'margin-bottom: 14px;', text: 'Payment Mode Split' }),
        renderMiniBars(paymentSplit, 'No payments collected in this period.'),
      ]),
    ])
  );

  // Active jobs & Unpaid invoices
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const vehMap = new Map(vehicles.map((v) => [v.id, v]));
  const wipJobs = activeJobs.filter((j) => j.status === 'OPEN' || j.status === 'WIP').slice(0, 6);
  const unpaidInvoices = activeInvoices
    .filter((i) => (i.balance || 0) > 0)
    .sort((a, b) => (a.invoiceDate || '').localeCompare(b.invoiceDate || ''))
    .slice(0, 6);

  container.appendChild(
    el('div', { className: 'dash-grid', style: 'margin-top: 18px;' }, [
      el('div', { className: 'surface-card' }, [
        el('div', { className: 'section-header' }, [
          el('h3', { className: 'section-title', text: 'Active Jobs' }),
          el('a', { href: '#/jobs', className: 'muted-meta', text: 'View all' }),
        ]),
        wipJobs.length === 0
          ? el('p', { className: 'muted-meta', style: 'margin: 0;', text: 'No open or in-progress jobs.' })
          : el('div', { className: 'table-wrap' }, [
              el('table', { className: 'data-table' }, [
                el(
                  'tbody',
                  {},
                  wipJobs.map((j) => {
                    const c = custMap.get(j.customerId);
                    const v = vehMap.get(j.vehicleId);
                    return el('tr', {}, [
                      el('td', {}, [
                        el('a', { href: `#/jobs/${j.id}`, className: 'mono', style: 'font-weight: 600;', text: j.jobNo }),
                        el('div', { className: 'muted-meta', text: `${c?.name || 'Customer'}${v ? ` · ${v.make} ${v.model}` : ''}` }),
                      ]),
                      el('td', { className: 'text-right' }, [
                        el('span', { className: `status-tag ${j.status === 'WIP' ? 'status-warn' : 'status-inactive'}`, text: j.status }),
                      ]),
                    ]);
                  })
                ),
              ]),
            ]),
      ]),
      el('div', { className: 'surface-card' }, [
        el('div', { className: 'section-header' }, [
          el('h3', { className: 'section-title', text: 'Unpaid Invoices' }),
          el('a', { href: '#/invoices', className: 'muted-meta', text: 'View all' }),
        ]),
        unpaidInvoices.length === 0
          ? el('p', { className: 'muted-meta', style: 'margin: 0;', text: 'All active invoices are paid.' })
          : el('div', { className: 'table-wrap' }, [
              el('table', { className: 'data-table' }, [
                el(
                  'tbody',
                  {},
                  unpaidInvoices.map((inv) =>
                    el('tr', {}, [
                      el('td', {}, [
                        el('a', { href: `#/invoices/${inv.id}`, className: 'mono', style: 'font-weight: 600;', text: inv.invoiceNo }),
                        el('div', { className: 'muted-meta', text: `${inv.customerSnapshot?.name || ''} · ${formatDateIST(inv.invoiceDate)}` }),
                      ]),
                      el('td', { className: 'text-right mono tabular-nums', style: 'color: var(--status-danger); font-weight: 600;', text: formatRupees(inv.balance) }),
                    ])
                  )
                ),
              ]),
            ]),
      ]),
    ])
  );
}
