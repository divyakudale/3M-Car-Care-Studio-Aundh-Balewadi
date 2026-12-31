// Firestore-backed database wrapper for Studio Billing with real-time multi-device sync,
// strict schema sanitization aligned with firestore.rules, and legacy IndexedDB migration support.
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  onSnapshot,
  writeBatch,
  runTransaction as fsRunTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import {
  firestoreDb,
  handleFirestoreError,
  OperationType,
} from './firebaseClient.js';
import {
  DEFAULT_INVOICE_START,
  DEFAULT_JOB_START,
  DEFAULT_SETTINGS,
  OFFICIAL_PRICE_LIST_VERSION,
  SEED_SERVICES,
  getFinancialYearCode,
} from './models.js';

const LEGACY_DB_NAME = 'studio_billing_db';
const LIST_STORES = [
  'customers',
  'vehicles',
  'services',
  'jobs',
  'jobItems',
  'invoices',
  'payments',
  'auditLog',
];
const ALL_STORES = [...LIST_STORES, 'settings'];
const STORE_LIMITS = {
  customers: 1000,
  vehicles: 1000,
  services: 500,
  jobs: 1000,
  jobItems: 2000,
  invoices: 1000,
  payments: 2000,
  auditLog: 200,
};

let currentUid = null;
let readyPromise = null;
let cache = {};
let rawTimestamps = {};
let resolvedOptimisticIso = {};
let unsubscribers = [];
let txChain = Promise.resolve();
let syncNotifyTimer = null;

function resetCache() {
  cache = {};
  rawTimestamps = {};
  resolvedOptimisticIso = {};
  for (const s of ALL_STORES) {
    cache[s] = new Map();
    rawTimestamps[s] = new Map();
    resolvedOptimisticIso[s] = new Map();
  }
}
resetCache();

function userCol(uid, name) {
  return collection(firestoreDb, 'users', uid, name);
}

function userDoc(uid, name, docId) {
  return doc(firestoreDb, 'users', uid, name, String(docId));
}

function docKeyForStore(storeName, id) {
  if (storeName === 'settings') return 'main';
  return String(id);
}

function emitCloudSync(storeName) {
  if (typeof window === 'undefined') return;
  if (syncNotifyTimer) window.clearTimeout(syncNotifyTimer);
  syncNotifyTimer = window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent('studio-cloud-sync', { detail: { store: storeName } }));
  }, 120);
}

function clipStr(val, maxLen, fallback = '') {
  if (val === undefined || val === null) return fallback;
  return String(val).slice(0, maxLen);
}

function optClipStr(val, maxLen) {
  if (val === undefined || val === null) return null;
  const s = String(val);
  return s.slice(0, maxLen);
}

function toInt(val, fallback = 0) {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? n : fallback;
}

function toNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toBool(val, fallback = false) {
  return val === undefined || val === null ? fallback : Boolean(val);
}

function stripUndefinedDeep(value) {
  if (value === undefined) return null;
  if (value === null) return null;
  if (value instanceof Timestamp) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out;
  }
  return value;
}

function trimMap(obj, maxKeys) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(obj)) {
    if (count >= maxKeys) break;
    if (v === undefined) continue;
    out[k] = stripUndefinedDeep(v);
    count += 1;
  }
  return out;
}

