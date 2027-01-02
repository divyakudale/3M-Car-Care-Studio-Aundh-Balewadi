// Application startup, hash router, role checks, and shell navigation (Spec §3, §8, §12, §16).
import * as db from './db.js';
import * as models from './models.js';
import * as format from './format.js';
import * as ui from './ui.js';
import * as auth from './auth.js';
import { onFirebaseAuthChanged, getCurrentFirebaseUser } from './firebaseClient.js';
import { renderDashboard } from './dashboard.js';
import { renderCustomersList, renderCustomerDetail } from './customers.js';
import { renderServices } from './services.js';
import { renderProducts } from './products.js';
import { renderJobsList, renderNewJobForm, renderJobDetail } from './jobs.js';
import { renderInvoicesList, renderInvoiceEditor, renderInvoiceDetail } from './invoices.js';
import { renderReports } from './reports.js';
import { renderSettings } from './settings.js';

const LAST_ROUTE_KEY = 'studio_billing_last_tab';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', hash: '#/dashboard', adminOnly: false },
  { id: 'customers', label: 'Customers', hash: '#/customers', adminOnly: false },
  { id: 'services', label: 'Services', hash: '#/services', adminOnly: false },
  { id: 'products', label: 'Products', hash: '#/products', adminOnly: false },
  { id: 'jobs', label: 'Jobs', hash: '#/jobs', adminOnly: false },
  { id: 'invoices', label: 'Invoices', hash: '#/invoices', adminOnly: false },
  { id: 'reports', label: 'Reports', hash: '#/reports', adminOnly: false },
  { id: 'settings', label: 'Settings', hash: '#/settings', adminOnly: true },
];

// Single global App namespace (Spec §16).
window.App = { db, models, format, ui, auth };

