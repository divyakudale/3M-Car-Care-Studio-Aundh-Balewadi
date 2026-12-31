// IndexedDB wrapper for Studio Billing (Spec §3, §4, §11).
import {
  DEFAULT_INVOICE_START,
  DEFAULT_JOB_START,
  DEFAULT_SETTINGS,
  OFFICIAL_PRICE_LIST_VERSION,
  SEED_SERVICES,
  getFinancialYearCode,
} from './models.js';

const DB_NAME = 'studio_billing_db';
const DB_VERSION = 1;

let dbInstance = null;

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function createSchema(db) {
  // Spec §4.1 customers
  if (!db.objectStoreNames.contains('customers')) {
    const store = db.createObjectStore('customers', { keyPath: 'id', autoIncrement: true });
    store.createIndex('phone', 'phone', { unique: false });
    store.createIndex('name', 'name', { unique: false });
    store.createIndex('isActive', 'isActive', { unique: false });
  }
  // Spec §4.2 vehicles
  if (!db.objectStoreNames.contains('vehicles')) {
    const store = db.createObjectStore('vehicles', { keyPath: 'id', autoIncrement: true });
    store.createIndex('customerId', 'customerId', { unique: false });
    store.createIndex('regNo', 'regNo', { unique: false });
    store.createIndex('isActive', 'isActive', { unique: false });
  }
  // Spec §4.3 services
  if (!db.objectStoreNames.contains('services')) {
    const store = db.createObjectStore('services', { keyPath: 'id', autoIncrement: true });
    store.createIndex('name', 'name', { unique: false });
    store.createIndex('category', 'category', { unique: false });
    store.createIndex('isActive', 'isActive', { unique: false });
  }
  // Spec §4.4 jobs
  if (!db.objectStoreNames.contains('jobs')) {
    const store = db.createObjectStore('jobs', { keyPath: 'id', autoIncrement: true });
    store.createIndex('jobNo', 'jobNo', { unique: true });
    store.createIndex('customerId', 'customerId', { unique: false });
    store.createIndex('vehicleId', 'vehicleId', { unique: false });
    store.createIndex('status', 'status', { unique: false });
    store.createIndex('jobDate', 'jobDate', { unique: false });
  }
  // Spec §4.5 jobItems
  if (!db.objectStoreNames.contains('jobItems')) {
    const store = db.createObjectStore('jobItems', { keyPath: 'id', autoIncrement: true });
    store.createIndex('jobId', 'jobId', { unique: false });
    store.createIndex('serviceId', 'serviceId', { unique: false });
  }
  // Spec §4.6 invoices
  if (!db.objectStoreNames.contains('invoices')) {
    const store = db.createObjectStore('invoices', { keyPath: 'id', autoIncrement: true });
    store.createIndex('invoiceNo', 'invoiceNo', { unique: true });
    store.createIndex('jobId', 'jobId', { unique: false });
    store.createIndex('customerId', 'customerId', { unique: false });
    store.createIndex('invoiceDate', 'invoiceDate', { unique: false });
    store.createIndex('paymentStatus', 'paymentStatus', { unique: false });
  }
  // Spec §4.7 payments
  if (!db.objectStoreNames.contains('payments')) {
    const store = db.createObjectStore('payments', { keyPath: 'id', autoIncrement: true });
    store.createIndex('invoiceId', 'invoiceId', { unique: false });
    store.createIndex('paidAt', 'paidAt', { unique: false });
    store.createIndex('mode', 'mode', { unique: false });
  }
  // Spec §4.8 settings (single record id: 1)
  if (!db.objectStoreNames.contains('settings')) {
    db.createObjectStore('settings', { keyPath: 'id' });
  }
  // Spec §4.9 auditLog
  if (!db.objectStoreNames.contains('auditLog')) {
    const store = db.createObjectStore('auditLog', { keyPath: 'id', autoIncrement: true });
    store.createIndex('entity', 'entity', { unique: false });
    store.createIndex('entityId', 'entityId', { unique: false });
    store.createIndex('at', 'at', { unique: false });
  }
}

export async function openDatabase() {
  if (dbInstance) return dbInstance;
  if (typeof indexedDB === 'undefined') {
    throw new Error('STORAGE_UNAVAILABLE');
  }

  dbInstance = await new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(new Error('STORAGE_UNAVAILABLE'));
      return;
    }

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      createSchema(db);
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('STORAGE_UNAVAILABLE'));
    request.onblocked = () => reject(new Error('DB_BLOCKED'));
  });

  dbInstance.onversionchange = () => {
    dbInstance.close();
    dbInstance = null;
  };

  await ensureSeedData();
  return dbInstance;
}