function tsToIso(val) {
  if (!val) return new Date().toISOString();
  if (typeof val.toDate === 'function') return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function sanitizeRecord(storeName, record, uid, { isCreate = false, existingCreatedAtTs = null } = {}) {
  const createdBy = clipStr(record.createdBy || 'ADMIN', 40) || 'ADMIN';
  const createdAt = isCreate
    ? serverTimestamp()
    : existingCreatedAtTs instanceof Timestamp
      ? existingCreatedAtTs
      : serverTimestamp();
  const updatedAt = serverTimestamp();

  if (storeName === 'customers') {
    const out = {
      id: Math.max(1, toInt(record.id, 1)),
      ownerId: uid,
      name: clipStr(record.name || 'Customer', 120) || 'Customer',
      phone: clipStr(record.phone, 20),
      email: clipStr(record.email, 160),
      address: clipStr(record.address, 400),
      gstNo: clipStr(record.gstNo, 20),
      notes: clipStr(record.notes, 1000),
      isActive: toBool(record.isActive, true),
      isDeleted: toBool(record.isDeleted, false),
      createdBy,
      createdAt,
      updatedAt,
    };
    if (record.altPhone !== undefined && record.altPhone !== null) out.altPhone = clipStr(record.altPhone, 20);
    if (record.isWalkIn !== undefined) out.isWalkIn = toBool(record.isWalkIn, false);
    if (record.deletedAt !== undefined) out.deletedAt = optClipStr(record.deletedAt, 40);
    return out;
  }

  if (storeName === 'vehicles') {
    const validSegs = ['SMALL', 'MEDIUM', 'LARGE', 'XLARGE'];
    const seg = validSegs.includes(String(record.segment || '').toUpperCase())
      ? String(record.segment).toUpperCase()
      : 'MEDIUM';
    return {
      id: Math.max(1, toInt(record.id, 1)),
      ownerId: uid,
      customerId: Math.max(1, toInt(record.customerId, 1)),
      regNo: clipStr(record.regNo, 20),
      make: clipStr(record.make || 'Unknown', 80) || 'Unknown',
      model: clipStr(record.model || 'Unknown', 100) || 'Unknown',
      segment: seg,
      color: clipStr(record.color, 60),
      notes: clipStr(record.notes, 1000),
      isActive: toBool(record.isActive, true),
      createdBy,
      createdAt,
      updatedAt,
    };
  }

  if (storeName === 'services') {
    const validModes = ['FIXED', 'PER_SQFT', 'PER_SEGMENT'];
    const pType = validModes.includes(record.pricingType) ? record.pricingType : 'FIXED';
    return {
      id: Math.max(1, toInt(record.id, 1)),
      ownerId: uid,
      name: clipStr(record.name || 'Service', 160) || 'Service',
      category: clipStr(record.category, 80),
      pricingType: pType,
      basePrice: toNum(record.basePrice, 0),
      segmentPrices: trimMap(record.segmentPrices || {}, 10),
      hsnSac: clipStr(record.hsnSac, 20),
      gstRate: record.gstRate === undefined || record.gstRate === null ? null : toNum(record.gstRate, 18),
      notes: clipStr(record.notes, 1000),
      isActive: toBool(record.isActive, true),
      isDeleted: toBool(record.isDeleted, false),
      createdBy,
      createdAt,
      updatedAt,
    };
  }

  if (storeName === 'jobs') {
    const validStatuses = ['OPEN', 'WIP', 'COMPLETE', 'CANCELLED'];
    const status = validStatuses.includes(record.status) ? record.status : 'OPEN';
    return {
      id: Math.max(1, toInt(record.id, 1)),
      ownerId: uid,
      jobNo: clipStr(record.jobNo || '1611', 40) || '1611',
      customerId: Math.max(1, toInt(record.customerId, 1)),
      vehicleId: record.vehicleId ? Math.max(1, toInt(record.vehicleId, 1)) : null,
      status,
      jobDate: clipStr(record.jobDate, 20),
      expectedDelivery: clipStr(record.expectedDelivery, 20),
      odometer: clipStr(record.odometer, 30),
      remarks: clipStr(record.remarks, 1500),
      cancelReason: clipStr(record.cancelReason, 400),
      completedAt: optClipStr(record.completedAt, 40),
      deletedAt: optClipStr(record.deletedAt, 40),
      invoiceId: record.invoiceId ? Math.max(1, toInt(record.invoiceId, 1)) : null,
      isDeleted: toBool(record.isDeleted, false),
      createdBy,
      createdAt,
      updatedAt,
    };
  }

  if (storeName === 'jobItems') {
    const validModes = ['FIXED', 'PER_SQFT', 'PER_SEGMENT'];
    const validDisc = ['NONE', 'PERCENT', 'FLAT'];
    const pType = validModes.includes(record.pricingTypeSnapshot) ? record.pricingTypeSnapshot : 'FIXED';
    const dType = validDisc.includes(record.discountType) ? record.discountType : 'NONE';
    return {
      id: Math.max(1, toInt(record.id, 1)),
      ownerId: uid,
      jobId: Math.max(1, toInt(record.jobId, 1)),
      serviceId: record.serviceId ? Math.max(1, toInt(record.serviceId, 1)) : null,
      serviceNameSnapshot: clipStr(record.serviceNameSnapshot || 'Service', 200) || 'Service',
      hsnSac: clipStr(record.hsnSac, 20),
      pricingTypeSnapshot: pType,
      qty: toNum(record.qty, 1),
      sqft: toNum(record.sqft, 0),
      rate: toNum(record.rate, 0),
      grossAmount: toNum(record.grossAmount, toNum(record.amount, 0)),
      discountType: dType,
      discountValue: toNum(record.discountValue, 0),
      discountAmount: toNum(record.discountAmount, 0),
      amount: toNum(record.amount, 0),
      segment: clipStr(record.segment, 20),
      notes: clipStr(record.notes, 500),
      createdBy,
      createdAt,
      updatedAt,
    };
  }

  if (storeName === 'invoices') {
    const validDisc = ['NONE', 'PERCENT', 'FLAT'];
    const validTax = ['INCLUSIVE', 'EXCLUSIVE', 'NONE'];
    const validPayStatus = ['UNPAID', 'PARTIAL', 'PAID', 'VOID'];
    const dType = validDisc.includes(record.discountType) ? record.discountType : 'NONE';
    const tMode = validTax.includes(record.taxMode) ? record.taxMode : 'INCLUSIVE';
    const pStatus = validPayStatus.includes(record.paymentStatus) ? record.paymentStatus : 'UNPAID';
    const items = Array.isArray(record.itemsSnapshot)
      ? record.itemsSnapshot.slice(0, 100).map((it) => stripUndefinedDeep(it && typeof it === 'object' ? it : {}))
      : [];
    return {
      id: Math.max(1, toInt(record.id, 1)),
      ownerId: uid,
      invoiceNo: clipStr(record.invoiceNo || '2020', 40) || '2020',
      jobId: record.jobId ? Math.max(1, toInt(record.jobId, 1)) : null,
      jobNoSnapshot: clipStr(record.jobNoSnapshot, 40),
      odometerSnapshot: clipStr(record.odometerSnapshot, 30),
      customerId: Math.max(1, toInt(record.customerId, 1)),
      vehicleId: record.vehicleId ? Math.max(1, toInt(record.vehicleId, 1)) : null,
      invoiceDate: clipStr(record.invoiceDate, 20),
      customerSnapshot: trimMap(record.customerSnapshot || {}, 15),
      vehicleSnapshot: record.vehicleSnapshot ? trimMap(record.vehicleSnapshot, 12) : null,
      itemsSnapshot: items,
      grossSubtotal: toNum(record.grossSubtotal, toNum(record.subtotal, 0)),
      lineDiscountTotal: toNum(record.lineDiscountTotal, 0),
      subtotal: toNum(record.subtotal, 0),
      discountType: dType,
      discountValue: toNum(record.discountValue, 0),
      discountAmount: toNum(record.discountAmount, 0),
      taxableValue: toNum(record.taxableValue, 0),
      taxMode: tMode,
      taxRate: toNum(record.taxRate, 0),
      taxAmount: toNum(record.taxAmount, 0),
      roundOff: toNum(record.roundOff, 0),
      grandTotal: toNum(record.grandTotal, 0),
      paidAmount: toNum(record.paidAmount, 0),
      balance: toNum(record.balance, 0),
      paymentStatus: pStatus,
      voidReason: clipStr(record.voidReason, 400),
      voidedAt: optClipStr(record.voidedAt, 40),
      isDeleted: toBool(record.isDeleted, false),
      createdBy,
      createdAt,
      updatedAt,
    };
  }

  if (storeName === 'payments') {
    const mode = record.mode === 'UPI' ? 'UPI' : 'CASH';
    const refVal = clipStr(record.upiRef ?? record.refNo ?? record.reference ?? '', 120);
    const notesVal = clipStr(record.reason ?? record.notes ?? '', 400);
    const paidAtVal = clipStr(record.paidAt || record.paidOn || new Date().toISOString(), 40);
    const isRefundVal = record.type === 'REFUND' || toBool(record.isRefund, false);
    return {
      id: Math.max(1, toInt(record.id, 1)),
      ownerId: uid,
      invoiceId: Math.max(1, toInt(record.invoiceId, 1)),
      amount: toNum(record.amount, 0),
      mode,
      reference: refVal,
      refNo: refVal,
      notes: notesVal,
      paidAt: paidAtVal,
      paidOn: paidAtVal,
      isSplit: toBool(record.isSplit, false),
      isRefund: isRefundVal,
      createdBy: clipStr(record.receivedBy || createdBy, 40) || createdBy,
      createdAt,
      updatedAt,
    };
  }

  if (storeName === 'settings') {
    const validTax = ['INCLUSIVE', 'EXCLUSIVE', 'NONE'];
    const tMode = validTax.includes(record.taxMode) ? record.taxMode : 'INCLUSIVE';
    return {
      id: 1,
      ownerId: uid,
      legalName: clipStr(record.legalName || DEFAULT_SETTINGS.legalName, 160),
      businessName: clipStr(record.businessName || DEFAULT_SETTINGS.businessName, 160),
      address: clipStr(record.address, 500),
      phone: clipStr(record.phone, 80),
      stateCode: clipStr(record.stateCode, 10),
      panNo: clipStr(record.panNo, 20),
      gstNo: clipStr(record.gstNo, 20),
      defaultHsnSac: clipStr(record.defaultHsnSac || '998729', 20),
      upiId: clipStr(record.upiId, 120),
      invoicePrefix: clipStr(record.invoicePrefix, 16),
      jobPrefix: clipStr(record.jobPrefix, 16),
      numberingStyle: clipStr(record.numberingStyle || 'PLAIN', 20),
      counters: trimMap(record.counters || {}, 50),
      taxMode: tMode,
      taxRate: Math.min(50, Math.max(0, toNum(record.taxRate, 18))),
      footerText: clipStr(record.footerText, 400),
      adminPinHash: clipStr(record.adminPinHash, 128),
      staffPinHash: clipStr(record.staffPinHash, 128),
      catalogVersion: toNum(record.catalogVersion, 0),
      lastBackupAt: optClipStr(record.lastBackupAt, 40),
      createdBy,
      createdAt,
      updatedAt,
    };
  }

  if (storeName === 'auditLog') {
    return {
      id: Math.max(1, toInt(record.id, 1)),
      ownerId: uid,
      entity: clipStr(record.entity || 'app', 40),
      entityId:
        record.entityId === undefined || record.entityId === null
          ? null
          : typeof record.entityId === 'number'
            ? toInt(record.entityId, 0)
            : clipStr(record.entityId, 64),
      action: clipStr(record.action || 'UPDATE', 30),
      oldValue: record.oldValue && typeof record.oldValue === 'object' ? trimMap(record.oldValue, 60) : null,
      newValue: record.newValue && typeof record.newValue === 'object' ? trimMap(record.newValue, 60) : null,
      by: clipStr(record.by || 'ADMIN', 40),
      at: clipStr(record.at || new Date().toISOString(), 40),
      createdAt: serverTimestamp(),
    };
  }

  throw new Error(`Unknown store: ${storeName}`);
}

function hydrateRecordData(storeName, id, data) {
  const base = {
    ...data,
    id,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt || data.createdAt),
  };
  if (storeName === 'payments') {
    base.upiRef = data.upiRef ?? data.refNo ?? data.reference ?? '';
    base.type = data.type ?? (data.isRefund ? 'REFUND' : 'PAYMENT');
    base.reason = data.reason ?? data.notes ?? '';
    base.receivedBy = data.receivedBy ?? data.createdBy ?? '';
    base.paidAt = data.paidAt || data.paidOn || base.createdAt;
  }
  return base;
}