function navIconSvg(id) {
  const paths = {
    dashboard: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
    customers: 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z',
    services: 'M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z',
    products: 'M18 6h-2c0-2.21-1.79-4-4-4S8 3.79 8 6H6c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-6-2c1.1 0 2 .9 2 2h-4c0-1.1.9-2 2-2zm6 16H6V8h2v2c0 .55.45 1 1 1s1-.45 1-1V8h4v2c0 .55.45 1 1 1s1-.45 1-1V8h2v12z',
    jobs: 'M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm2 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z',
    invoices: 'M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z',
    reports: 'M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z',
    settings: 'M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 00-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1112 8.4a3.6 3.6 0 010 7.2z',
  };

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('class', 'nav-icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[id] || paths.dashboard);
  svg.appendChild(path);
  return svg;
}

function getVisibleNavItems() {
  const admin = auth.isAdmin();
  return NAV_ITEMS.filter((item) => !item.adminOnly || admin);
}

function parseRoute() {
  const raw = window.location.hash || '';
  const cleaned = raw.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = cleaned.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const query = {};
  if (queryPart) {
    const params = new URLSearchParams(queryPart);
    for (const [k, v] of params.entries()) query[k] = v;
  }
  return {
    section: parts[0] || 'dashboard',
    param: parts[1] || null,
    sub: parts[2] || null,
    query,
  };
}

function renderShell() {
  const root = document.getElementById('app-root');
  ui.clearNode(root);

  const visibleNav = getVisibleNavItems();
  const topTitle = ui.el('h1', { className: 'topbar-title', text: 'Dashboard' });
  const topTitleGroup = ui.el('div', { className: 'topbar-title-group' }, [
    ui.el('div', { className: 'brand-mark-sm topbar-mark', text: '3M' }),
    topTitle,
  ]);
  const topActions = ui.el('div', { className: 'topbar-actions' }, [
    ui.el('span', { className: 'topbar-role hide-mobile', text: auth.getRoleLabel() }),
    ui.el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm mobile-only',
      text: 'Lock',
      onClick: () => auth.logout('Locked.'),
    }),
  ]);

  const sidebarLinks = visibleNav.map((item) =>
    ui.el('a', { href: item.hash, className: 'nav-link', dataset: { route: item.id } }, [
      navIconSvg(item.id),
      ui.el('span', { text: item.label }),
    ])
  );

  const bottomLinks = visibleNav.map((item) =>
    ui.el('a', { href: item.hash, className: 'bottom-nav-link', dataset: { route: item.id } }, [
      navIconSvg(item.id),
      ui.el('span', { text: item.label }),
    ])
  );

  const pageContent = ui.el('main', { className: 'page-content', id: 'page-content' });

  const shell = ui.el('div', { className: 'app-shell' }, [
    ui.el('aside', { className: 'sidebar' }, [
      ui.el('div', { className: 'sidebar-brand' }, [
        ui.el('div', { className: 'brand-mark-sm', text: '3M' }),
        ui.el('div', { className: 'sidebar-brand-text' }, [
          ui.el('p', { className: 'sidebar-brand-title', text: 'Studio Billing' }),
          ui.el('p', { className: 'sidebar-brand-sub', text: '3M Car Care · Aundh-Balewadi' }),
        ]),
      ]),
      ui.el('nav', { className: 'sidebar-nav', 'aria-label': 'Primary navigation' }, sidebarLinks),
      ui.el('div', { className: 'sidebar-footer' }, [
        ui.el('span', { className: 'session-role-label', text: auth.getRoleLabel() }),
        ui.el('button', {
          type: 'button',
          className: 'btn-lock',
          text: 'Lock',
          onClick: () => auth.logout('Session locked.'),
        }),
      ]),
    ]),
    ui.el('div', { className: 'main-column' }, [
      ui.el('header', { className: 'topbar' }, [topTitleGroup, topActions]),
      pageContent,
    ]),
    ui.el('nav', { className: 'bottom-nav', 'aria-label': 'Mobile navigation' }, bottomLinks),
  ]);

  root.appendChild(shell);

  async function handleRoute() {
    if (!auth.isAuthenticated()) return;
    const { section, param, sub, query } = parseRoute();

    if (section === 'settings' && !auth.isAdmin()) {
      ui.toast('Access denied: Admin PIN required for Settings.', 'error');
      window.location.hash = '#/dashboard';
      return;
    }

    try {
      localStorage.setItem(LAST_ROUTE_KEY, `#/${section}`);
    } catch {
      // Ignore UI preference storage errors
    }

    document.querySelectorAll('[data-route]').forEach((node) => {
      node.classList.toggle('is-active', node.dataset.route === section);
    });

    try {
      if (section === 'dashboard') {
        topTitle.textContent = 'Dashboard';
        await renderDashboard(pageContent);
      } else if (section === 'customers') {
        if (param) {
          topTitle.textContent = 'Customer Details';
          await renderCustomerDetail(pageContent, Number(param));
        } else {
          topTitle.textContent = 'Customers Dashboard';
          await renderCustomersList(pageContent);
        }
      } else if (section === 'services') {
        topTitle.textContent = 'Services & Products';
        await renderServices(pageContent);
      } else if (section === 'products') {
        if (param === 'new') {
          topTitle.textContent = 'Create Product Bill';
          await renderInvoiceEditor(pageContent, { query: { ...query, mode: 'products' }, productsOnly: true });
        } else {
          topTitle.textContent = 'Products';
          await renderProducts(pageContent);
        }
      } else if (section === 'jobs') {
        if (param === 'new') {
          topTitle.textContent = 'New Job Card';
          await renderNewJobForm(pageContent, query);
        } else if (param) {
          topTitle.textContent = 'Job Card';
          await renderJobDetail(pageContent, Number(param), query);
        } else {
          topTitle.textContent = 'Jobs Dashboard';
          await renderJobsList(pageContent);
        }
      } else if (section === 'invoices') {
        if (param === 'new') {
          topTitle.textContent = 'Create Invoice';
          await renderInvoiceEditor(pageContent, { query });
        } else if (param && sub === 'edit') {
          topTitle.textContent = 'Edit Invoice';
          await renderInvoiceEditor(pageContent, { invoiceId: Number(param), query });
        } else if (param) {
          topTitle.textContent = 'Invoice Details';
          await renderInvoiceDetail(pageContent, Number(param), query);
        } else {
          topTitle.textContent = 'Invoices Dashboard';
          await renderInvoicesList(pageContent);
        }
      } else if (section === 'reports') {
        topTitle.textContent = 'Reports Dashboard';
        await renderReports(pageContent);
      } else if (section === 'settings') {
        topTitle.textContent = 'Settings';
        await renderSettings(pageContent);
      } else {
        window.location.hash = '#/dashboard';
      }
    } catch (err) {
      ui.toast(`Error loading screen: ${err.message}`, 'error');
    }
  }

  window.onhashchange = handleRoute;

  // Gently refresh list/dashboard views when another device updates Firestore.
  window.addEventListener('studio-cloud-sync', () => {
    if (!auth.isAuthenticated()) return;
    const modalRoot = document.getElementById('modal-root');
    if (modalRoot && !modalRoot.hidden) return;
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
    const { section, param } = parseRoute();
    if (['dashboard', 'customers', 'services', 'products', 'jobs', 'invoices', 'reports'].includes(section) && !param) {
      handleRoute();
    }
  });

  if (!window.location.hash) {
    let savedHash = '#/dashboard';
    try {
      const pref = localStorage.getItem(LAST_ROUTE_KEY);
      if (pref && pref.startsWith('#/')) savedHash = pref;
    } catch {
      // Ignore
    }
    window.location.hash = savedHash;
  } else {
    handleRoute();
  }
}