function isAllZeroService(svc) {
  if (!svc) return false;
  if (Number(svc.basePrice || 0) > 0) return false;
  const sp = svc.segmentPrices || {};
  return Object.values(sp).every((v) => Number(v || 0) === 0);
}

const LEGACY_ZERO_PLACEHOLDERS = ['PPF', 'Graphene Coating', 'Interior Detailing', 'Exterior Wash', 'Polishing'];

export async function syncOfficialPriceList({ overwriteExisting = false } = {}) {
  const db = dbInstance || (await openDatabase());
  const now = new Date().toISOString();
  const existingServices = await getAll('services');
  const byName = new Map(existingServices.map((s) => [s.name.trim().toLowerCase(), s]));

  const tx = db.transaction(['services', 'settings'], 'readwrite');
  const store = tx.objectStore('services');
  let added = 0;
  let updated = 0;

  // Hide old v1 zero-priced placeholders if superseded by the official PDF catalog.
  for (const oldName of LEGACY_ZERO_PLACEHOLDERS) {
    const oldSvc = byName.get(oldName.toLowerCase());
    if (oldSvc && isAllZeroService(oldSvc) && !oldSvc.isDeleted) {
      store.put({ ...oldSvc, isActive: false, isDeleted: true, updatedAt: now });
    }
  }

  for (const svc of SEED_SERVICES) {
    const match = byName.get(svc.name.trim().toLowerCase());
    if (!match) {
      store.add({
        ...structuredClone(svc),
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
        createdBy: 'SYSTEM',
      });
      added += 1;
    } else if (overwriteExisting || isAllZeroService(match)) {
      store.put({
        ...match,
        ...structuredClone(svc),
        id: match.id,
        isActive: true,
        isDeleted: false,
        updatedAt: now,
      });
      updated += 1;
    }
  }

  const settingsStore = tx.objectStore('settings');
  const settings = await reqToPromise(settingsStore.get(1));
  if (settings) {
    settingsStore.put({
      ...settings,
      catalogVersion: OFFICIAL_PRICE_LIST_VERSION,
      updatedAt: now,
    });
  }

  await txDone(tx);
  return { added, updated };
}

async function ensureSeedData() {
  const existingSettings = await get('settings', 1);
  const now = new Date().toISOString();

  if (!existingSettings) {
    const tx = dbInstance.transaction(['settings'], 'readwrite');
    tx.objectStore('settings').put({
      ...structuredClone(DEFAULT_SETTINGS),
      catalogVersion: 0,
      createdAt: now,
      updatedAt: now,
      createdBy: 'SYSTEM',
    });
    await txDone(tx);
  } else {
    // Gently backfill real studio letterhead fields when missing or still using initial placeholders.
    const patch = {};
    if (
      !existingSettings.legalName ||
      ['K.K.PUBLICITY', 'K.K.AUTOSHINE'].includes(existingSettings.legalName.trim().toUpperCase())
    ) {
      if (existingSettings.legalName !== DEFAULT_SETTINGS.legalName) {
        patch.legalName = DEFAULT_SETTINGS.legalName;
      }
    }
    if (!existingSettings.businessName || existingSettings.businessName === '3M CAR CARE STUDIO AUNDH-BALEWADI') {
      patch.businessName = DEFAULT_SETTINGS.businessName;
    }
    if (!existingSettings.address || existingSettings.address === 'Aundh-Balewadi, Pune, Maharashtra') {
      patch.address = DEFAULT_SETTINGS.address;
    }
    if (!existingSettings.phone || existingSettings.phone === '+91 90903 81999') {
      patch.phone = DEFAULT_SETTINGS.phone;
    }
    if (!existingSettings.stateCode) patch.stateCode = DEFAULT_SETTINGS.stateCode;
    if (existingSettings.panNo === undefined) patch.panNo = DEFAULT_SETTINGS.panNo;
    if (!existingSettings.gstNo) patch.gstNo = DEFAULT_SETTINGS.gstNo;
    if (!existingSettings.defaultHsnSac) patch.defaultHsnSac = DEFAULT_SETTINGS.defaultHsnSac;
    if (!existingSettings.numberingStyle) {
      if ((existingSettings.invoicePrefix || 'INV') === 'INV') patch.invoicePrefix = '';
      if ((existingSettings.jobPrefix || 'JOB') === 'JOB') patch.jobPrefix = '';
      patch.numberingStyle = 'PLAIN';
    }
    const fyCode = getFinancialYearCode(now);
    const curCounters = { ...(existingSettings.counters || {}) };
    const curFy = { ...(curCounters[fyCode] || { invoice: 0, job: 0 }) };
    const minPrevInv = DEFAULT_INVOICE_START - 1;
    const minPrevJob = DEFAULT_JOB_START - 1;
    if (Number(curFy.invoice || 0) < minPrevInv || Number(curFy.job || 0) < minPrevJob) {
      curCounters[fyCode] = {
        invoice: Math.max(Number(curFy.invoice || 0), minPrevInv),
        job: Math.max(Number(curFy.job || 0), minPrevJob),
      };
      patch.counters = curCounters;
    }

    if (Object.keys(patch).length > 0) {
      const tx = dbInstance.transaction(['settings'], 'readwrite');
      tx.objectStore('settings').put({ ...existingSettings, ...patch, updatedAt: now });
      await txDone(tx);
    }
  }

  const latestSettings = await get('settings', 1);
  const existingServices = await getAll('services');
  if (
    existingServices.length === 0 ||
    Number(latestSettings?.catalogVersion || 0) < OFFICIAL_PRICE_LIST_VERSION
  ) {
    await syncOfficialPriceList({ overwriteExisting: false });
  }
}

