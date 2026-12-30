// Reports Dashboard: Sales, Treatment/Product, Customer, Payment Mode, Outstanding Aging, Void/Cancelled + Excel-safe CSV export (Spec §10).
import * as db from './db.js';
import { isAdmin } from './auth.js';
import { formatDateIST, formatRupees, todayISODateIST } from './format.js';
import { el, clearNode, toast } from './ui.js';

let reportState = {
  tab: 'SALES',
  from: `${todayISODateIST().slice(0, 7)}-01`,
  to: todayISODateIST(),
};

function csvEscape(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadCsv(filename, headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const r of rows) {
    lines.push(r.map(csvEscape).join(','));
  }
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast(`Exported ${filename}`, 'success');
}

function rupeesNumber(paise) {
  return (Number(paise || 0) / 100).toFixed(2);
}

function daysBetween(isoDate) {
  const d = new Date(isoDate + 'T00:00:00+05:30');
  const now = new Date(todayISODateIST() + 'T00:00:00+05:30');
  return Math.max(0, Math.floor((now - d) / (1000 * 60 * 60 * 24)));
}

export async function renderReports(container) {
  clearNode(container);
  const [invoices, jobs, payments, customers] = await Promise.all([
    db.getAll('invoices'),
    db.getAll('jobs'),
    db.getAll('payments'),
    db.getAll('customers'),
  ]);

  const fromIn = el('input', { type: 'date', className: 'form-input', value: reportState.from });
  const toIn = el('input', { type: 'date', className: 'form-input', value: reportState.to });

  const tabs = [
    ['SALES', 'Sales'],
    ['TREATMENTS', 'Services / Products'],
    ['CUSTOMERS', 'Customers'],
    ['PAYMENTS', 'Cash / UPI'],
    ['OUTSTANDING', 'Outstanding'],
    ['JOBS', 'Job Status'],
    ...(isAdmin() ? [['VOIDED', 'Void / Deleted']] : []),
  ];

  let currentExport = { headers: [], rows: [], name: 'Report' };
  const bodyWrap = el('div');

  const exportBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    text: 'Export Excel (CSV)',
    onClick: () => {
      if (currentExport.rows.length === 0) {
        toast('No data to export for this period.', 'warning');
        return;
      }
      downloadCsv(
        `${currentExport.name}_${reportState.from}_${reportState.to}.csv`,
        currentExport.headers,
        currentExport.rows
      );
    },
  });

  function inRange(dateStr) {
    const d = (dateStr || '').slice(0, 10);
    return (!reportState.from || d >= reportState.from) && (!reportState.to || d <= reportState.to);
  }

  function renderActiveReport() {
    clearNode(bodyWrap);
    const activeInvs = invoices.filter((i) => i.paymentStatus !== 'VOID' && !i.isDeleted && inRange(i.invoiceDate));
    const rangeJobs = jobs.filter((j) => !j.isDeleted && inRange(j.jobDate));
    const rangePayments = payments.filter((p) => inRange(p.paidAt));

    const totalSales = activeInvs.reduce((s, i) => s + (i.grandTotal || 0), 0);
    const totalCollected = rangePayments.reduce((s, p) => s + (p.type === 'REFUND' ? -p.amount : p.amount), 0);
    const totalPending = invoices
      .filter((i) => i.paymentStatus !== 'VOID' && !i.isDeleted)
      .reduce((s, i) => s + (i.balance || 0), 0);

    bodyWrap.appendChild(
      el('div', { className: 'kpi-strip' }, [
        el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Sales in Range' }), el('div', { className: 'kpi-value', text: formatRupees(totalSales) })]),
        el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Collected in Range' }), el('div', { className: 'kpi-value', style: 'color: var(--status-success);', text: formatRupees(totalCollected) })]),
        el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Total Outstanding' }), el('div', { className: 'kpi-value', style: totalPending > 0 ? 'color: var(--status-danger);' : '', text: formatRupees(totalPending) })]),
        el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Invoices / Jobs' }), el('div', { className: 'kpi-value', text: `${activeInvs.length} / ${rangeJobs.length}` })]),
      ])
    );

    if (reportState.tab === 'SALES') {
      currentExport = {
        name: 'SalesReport',
        headers: ['Invoice No', 'Date', 'Customer', 'GSTIN', 'Vehicle', 'Discount', 'GST', 'Total', 'Paid', 'Balance', 'Status'],
        rows: activeInvs.map((i) => [
          i.invoiceNo,
          i.invoiceDate,
          i.customerSnapshot?.name || '',
          i.customerSnapshot?.gstNo || '',
          i.vehicleSnapshot?.regNo || `${i.vehicleSnapshot?.make || ''} ${i.vehicleSnapshot?.model || ''}`.trim(),
          rupeesNumber(i.discountAmount),
          rupeesNumber(i.taxAmount),
          rupeesNumber(i.grandTotal),
          rupeesNumber(i.paidAmount),
          rupeesNumber(i.balance),
          i.paymentStatus,
        ]),
      };
      if (activeInvs.length === 0) {
        bodyWrap.appendChild(el('div', { className: 'surface-card muted-meta', text: 'No sales invoices for this period.' }));
        return;
      }
      bodyWrap.appendChild(
        el('div', { className: 'table-wrap' }, [
          el('table', { className: 'data-table' }, [
            el('thead', {}, [el('tr', {}, [
              el('th', { text: 'Invoice No.' }),
              el('th', { text: 'Date' }),
              el('th', { text: 'Customer' }),
              el('th', { className: 'text-right hide-mobile', text: 'Discount' }),
              el('th', { className: 'text-right hide-mobile', text: 'GST' }),
              el('th', { className: 'text-right', text: 'Total' }),
              el('th', { className: 'text-right', text: 'Balance' }),
            ])]),
            el('tbody', {}, activeInvs.map((i) => el('tr', {}, [
              el('td', { className: 'mono', text: i.invoiceNo }),
              el('td', { text: formatDateIST(i.invoiceDate) }),
              el('td', { text: i.customerSnapshot?.name || '' }),
              el('td', { className: 'text-right tabular-nums hide-mobile', text: formatRupees(i.discountAmount) }),
              el('td', { className: 'text-right tabular-nums hide-mobile', text: formatRupees(i.taxAmount) }),
              el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatRupees(i.grandTotal) }),
              el('td', { className: 'text-right tabular-nums', text: formatRupees(i.balance) }),
            ]))),
          ]),
        ])
      );
    } else if (reportState.tab === 'TREATMENTS') {
      const map = new Map();
      for (const inv of activeInvs) {
        for (const it of inv.itemsSnapshot || []) {
          const name = it.serviceNameSnapshot || 'Item';
          const prev = map.get(name) || { name, count: 0, sqft: 0, revenue: 0 };
          prev.count += 1;
          prev.sqft += Number(it.sqft || 0);
          prev.revenue += it.amount || 0;
          map.set(name, prev);
        }
      }
      const list = Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
      currentExport = {
        name: 'TreatmentsReport',
        headers: ['Service / Product', 'Count', 'Total Sq Ft', 'Revenue'],
        rows: list.map((r) => [r.name, r.count, r.sqft.toFixed(2), rupeesNumber(r.revenue)]),
      };
      if (list.length === 0) {
        bodyWrap.appendChild(el('div', { className: 'surface-card muted-meta', text: 'No data for this period.' }));
        return;
      }
      bodyWrap.appendChild(
        el('div', { className: 'table-wrap' }, [
          el('table', { className: 'data-table' }, [
            el('thead', {}, [el('tr', {}, [
              el('th', { text: 'Service / Treatment / Product' }),
              el('th', { className: 'text-right', text: 'Count' }),
              el('th', { className: 'text-right', text: 'Total Sq. Ft.' }),
              el('th', { className: 'text-right', text: 'Revenue' }),
            ])]),
            el('tbody', {}, list.map((r) => el('tr', {}, [
              el('td', { style: 'font-weight: 600;', text: r.name }),
              el('td', { className: 'text-right tabular-nums', text: String(r.count) }),
              el('td', { className: 'text-right tabular-nums', text: r.sqft > 0 ? r.sqft.toFixed(2) : '—' }),
              el('td', { className: 'text-right tabular-nums', style: 'font-weight: 600;', text: formatRupees(r.revenue) }),
            ]))),
          ]),
        ])
      );
    } else if (reportState.tab === 'CUSTOMERS') {
      const map = new Map();
      for (const inv of activeInvs) {
        const key = inv.customerId || inv.customerSnapshot?.name || 'Unknown';
        const prev = map.get(key) || {
          name: inv.customerSnapshot?.name || customers.find((c) => c.id === key)?.name || 'Customer',
          count: 0,
          billed: 0,
          paid: 0,
          balance: 0,
        };
        prev.count += 1;
        prev.billed += inv.grandTotal || 0;
        prev.paid += inv.paidAmount || 0;
        prev.balance += inv.balance || 0;
        map.set(key, prev);
      }
      const list = Array.from(map.values()).sort((a, b) => b.billed - a.billed);
      currentExport = {
        name: 'CustomerReport',
        headers: ['Customer', 'Invoices', 'Billed', 'Paid', 'Outstanding'],
        rows: list.map((r) => [r.name, r.count, rupeesNumber(r.billed), rupeesNumber(r.paid), rupeesNumber(r.balance)]),
      };
      bodyWrap.appendChild(
        list.length === 0
          ? el('div', { className: 'surface-card muted-meta', text: 'No customer billing in this period.' })
          : el('div', { className: 'table-wrap' }, [
              el('table', { className: 'data-table' }, [
                el('thead', {}, [el('tr', {}, [
                  el('th', { text: 'Customer' }),
                  el('th', { className: 'text-right', text: 'Invoices' }),
                  el('th', { className: 'text-right', text: 'Billed' }),
                  el('th', { className: 'text-right', text: 'Paid' }),
                  el('th', { className: 'text-right', text: 'Balance' }),
                ])]),
                el('tbody', {}, list.map((r) => el('tr', {}, [
                  el('td', { style: 'font-weight: 600;', text: r.name }),
                  el('td', { className: 'text-right tabular-nums', text: String(r.count) }),
                  el('td', { className: 'text-right tabular-nums', text: formatRupees(r.billed) }),
                  el('td', { className: 'text-right tabular-nums', text: formatRupees(r.paid) }),
                  el('td', { className: 'text-right tabular-nums', text: formatRupees(r.balance) }),
                ]))),
              ]),
            ])
      );
    } else if (reportState.tab === 'PAYMENTS') {
      const cashIn = rangePayments.filter((p) => p.mode === 'CASH' && p.type !== 'REFUND').reduce((s, p) => s + p.amount, 0);
      const upiIn = rangePayments.filter((p) => p.mode === 'UPI' && p.type !== 'REFUND').reduce((s, p) => s + p.amount, 0);
      const refunds = rangePayments.filter((p) => p.type === 'REFUND').reduce((s, p) => s + p.amount, 0);
      currentExport = {
        name: 'PaymentsReport',
        headers: ['Date', 'Mode', 'Type', 'Reference / Reason', 'Amount'],
        rows: rangePayments.map((p) => [p.paidAt.slice(0, 10), p.mode, p.type, p.upiRef || p.reason || '', rupeesNumber(p.type === 'REFUND' ? -p.amount : p.amount)]),
      };
      bodyWrap.appendChild(
        el('div', { className: 'kpi-strip' }, [
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Cash Received' }), el('div', { className: 'kpi-value', text: formatRupees(cashIn) })]),
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'UPI Received' }), el('div', { className: 'kpi-value', text: formatRupees(upiIn) })]),
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Refunds' }), el('div', { className: 'kpi-value', style: 'color: var(--status-danger);', text: formatRupees(refunds) })]),
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Net Collected' }), el('div', { className: 'kpi-value', text: formatRupees(cashIn + upiIn - refunds) })]),
        ])
      );
    } else if (reportState.tab === 'OUTSTANDING') {
      const unpaid = invoices.filter((i) => i.paymentStatus !== 'VOID' && !i.isDeleted && (i.balance || 0) > 0);
      const b0 = unpaid.filter((i) => daysBetween(i.invoiceDate) <= 7).reduce((s, i) => s + i.balance, 0);
      const b8 = unpaid.filter((i) => { const d = daysBetween(i.invoiceDate); return d >= 8 && d <= 30; }).reduce((s, i) => s + i.balance, 0);
      const b31 = unpaid.filter((i) => daysBetween(i.invoiceDate) >= 31).reduce((s, i) => s + i.balance, 0);
      currentExport = {
        name: 'OutstandingReport',
        headers: ['Invoice No', 'Date', 'Days Old', 'Customer', 'Total', 'Paid', 'Balance'],
        rows: unpaid.map((i) => [i.invoiceNo, i.invoiceDate, daysBetween(i.invoiceDate), i.customerSnapshot?.name || '', rupeesNumber(i.grandTotal), rupeesNumber(i.paidAmount), rupeesNumber(i.balance)]),
      };
      bodyWrap.appendChild(
        el('div', { className: 'kpi-strip' }, [
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: '0–7 Days' }), el('div', { className: 'kpi-value', text: formatRupees(b0) })]),
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: '8–30 Days' }), el('div', { className: 'kpi-value', text: formatRupees(b8) })]),
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: '31+ Days' }), el('div', { className: 'kpi-value', style: b31 > 0 ? 'color: var(--status-danger);' : '', text: formatRupees(b31) })]),
        ])
      );
      if (unpaid.length > 0) {
        bodyWrap.appendChild(
          el('div', { className: 'table-wrap' }, [
            el('table', { className: 'data-table' }, [
              el('thead', {}, [el('tr', {}, [
                el('th', { text: 'Invoice' }),
                el('th', { text: 'Customer' }),
                el('th', { className: 'text-right', text: 'Age' }),
                el('th', { className: 'text-right', text: 'Balance' }),
              ])]),
              el('tbody', {}, unpaid.map((i) => el('tr', {}, [
                el('td', { className: 'mono', text: i.invoiceNo }),
                el('td', { text: i.customerSnapshot?.name || '' }),
                el('td', { className: 'text-right tabular-nums', text: `${daysBetween(i.invoiceDate)}d` }),
                el('td', { className: 'text-right tabular-nums', style: 'color: var(--status-danger); font-weight: 600;', text: formatRupees(i.balance) }),
              ]))),
            ]),
          ])
        );
      }
    } else if (reportState.tab === 'JOBS') {
      const counts = { OPEN: 0, WIP: 0, COMPLETE: 0, CANCELLED: 0 };
      for (const j of rangeJobs) counts[j.status] = (counts[j.status] || 0) + 1;
      currentExport = {
        name: 'JobStatusReport',
        headers: ['Job No', 'Date', 'Status', 'Remarks'],
        rows: rangeJobs.map((j) => [j.jobNo, j.jobDate, j.status, j.remarks || '']),
      };
      bodyWrap.appendChild(
        el('div', { className: 'kpi-strip' }, Object.entries(counts).map(([k, v]) =>
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: k }), el('div', { className: 'kpi-value', text: String(v) })])
        ))
      );
    } else if (reportState.tab === 'VOIDED') {
      const voidInvs = invoices.filter((i) => i.paymentStatus === 'VOID' || i.isDeleted);
      const delJobs = jobs.filter((j) => j.status === 'CANCELLED' || j.isDeleted);
      currentExport = {
        name: 'VoidCancelledReport',
        headers: ['Type', 'Number', 'Date', 'Reason'],
        rows: [
          ...voidInvs.map((i) => ['INVOICE', i.invoiceNo, i.invoiceDate, i.voidReason || '']),
          ...delJobs.map((j) => ['JOB', j.jobNo, j.jobDate, j.cancelReason || '']),
        ],
      };
      bodyWrap.appendChild(
        el('div', { className: 'surface-card' }, [
          el('p', { className: 'muted-meta', style: 'margin: 0;', text: `${voidInvs.length} voided/deleted invoice(s) and ${delJobs.length} cancelled/deleted job(s).` }),
        ])
      );
    }
  }

  fromIn.addEventListener('change', () => { reportState.from = fromIn.value; renderActiveReport(); });
  toIn.addEventListener('change', () => { reportState.to = toIn.value; renderActiveReport(); });

  const tabBtns = tabs.map(([code, label]) =>
    el('button', {
      type: 'button',
      className: `segmented-btn ${reportState.tab === code ? 'is-active' : ''}`,
      text: label,
      onClick: () => {
        reportState.tab = code;
        tabBtns.forEach((b, idx) => b.classList.toggle('is-active', tabs[idx][0] === code));
        renderActiveReport();
      },
    })
  );

  container.appendChild(
    el('div', { className: 'toolbar' }, [
      el('div', { className: 'toolbar-group' }, [
        el('div', { style: 'display: flex; align-items: center; gap: 8px;' }, [
          el('span', { className: 'muted-meta', text: 'From' }),
          fromIn,
          el('span', { className: 'muted-meta', text: 'To' }),
          toIn,
        ]),
      ]),
      exportBtn,
    ])
  );
  container.appendChild(
    el('div', { style: 'margin-bottom: 16px; overflow-x: auto;' }, [el('div', { className: 'segmented' }, tabBtns)])
  );
  container.appendChild(bodyWrap);
  renderActiveReport();
}