let offeredMigrationForUid = null;

async function maybeOfferLegacyMigration(uid) {
  if (offeredMigrationForUid === uid) return;
  offeredMigrationForUid = uid;
  try {
    const [customers, invoices, legacy] = await Promise.all([
      db.getAll('customers'),
      db.getAll('invoices'),
      db.detectLegacyLocalData(),
    ]);
    if (!legacy.exists || customers.length > 0 || invoices.length > 0) return;
    const summaryParts = [];
    if (legacy.counts.customers) summaryParts.push(`${legacy.counts.customers} customer(s)`);
    if (legacy.counts.jobs) summaryParts.push(`${legacy.counts.jobs} job(s)`);
    if (legacy.counts.invoices) summaryParts.push(`${legacy.counts.invoices} invoice(s)`);
    const ok = await ui.confirmDialog({
      title: 'Import Existing Browser Data?',
      message: `We found local Studio Billing data on this device (${summaryParts.join(', ')}). Would you like to copy it into your Google cloud account so it syncs across all your devices?`,
      confirmLabel: 'Import to Cloud',
      cancelLabel: 'Start Fresh',
    });
    if (!ok) return;
    ui.toast('Importing local data to cloud...', 'info', 5000);
    await db.importLegacyLocalData();
    ui.toast('Local data imported to cloud successfully.', 'success');
  } catch (err) {
    ui.toast(`Could not import local data: ${err.message}`, 'error');
  }
}

function renderLoadingState(root, text = 'Syncing your cloud data...') {
  ui.clearNode(root);
  root.appendChild(
    ui.el('div', { className: 'boot-screen' }, [
      ui.el('div', { className: 'boot-mark', text: '3M' }),
      ui.el('p', { className: 'boot-text', text }),
    ])
  );
}

async function renderAuthOrApp() {
  const root = document.getElementById('app-root');
  const fbUser = getCurrentFirebaseUser();

  if (!fbUser) {
    auth.renderGoogleSignIn(root, async () => {
      await renderAuthOrApp();
    });
    return;
  }

  if (!db.isCloudReady()) {
    renderLoadingState(root, 'Checking studio access...');
    const access = await db.checkStudioAccess(fbUser);
    if (!access.allowed) {
      auth.renderAccessPending(root, {
        email: access.email || fbUser.email || '',
        requestStatus: access.requestStatus,
        onRequest: async () => {
          await db.submitAccessRequest(fbUser);
        },
        onRecheck: async () => {
          await renderAuthOrApp();
        },
        onSignOut: async () => {
          await auth.signOutCloudAccount();
        },
      });
      return;
    }
    renderLoadingState(root, 'Syncing shared studio data...');
    await db.setCloudUser(fbUser.uid, { email: access.email, teamRole: access.role });
    if (db.isBootstrappedOwnerEmail(access.email)) {
      await maybeOfferLegacyMigration(fbUser.uid);
    }
  }

  const status = await auth.initAuth(() => renderAuthOrApp());

  if (status.needsSetup) {
    auth.renderFirstRunSetup(root, () => renderShell());
    return;
  }
  if (!status.authenticated) {
    auth.renderPinLogin(root, () => renderShell());
    return;
  }
  renderShell();
}

async function bootstrap() {
  const root = document.getElementById('app-root');
  let handledFirstAuth = false;
  auth.initActivityListeners();

  onFirebaseAuthChanged(async (user) => {
    try {
      if (!user) {
        db.clearCloudUser();
        offeredMigrationForUid = null;
      }
      if (!handledFirstAuth || !user) {
        handledFirstAuth = true;
        await renderAuthOrApp();
      }
    } catch (err) {
      ui.clearNode(root);
      root.appendChild(
        ui.el('div', { className: 'boot-screen' }, [
          ui.el('div', { className: 'boot-mark', text: '3M' }),
          ui.el('p', {
            className: 'boot-text',
            style: 'color: #dc2626; font-weight: 600;',
            text: `Startup error: ${err?.message || err}`,
          }),
          ui.el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            style: 'margin-top: 12px;',
            text: 'Reload App',
            onClick: () => window.location.reload(),
          }),
        ])
      );
    }
  });
}

bootstrap();