export async function get(storeName, id) {
  const db = dbInstance || (await openDatabase());
  const tx = db.transaction([storeName], 'readonly');
  return reqToPromise(tx.objectStore(storeName).get(id));
}

export async function getAll(storeName) {
  const db = dbInstance || (await openDatabase());
  const tx = db.transaction([storeName], 'readonly');
  return reqToPromise(tx.objectStore(storeName).getAll());
}

export async function queryByIndex(storeName, indexName, value) {
  const db = dbInstance || (await openDatabase());
  const tx = db.transaction([storeName], 'readonly');
  const index = tx.objectStore(storeName).index(indexName);
  return reqToPromise(index.getAll(value));
}

export async function add(storeName, record, actorRole = 'ADMIN') {
  const db = dbInstance || (await openDatabase());
  const now = new Date().toISOString();
  const payload = {
    ...record,
    createdAt: record.createdAt || now,
    updatedAt: now,
    createdBy: record.createdBy || actorRole,
  };

  const tx = db.transaction([storeName, 'auditLog'], 'readwrite');
  const id = await reqToPromise(tx.objectStore(storeName).add(payload));
  if (storeName !== 'auditLog') {
    tx.objectStore('auditLog').add({
      entity: storeName,
      entityId: id,
      action: 'CREATE',
      oldValue: null,
      newValue: { ...payload, id },
      by: actorRole,
      at: now,
    });
  }
  await txDone(tx);
  return { ...payload, id };
}

// Spec §11: Edit conflict check via expectedUpdatedAt before saving.
export async function update(storeName, record, actorRole = 'ADMIN', expectedUpdatedAt = null) {
  const db = dbInstance || (await openDatabase());
  const now = new Date().toISOString();
  const stores = storeName === 'auditLog' ? [storeName] : [storeName, 'auditLog'];
  const tx = db.transaction(stores, 'readwrite');
  const store = tx.objectStore(storeName);

  const existing = await reqToPromise(store.get(record.id));
  if (!existing) {
    throw new Error('RECORD_NOT_FOUND');
  }
  if (expectedUpdatedAt && existing.updatedAt && existing.updatedAt !== expectedUpdatedAt) {
    throw new Error('CONFLICT_UPDATED');
  }

  const next = {
    ...existing,
    ...record,
    updatedAt: now,
  };
  await reqToPromise(store.put(next));

  if (storeName !== 'auditLog') {
    tx.objectStore('auditLog').add({
      entity: storeName,
      entityId: record.id,
      action: 'UPDATE',
      oldValue: existing,
      newValue: next,
      by: actorRole,
      at: now,
    });
  }
  await txDone(tx);
  return next;
}

export async function logAudit({ entity, entityId, action, oldValue = null, newValue = null, by = 'ADMIN' }) {
  const db = dbInstance || (await openDatabase());
  const now = new Date().toISOString();
  const tx = db.transaction(['auditLog'], 'readwrite');
  const id = await reqToPromise(
    tx.objectStore('auditLog').add({
      entity,
      entityId,
      action,
      oldValue,
      newValue,
      by,
      at: now,
    })
  );
  await txDone(tx);
  return id;
}