function hydrateDoc(storeName, docSnap) {
  const data = docSnap.data();
  const id = storeName === 'settings' ? 1 : Number(data.id ?? docSnap.id);
  rawTimestamps[storeName].set(id, {
    createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
    updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
  });
  return hydrateRecordData(storeName, id, data);
}

function requireUid() {
  if (!currentUid) throw new Error('AUTH_REQUIRED');
  return currentUid;
}

async function allocateIds(uid, storeCounts) {
  const path = `users/${uid}/meta/counters`;
  const ref = userDoc(uid, 'meta', 'counters');
  try {
    return await fsRunTransaction(firestoreDb, async (t) => {
      const snap = await t.get(ref);
      const data = snap.exists() ? snap.data() : null;
      const nextIds = { ...(data?.nextIds || {}) };
      const allocated = {};
      for (const [storeName, count] of Object.entries(storeCounts)) {
        if (!count || count <= 0) continue;
        const start = Math.max(1, toInt(nextIds[storeName], 1));
        allocated[storeName] = [];
        for (let i = 0; i < count; i += 1) {
          allocated[storeName].push(start + i);
        }
        nextIds[storeName] = start + count;
      }
      if (!snap.exists()) {
        t.set(ref, {
          ownerId: uid,
          nextIds,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        t.update(ref, {
          nextIds,
          updatedAt: serverTimestamp(),
        });
      }
      return allocated;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function resolveCreatedAtTs(uid, storeName, key) {
  const cachedTs = rawTimestamps[storeName]?.get(key)?.createdAt;
  if (cachedTs instanceof Timestamp) return cachedTs;
  try {
    const snap = await getDoc(userDoc(uid, storeName, docKeyForStore(storeName, key)));
    if (snap.exists()) {
      const ts = snap.data()?.createdAt;
      if (ts instanceof Timestamp) {
        const prev = rawTimestamps[storeName]?.get(key) || {};
        rawTimestamps[storeName]?.set(key, { ...prev, createdAt: ts });
        return ts;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}/${storeName}/${docKeyForStore(storeName, key)}`);
  }
  return null;
}

async function ensureCloudSeeded(uid) {
  const settingsRef = userDoc(uid, 'settings', 'main');
  let settingsSnap;
  try {
    settingsSnap = await getDoc(settingsRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}/settings/main`);
  }

  const now = new Date().toISOString();
  if (!settingsSnap.exists()) {
    const fyCode = getFinancialYearCode(now);
    const counters = {
      [fyCode]: {
        invoice: DEFAULT_INVOICE_START - 1,
        job: DEFAULT_JOB_START - 1,
      },
    };
    const batch = writeBatch(firestoreDb);
    const settingsPayload = sanitizeRecord(
      'settings',
      {
        ...structuredClone(DEFAULT_SETTINGS),
        counters,
        catalogVersion: OFFICIAL_PRICE_LIST_VERSION,
        createdBy: 'SYSTEM',
      },
      uid,
      { isCreate: true }
    );
    batch.set(settingsRef, settingsPayload);

    const svcIds = SEED_SERVICES.map((_, idx) => idx + 1);
    for (let i = 0; i < SEED_SERVICES.length; i += 1) {
      const svcId = svcIds[i];
      const svcRef = userDoc(uid, 'services', svcId);
      batch.set(
        svcRef,
        sanitizeRecord(
          'services',
          {
            ...structuredClone(SEED_SERVICES[i]),
            id: svcId,
            isDeleted: false,
            createdBy: 'SYSTEM',
          },
          uid,
          { isCreate: true }
        )
      );
    }

    const metaRef = userDoc(uid, 'meta', 'counters');
    batch.set(metaRef, {
      ownerId: uid,
      nextIds: {
        services: SEED_SERVICES.length + 1,
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/settings/main`);
    }
    return;
  }

  // Ensure meta/counters exists even if settings/main existed.
  const metaRef = userDoc(uid, 'meta', 'counters');
  try {
    const metaSnap = await getDoc(metaRef);
    if (!metaSnap.exists()) {
      await setDoc(metaRef, {
        ownerId: uid,
        nextIds: {},
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/meta/counters`);
  }
}

function attachRealtimeListeners(uid) {
  detachRealtimeListeners();

  // Settings doc listener
  const sRef = userDoc(uid, 'settings', 'main');
  unsubscribers.push(
    onSnapshot(
      sRef,
      (snap) => {
        if (!snap.exists()) return;
        const hydrated = hydrateDoc('settings', snap);
        cache.settings.set(1, hydrated);
        emitCloudSync('settings');
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/settings/main`)
    )
  );

  // Scoped collection listeners
  for (const storeName of LIST_STORES) {
    const q = query(
      userCol(uid, storeName),
      where('ownerId', '==', uid),
      limit(STORE_LIMITS[storeName] || 1000)
    );
    unsubscribers.push(
      onSnapshot(
        q,
        (snap) => {
          const map = new Map();
          const tsMap = new Map();
          snap.forEach((docSnap) => {
            const data = docSnap.data();
            const id = Number(data.id ?? docSnap.id);
            const prevCached = cache[storeName]?.get(id);
            const prevRawTs = rawTimestamps[storeName]?.get(id);
            const nextUpdatedTs = data.updatedAt instanceof Timestamp ? data.updatedAt : null;
            if (prevCached && prevCached.updatedAt && !prevRawTs?.updatedAt && nextUpdatedTs) {
              resolvedOptimisticIso[storeName]?.set(id, prevCached.updatedAt);
            }
            tsMap.set(id, {
              createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
              updatedAt: nextUpdatedTs,
            });
            map.set(id, hydrateRecordData(storeName, id, data));
          });
          cache[storeName] = map;
          rawTimestamps[storeName] = tsMap;
          emitCloudSync(storeName);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/${storeName}`)
      )
    );
  }
}

function detachRealtimeListeners() {
  for (const unsub of unsubscribers) {
    try {
      unsub();
    } catch {
      // Ignore cleanup errors
    }
  }
  unsubscribers = [];
}

export async function setCloudUser(uid) {
  if (!uid) {
    clearCloudUser();
    return;
  }
  if (currentUid === uid && readyPromise) {
    return readyPromise;
  }
  detachRealtimeListeners();
  resetCache();
  currentUid = uid;

  readyPromise = (async () => {
    await ensureCloudSeeded(uid);

    // Initial bounded fetch so cache is populated immediately.
    const sSnap = await getDoc(userDoc(uid, 'settings', 'main')).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `users/${uid}/settings/main`)
    );
    if (sSnap.exists()) {
      cache.settings.set(1, hydrateDoc('settings', sSnap));
    }

    await Promise.all(
      LIST_STORES.map(async (storeName) => {
        const path = `users/${uid}/${storeName}`;
        const q = query(
          userCol(uid, storeName),
          where('ownerId', '==', uid),
          limit(STORE_LIMITS[storeName] || 1000)
        );
        try {
          const snap = await getDocs(q);
          const map = new Map();
          const tsMap = new Map();
          snap.forEach((docSnap) => {
            const data = docSnap.data();
            const id = Number(data.id ?? docSnap.id);
            tsMap.set(id, {
              createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
              updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
            });
            map.set(id, hydrateRecordData(storeName, id, data));
          });
          cache[storeName] = map;
          rawTimestamps[storeName] = tsMap;
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, path);
        }
      })
    );

    attachRealtimeListeners(uid);
  })();

  try {
    await readyPromise;
  } catch (err) {
    readyPromise = null;
    throw err;
  }
}

export function clearCloudUser() {
  detachRealtimeListeners();
  resetCache();
  currentUid = null;
  readyPromise = null;
}

export async function refreshFromCloud() {
  const uid = requireUid();
  readyPromise = null;
  await setCloudUser(uid);
}

export function isCloudReady() {
  return Boolean(currentUid && readyPromise);
}

export async function openDatabase() {
  if (currentUid && readyPromise) {
    await readyPromise;
  }
  return true;
}

export async function syncOfficialPriceList({ overwriteExisting = false } = {}) {
  const uid = requireUid();
  if (readyPromise) await readyPromise;

  const existingServices = Array.from(cache.services.values());
  const byName = new Map(existingServices.map((s) => [String(s.name || '').trim().toLowerCase(), s]));
  const toCreate = [];
  const toUpdate = [];

  for (const svc of SEED_SERVICES) {
    const match = byName.get(svc.name.trim().toLowerCase());
    if (!match) {
      toCreate.push(svc);
    } else if (overwriteExisting || (Number(match.basePrice || 0) === 0 && Object.values(match.segmentPrices || {}).every((v) => Number(v || 0) === 0))) {
      toUpdate.push({ match, svc });
    }
  }

  let newIds = [];
  if (toCreate.length > 0) {
    const alloc = await allocateIds(uid, { services: toCreate.length });
    newIds = alloc.services || [];
  }

  const batch = writeBatch(firestoreDb);
  const nowIso = new Date().toISOString();
  for (let i = 0; i < toCreate.length; i += 1) {
    const id = newIds[i];
    const payload = { ...structuredClone(toCreate[i]), id, isDeleted: false, createdBy: 'SYSTEM' };
    batch.set(userDoc(uid, 'services', id), sanitizeRecord('services', payload, uid, { isCreate: true }));
    cache.services.set(id, { ...payload, createdAt: nowIso, updatedAt: nowIso });
  }
  for (const { match, svc } of toUpdate) {
    const existingTs = rawTimestamps.services.get(match.id)?.createdAt || null;
    const payload = { ...match, ...structuredClone(svc), id: match.id, isActive: true, isDeleted: false };
    batch.set(userDoc(uid, 'services', match.id), sanitizeRecord('services', payload, uid, { isCreate: false, existingCreatedAtTs: existingTs }));
    cache.services.set(match.id, { ...payload, updatedAt: nowIso });
  }

  const settings = cache.settings.get(1);
  if (settings) {
    const existingTs = rawTimestamps.settings.get(1)?.createdAt || null;
    const nextSettings = { ...settings, catalogVersion: OFFICIAL_PRICE_LIST_VERSION };
    batch.set(userDoc(uid, 'settings', 'main'), sanitizeRecord('settings', nextSettings, uid, { isCreate: false, existingCreatedAtTs: existingTs }));
    cache.settings.set(1, { ...nextSettings, updatedAt: nowIso });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/services`);
  }
  return { added: toCreate.length, updated: toUpdate.length };
}

export async function get(storeName, id) {
  requireUid();
  if (readyPromise) await readyPromise;
  const key = storeName === 'settings' ? 1 : Number(id);
  const rec = cache[storeName]?.get(key);
  return rec ? structuredClone(rec) : undefined;
}

export async function getAll(storeName) {
  requireUid();
  if (readyPromise) await readyPromise;
  const values = Array.from(cache[storeName]?.values() || []);
  return values.map((v) => structuredClone(v));
}

export async function queryByIndex(storeName, indexName, value) {
  requireUid();
  if (readyPromise) await readyPromise;
  const values = Array.from(cache[storeName]?.values() || []);
  return values.filter((item) => item[indexName] === value).map((v) => structuredClone(v));
}

export async function add(storeName, record, actorRole = 'ADMIN') {
  const uid = requireUid();
  if (readyPromise) await readyPromise;

  const allocCounts = { [storeName]: 1 };
  if (storeName !== 'auditLog') allocCounts.auditLog = 1;
  const allocated = await allocateIds(uid, allocCounts);
  const id = allocated[storeName][0];
  const nowIso = new Date().toISOString();

  const localPayload = {
    ...record,
    id,
    ownerId: uid,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: record.createdBy || actorRole,
  };

  const batch = writeBatch(firestoreDb);
  batch.set(
    userDoc(uid, storeName, docKeyForStore(storeName, id)),
    sanitizeRecord(storeName, localPayload, uid, { isCreate: true })
  );

  if (storeName !== 'auditLog') {
    const auditId = allocated.auditLog[0];
    const auditPayload = {
      id: auditId,
      ownerId: uid,
      entity: storeName,
      entityId: id,
      action: 'CREATE',
      oldValue: null,
      newValue: { ...localPayload },
      by: actorRole,
      at: nowIso,
    };
    batch.set(userDoc(uid, 'auditLog', auditId), sanitizeRecord('auditLog', auditPayload, uid, { isCreate: true }));
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/${storeName}/${id}`);
  }

  cache[storeName].set(id, structuredClone(localPayload));
  resolvedOptimisticIso[storeName]?.set(id, nowIso);
  return structuredClone(localPayload);
}

export async function update(storeName, record, actorRole = 'ADMIN', expectedUpdatedAt = null) {
  const uid = requireUid();
  if (readyPromise) await readyPromise;

  const key = storeName === 'settings' ? 1 : Number(record.id);
  const existing = cache[storeName]?.get(key);
  if (!existing) {
    throw new Error('RECORD_NOT_FOUND');
  }
  const reconciledIso = resolvedOptimisticIso[storeName]?.get(key);
  if (
    expectedUpdatedAt &&
    existing.updatedAt &&
    existing.updatedAt !== expectedUpdatedAt &&
    expectedUpdatedAt !== reconciledIso
  ) {
    throw new Error('CONFLICT_UPDATED');
  }

  const nowIso = new Date().toISOString();
  const next = {
    ...existing,
    ...record,
    id: key,
    ownerId: uid,
    createdAt: existing.createdAt,
    updatedAt: nowIso,
  };
  const existingCreatedAtTs = await resolveCreatedAtTs(uid, storeName, key);

  const batch = writeBatch(firestoreDb);
  batch.set(
    userDoc(uid, storeName, docKeyForStore(storeName, key)),
    sanitizeRecord(storeName, next, uid, { isCreate: false, existingCreatedAtTs })
  );

  if (storeName !== 'auditLog') {
    const allocated = await allocateIds(uid, { auditLog: 1 });
    const auditId = allocated.auditLog[0];
    const auditPayload = {
      id: auditId,
      ownerId: uid,
      entity: storeName,
      entityId: key,
      action: 'UPDATE',
      oldValue: { ...existing },
      newValue: { ...next },
      by: actorRole,
      at: nowIso,
    };
    batch.set(userDoc(uid, 'auditLog', auditId), sanitizeRecord('auditLog', auditPayload, uid, { isCreate: true }));
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/${storeName}/${docKeyForStore(storeName, key)}`);
  }

  cache[storeName].set(key, structuredClone(next));
  resolvedOptimisticIso[storeName]?.set(key, nowIso);
  return structuredClone(next);
}

export async function logAudit({ entity, entityId, action, oldValue = null, newValue = null, by = 'ADMIN' }) {
  const uid = requireUid();
  if (readyPromise) await readyPromise;
  const allocated = await allocateIds(uid, { auditLog: 1 });
  const id = allocated.auditLog[0];
  const nowIso = new Date().toISOString();
  const payload = {
    id,
    ownerId: uid,
    entity,
    entityId,
    action,
    oldValue,
    newValue,
    by,
    at: nowIso,
  };
  try {
    await setDoc(userDoc(uid, 'auditLog', id), sanitizeRecord('auditLog', payload, uid, { isCreate: true }));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/auditLog/${id}`);
  }
  cache.auditLog.set(id, { ...payload, createdAt: nowIso, updatedAt: nowIso });
  return id;
}

export async function remove(storeName, id, actorRole = 'ADMIN') {
  const uid = requireUid();
  if (readyPromise) await readyPromise;

  const key = Number(id);
  const existing = cache[storeName]?.get(key);
  if (!existing) return;

  const batch = writeBatch(firestoreDb);
  batch.delete(userDoc(uid, storeName, key));

  if (storeName !== 'auditLog') {
    const allocated = await allocateIds(uid, { auditLog: 1 });
    const auditId = allocated.auditLog[0];
    const nowIso = new Date().toISOString();
    const auditPayload = {
      id: auditId,
      ownerId: uid,
      entity: storeName,
      entityId: key,
      action: 'DELETE',
      oldValue: { ...existing },
      newValue: null,
      by: actorRole,
      at: nowIso,
    };
    batch.set(userDoc(uid, 'auditLog', auditId), sanitizeRecord('auditLog', auditPayload, uid, { isCreate: true }));
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/${storeName}/${key}`);
  }

  cache[storeName].delete(key);
  rawTimestamps[storeName].delete(key);
}

// ---- Document Numbering Helpers ----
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
    const allInvoices = await tx.objectStore('invoices').getAll();
    for (const inv of allInvoices) {
      const n = extractDocSeq(inv.invoiceNo);
      if (n > maxSeq) maxSeq = n;
    }
  } else if (type === 'job') {
    if (tx.objectStoreNames.contains('jobs')) {
      const allJobs = await tx.objectStore('jobs').getAll();
      for (const job of allJobs) {
        const n = extractDocSeq(job.jobNo);
        if (n > maxSeq) maxSeq = n;
      }
    }
    if (tx.objectStoreNames.contains('invoices')) {
      const allInvoices = await tx.objectStore('invoices').getAll();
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
  const settings = await settingsStore.get(1);
  if (!settings) return;
  const counters = { ...(settings.counters || {}) };
  const fyCounters = { ...(counters[fyCode] || { invoice: 0, job: 0 }) };
  if (seq > Number(fyCounters[type] || 0)) {
    fyCounters[type] = seq;
    counters[fyCode] = fyCounters;
    await settingsStore.put({
      ...settings,
      counters,
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function nextDocNumberInTx(tx, type, fyCode) {
  const settingsStore = tx.objectStore('settings');
  const settings = await settingsStore.get(1);
  const counters = { ...(settings?.counters || {}) };
  const fyCounters = { ...(counters[fyCode] || { invoice: 0, job: 0 }) };
  const prefix = String(
    type === 'invoice' ? settings?.invoicePrefix ?? '' : settings?.jobPrefix ?? ''
  ).trim();
  const minPrev = type === 'invoice' ? DEFAULT_INVOICE_START - 1 : DEFAULT_JOB_START - 1;
  const maxUsedSeq = await getMaxUsedDocSeqInTx(tx, type);
  const nextSeq = Math.max(Number(fyCounters[type] || 0), minPrev, maxUsedSeq) + 1;
  fyCounters[type] = nextSeq;
  counters[fyCode] = fyCounters;
  await settingsStore.put({
    ...settings,
    counters,
    updatedAt: new Date().toISOString(),
  });
  if (!prefix) return String(nextSeq);
  const padded = String(nextSeq).padStart(4, '0');
  return `${prefix}-${fyCode}-${padded}`;
}

export { extractDocSeq };

// Serialized atomic batch transaction matching the IndexedDB transaction callback shape.
export async function runTransaction(storeNames, _mode, callback) {
  const uid = requireUid();
  if (readyPromise) await readyPromise;

  const exec = async () => {
    const allowedSet = new Set(storeNames);
    const pendingWrites = [];
    const working = new Map();
    for (const s of storeNames) {
      working.set(s, new Map(Array.from(cache[s]?.entries() || []).map(([k, v]) => [k, structuredClone(v)])));
    }

    const tx = {
      objectStoreNames: {
        contains: (name) => allowedSet.has(name),
      },
      objectStore: (storeName) => ({
        get: async (id) => {
          const key = storeName === 'settings' ? 1 : Number(id);
          const rec = working.get(storeName)?.get(key);
          return rec ? structuredClone(rec) : undefined;
        },
        getAll: async () => {
          const list = Array.from(working.get(storeName)?.values() || []);
          return list.map((v) => structuredClone(v));
        },
        add: async (record) => {
          const alloc = await allocateIds(uid, { [storeName]: 1 });
          const id = alloc[storeName][0];
          const nowIso = new Date().toISOString();
          const payload = {
            ...record,
            id,
            ownerId: uid,
            createdAt: record.createdAt || nowIso,
            updatedAt: nowIso,
          };
          working.get(storeName)?.set(id, structuredClone(payload));
          pendingWrites.push({ op: 'create', storeName, id, payload });
          return id;
        },
        put: async (record) => {
          const key = storeName === 'settings' ? 1 : Number(record.id);
          const exists = working.get(storeName)?.has(key);
          const nowIso = new Date().toISOString();
          const payload = {
            ...record,
            id: key,
            ownerId: uid,
            updatedAt: nowIso,
          };
          working.get(storeName)?.set(key, structuredClone(payload));
          pendingWrites.push({ op: exists ? 'update' : 'create', storeName, id: key, payload });
          return key;
        },
        delete: async (id) => {
          const key = Number(id);
          working.get(storeName)?.delete(key);
          pendingWrites.push({ op: 'delete', storeName, id: key });
        },
      }),
    };

    const reqHelper = (val) => Promise.resolve(val);
    const result = await callback(tx, reqHelper);

    if (pendingWrites.length > 0) {
      const batch = writeBatch(firestoreDb);
      for (const w of pendingWrites) {
        const ref = userDoc(uid, w.storeName, docKeyForStore(w.storeName, w.id));
        if (w.op === 'delete') {
          batch.delete(ref);
        } else {
          const existingTs =
            w.op === 'update'
              ? await resolveCreatedAtTs(uid, w.storeName, w.id)
              : null;
          batch.set(
            ref,
            sanitizeRecord(w.storeName, w.payload, uid, {
              isCreate: w.op === 'create',
              existingCreatedAtTs: existingTs,
            })
          );
        }
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}/batch`);
      }

      // Sync local cache after commit succeeds.
      for (const w of pendingWrites) {
        if (w.op === 'delete') {
          cache[w.storeName]?.delete(w.id);
          rawTimestamps[w.storeName]?.delete(w.id);
          resolvedOptimisticIso[w.storeName]?.delete(w.id);
        } else {
          cache[w.storeName]?.set(w.id, structuredClone(w.payload));
          if (w.payload?.updatedAt) {
            resolvedOptimisticIso[w.storeName]?.set(w.id, w.payload.updatedAt);
          }
        }
      }
    }

    return result;
  };

  const p = txChain.then(exec, exec);
  txChain = p.catch(() => {});
  return p;
}