export async function remove(storeName, id, actorRole = 'ADMIN') {
  const db = dbInstance || (await openDatabase());
  const now = new Date().toISOString();
  const stores = storeName === 'auditLog' ? [storeName] : [storeName, 'auditLog'];
  const tx = db.transaction(stores, 'readwrite');
  const store = tx.objectStore(storeName);
  const existing = await reqToPromise(store.get(id));
  if (existing) {
    await reqToPromise(store.delete(id));
    if (storeName !== 'auditLog') {
      tx.objectStore('auditLog').add({
        entity: storeName,
        entityId: id,
        action: 'DELETE',
        oldValue: existing,
        newValue: null,
        by: actorRole,
        at: now,
      });
    }
  }
  await txDone(tx);
}

function extractDocSeq(raw) {
  const str = String(raw || '').trim();
  if (!str) return 0;
  if (/^\d+$/.test(str)) return Number(str);
  const tailMatch = str.match(/-0*(\d+)$/);
  return tailMatch ? Number(tailMatch[1]) : 0;
}

export function normalizeDocNoForCheck(raw) {
  const str = String(raw || '').trim().toUpperCase();
  if (!str) return '';
  const legacyMatch = str.match(/^(?:INV|JOB)-\d{4}-0*(\d+)$/i);
  if (legacyMatch) return legacyMatch[1];
  if (/^0*\d+$/.test(str)) return String(Number(str));
  return str;
}

async function getMaxUsedDocSeqInTx(tx, type) {
  let maxSeq = 0;
  if (type === 'invoice' && tx.objectStoreNames.contains('invoices')) {
    const allInvoices = await reqToPromise(tx.objectStore('invoices').getAll());
    for (const inv of allInvoices) {
      const n = extractDocSeq(inv.invoiceNo);
      if (n > maxSeq) maxSeq = n;
    }
  } else if (type === 'job') {
    if (tx.objectStoreNames.contains('jobs')) {
      const allJobs = await reqToPromise(tx.objectStore('jobs').getAll());
      for (const job of allJobs) {
        const n = extractDocSeq(job.jobNo);
        if (n > maxSeq) maxSeq = n;
      }
    }
    if (tx.objectStoreNames.contains('invoices')) {
      const allInvoices = await reqToPromise(tx.objectStore('invoices').getAll());
      for (const inv of allInvoices) {
        const n = extractDocSeq(inv.jobNoSnapshot);
        if (n > maxSeq) maxSeq = n;
      }
    }
  }
  return maxSeq;
}

export async function bumpCounterInTx(tx, type, fyCode, seqValue) {
  const seq = Number(seqValue || 0);
  if (!Number.isInteger(seq) || seq <= 0) return;
  const settingsStore = tx.objectStore('settings');
  const settings = await reqToPromise(settingsStore.get(1));
  const counters = { ...(settings.counters || {}) };
  const fyCounters = { ...(counters[fyCode] || { invoice: 0, job: 0 }) };
  if (seq > Number(fyCounters[type] || 0)) {
    fyCounters[type] = seq;
    counters[fyCode] = fyCounters;
    await reqToPromise(
      settingsStore.put({
        ...settings,
        counters,
        updatedAt: new Date().toISOString(),
      })
    );
  }
}

// Spec §7: Atomically increment counter inside the SAME transaction that saves the record.
// Also scans all active & deleted/voided records so retired numbers are never reused.
export async function nextDocNumberInTx(tx, type, fyCode) {
  const settingsStore = tx.objectStore('settings');
  const settings = await reqToPromise(settingsStore.get(1));
  const counters = { ...(settings.counters || {}) };
  const fyCounters = { ...(counters[fyCode] || { invoice: 0, job: 0 }) };
  const prefix = String(
    type === 'invoice' ? settings.invoicePrefix ?? '' : settings.jobPrefix ?? ''
  ).trim();
  const minPrev = type === 'invoice' ? DEFAULT_INVOICE_START - 1 : DEFAULT_JOB_START - 1;
  const maxUsedSeq = await getMaxUsedDocSeqInTx(tx, type);
  const nextSeq = Math.max(Number(fyCounters[type] || 0), minPrev, maxUsedSeq) + 1;
  fyCounters[type] = nextSeq;
  counters[fyCode] = fyCounters;
  await reqToPromise(
    settingsStore.put({
      ...settings,
      counters,
      updatedAt: new Date().toISOString(),
    })
  );
  if (!prefix) return String(nextSeq);
  const padded = String(nextSeq).padStart(4, '0');
  return `${prefix}-${fyCode}-${padded}`;
}

export { extractDocSeq };

export async function runTransaction(storeNames, mode, callback) {
  const db = dbInstance || (await openDatabase());
  const tx = db.transaction(storeNames, mode);
  const result = await callback(tx, reqToPromise);
  await txDone(tx);
  return result;
}