// ---- One-Time Legacy IndexedDB Migration Helper ----
export async function detectLegacyLocalData() {
  if (typeof indexedDB === 'undefined') return { exists: false, counts: {} };
  try {
    if (typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      if (!dbs.some((d) => d.name === LEGACY_DB_NAME)) {
        return { exists: false, counts: {} };
      }
    }
    const idb = await new Promise((resolve, reject) => {
      const req = indexedDB.open(LEGACY_DB_NAME);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const counts = {};
    let totalUserRecords = 0;
    for (const store of ['customers', 'vehicles', 'jobs', 'invoices', 'payments']) {
      if (!idb.objectStoreNames.contains(store)) continue;
      const count = await new Promise((resolve) => {
        const r = idb.transaction([store], 'readonly').objectStore(store).count();
        r.onsuccess = () => resolve(r.result || 0);
        r.onerror = () => resolve(0);
      });
      counts[store] = count;
      totalUserRecords += count;
    }
    idb.close();
    return { exists: totalUserRecords > 0, counts };
  } catch {
    return { exists: false, counts: {} };
  }
}

export async function importLegacyLocalData() {
  const uid = requireUid();
  if (readyPromise) await readyPromise;
  if (typeof indexedDB === 'undefined') {
    throw new Error('Local IndexedDB not available on this browser.');
  }
  const idb = await new Promise((resolve, reject) => {
    const req = indexedDB.open(LEGACY_DB_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  const readStore = (store) =>
    new Promise((resolve) => {
      if (!idb.objectStoreNames.contains(store)) {
        resolve([]);
        return;
      }
      const r = idb.transaction([store], 'readonly').objectStore(store).getAll();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => resolve([]);
    });

  const importedCounts = {};
  const maxIds = {};
  const ops = [];

  for (const storeName of ALL_STORES) {
    const rows = await readStore(storeName);
    if (!rows.length) continue;
    if (storeName === 'settings') {
      const legacySettings = rows[0];
      if (legacySettings) {
        const existingTs = rawTimestamps.settings.get(1)?.createdAt || null;
        ops.push({
          ref: userDoc(uid, 'settings', 'main'),
          data: sanitizeRecord('settings', { ...legacySettings, id: 1 }, uid, {
            isCreate: !existingTs,
            existingCreatedAtTs: existingTs,
          }),
          storeName,
          id: 1,
          local: { ...legacySettings, id: 1, ownerId: uid },
        });
      }
      continue;
    }
    importedCounts[storeName] = rows.length;
    let maxId = 0;
    for (const row of rows) {
      const id = Math.max(1, toInt(row.id, 1));
      if (id > maxId) maxId = id;
      const existingTs = rawTimestamps[storeName]?.get(id)?.createdAt || null;
      ops.push({
        ref: userDoc(uid, storeName, id),
        data: sanitizeRecord(storeName, { ...row, id }, uid, {
          isCreate: !existingTs,
          existingCreatedAtTs: existingTs,
        }),
        storeName,
        id,
        local: { ...row, id, ownerId: uid },
      });
    }
    maxIds[storeName] = maxId;
  }

  idb.close();

  // Commit in chunks of 400 to stay well below Firestore's 500-write batch limit.
  for (let i = 0; i < ops.length; i += 400) {
    const chunk = ops.slice(i, i + 400);
    const batch = writeBatch(firestoreDb);
    for (const op of chunk) {
      batch.set(op.ref, op.data);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/migration`);
    }
    for (const op of chunk) {
      cache[op.storeName]?.set(op.id, structuredClone(op.local));
    }
  }

  // Advance meta/counters past every imported numeric ID.
  if (Object.keys(maxIds).length > 0) {
    const metaRef = userDoc(uid, 'meta', 'counters');
    try {
      await fsRunTransaction(firestoreDb, async (t) => {
        const snap = await t.get(metaRef);
        const curNext = { ...(snap.exists() ? snap.data().nextIds || {} : {}) };
        for (const [storeName, maxId] of Object.entries(maxIds)) {
          curNext[storeName] = Math.max(toInt(curNext[storeName], 1), maxId + 1);
        }
        if (!snap.exists()) {
          t.set(metaRef, { ownerId: uid, nextIds: curNext, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        } else {
          t.update(metaRef, { nextIds: curNext, updatedAt: serverTimestamp() });
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/meta/counters`);
    }
  }

  await refreshFromCloud();
  return importedCounts;
}
