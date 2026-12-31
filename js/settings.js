// Admin-only Settings screen (Spec §8.9, §12).
import * as db from './db.js';
import { hashPin, isAdmin, signOutCloudAccount } from './auth.js';
import { getCurrentFirebaseUser } from './firebaseClient.js';
import {
  DEFAULT_INVOICE_START,
  DEFAULT_JOB_START,
  SEGMENTS,
  SEGMENT_LABELS,
  TAX_MODES,
  formatSegmentLabel,
  getFinancialYearCode,
  isValidPin,
} from './models.js';
import {
  getCustomCarModels,
  saveCustomCarModel,
  removeCustomCarModel,
  getAllCarCompanies,
} from './carModels.js';
import { el, clearNode, toast, confirmDialog, withSubmitLock } from './ui.js';

export async function renderSettings(container) {
  clearNode(container);

  if (!isAdmin()) {
    container.appendChild(
      el('div', { className: 'surface-card' }, [
        el('h2', { className: 'section-title', text: 'Access Restricted' }),
        el('p', {
          className: 'muted-meta',
          text: 'Only Admin users can view or modify studio settings.',
        }),
      ])
    );
    return;
  }

  const [settings, legacyInfo] = await Promise.all([
    db.get('settings', 1),
    db.detectLegacyLocalData(),
  ]);
  const fbUser = getCurrentFirebaseUser();
  const fyCode = getFinancialYearCode();
  const rawCounters = settings.counters?.[fyCode] || { invoice: 0, job: 0 };
  const currentCounters = {
    invoice: Math.max(Number(rawCounters.invoice || 0), DEFAULT_INVOICE_START - 1),
    job: Math.max(Number(rawCounters.job || 0), DEFAULT_JOB_START - 1),
  };

  // 0. Cloud Sync & Account Card
  const legacyParts = [];
  if (legacyInfo?.counts?.customers) legacyParts.push(`${legacyInfo.counts.customers} customer(s)`);
  if (legacyInfo?.counts?.jobs) legacyParts.push(`${legacyInfo.counts.jobs} job(s)`);
  if (legacyInfo?.counts?.invoices) legacyParts.push(`${legacyInfo.counts.invoices} invoice(s)`);

  const syncRefreshBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    text: 'Refresh from Cloud',
    onClick: async () => {
      await withSubmitLock(syncRefreshBtn, async () => {
        try {
          await db.refreshFromCloud();
          toast('Data refreshed from cloud.', 'success');
          renderSettings(container);
        } catch (err) {
          toast(`Refresh failed: ${err.message}`, 'error');
        }
      });
    },
  });

  const importLocalBtn = legacyInfo?.exists
    ? el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: 'Import Local Browser Data',
        onClick: async () => {
          const ok = await confirmDialog({
            title: 'Import Local Data to Cloud?',
            message: `Found ${legacyParts.join(', ')} stored locally in this browser. Copy them into your Google cloud account (${fbUser?.email || ''})? Existing matching IDs will be updated.`,
            confirmLabel: 'Import Now',
          });
          if (!ok) return;
          await withSubmitLock(importLocalBtn, async () => {
            try {
              await db.importLegacyLocalData();
              toast('Local browser data imported to cloud.', 'success');
              renderSettings(container);
            } catch (err) {
              toast(`Import failed: ${err.message}`, 'error');
            }
          });
        },
      })
    : null;

  const signOutBtn = el('button', {
    type: 'button',
    className: 'btn btn-ghost btn-sm',
    style: 'color: var(--status-danger);',
    text: 'Sign Out of Google',
    onClick: async () => {
      const ok = await confirmDialog({
        title: 'Sign out of Google?',
        message: 'Your data stays safely synced in the cloud. You can sign back in with the same email on any device.',
        confirmLabel: 'Sign Out',
      });
      if (ok) await signOutCloudAccount();
    },
  });

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('div', {}, [
          el('h2', { className: 'section-title', text: 'Cloud Sync & Account' }),
          el('p', {
            className: 'muted-meta',
            style: 'margin: 2px 0 0;',
            text: fbUser?.email
              ? `Synced automatically across devices using ${fbUser.email}`
              : 'Synced with your Google account',
          }),
        ]),
        el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px; align-items: center;' }, [
          syncRefreshBtn,
          importLocalBtn,
          signOutBtn,
        ]),
      ]),
    ])
  );

  // 1. Business & Tax Settings
  const legalNameIn = el('input', { type: 'text', className: 'form-input', value: settings.legalName || '', placeholder: 'e.g. K.K.AUTOSHINE' });
  const businessNameIn = el('input', { type: 'text', className: 'form-input', value: settings.businessName || '' });
  const addressIn = el('input', { type: 'text', className: 'form-input', value: settings.address || '' });
  const phoneIn = el('input', { type: 'text', className: 'form-input mono', value: settings.phone || '' });
  const stateCodeIn = el('input', { type: 'text', className: 'form-input mono', maxLength: '2', value: settings.stateCode || '27', placeholder: '27' });
  const panIn = el('input', { type: 'text', className: 'form-input mono', maxLength: '10', value: settings.panNo || '', placeholder: 'e.g. ABBFK2867K' });
  const gstIn = el('input', { type: 'text', className: 'form-input mono', value: settings.gstNo || '', placeholder: 'e.g. 27ABBFK2867K1ZZ' });
  const defaultHsnIn = el('input', { type: 'text', className: 'form-input mono', value: settings.defaultHsnSac || '998729', placeholder: '998729' });
  const upiIn = el('input', { type: 'text', className: 'form-input mono', value: settings.upiId || '', placeholder: 'e.g. studio@icici' });

  const taxModeSelect = el(
    'select',
    { className: 'form-select' },
    TAX_MODES.map((m) => el('option', { value: m, text: m }))
  );
  taxModeSelect.value = settings.taxMode || 'INCLUSIVE';

  const taxRateIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: '0',
    max: '28',
    step: '0.5',
    value: String(settings.taxRate ?? 18),
  });
  const footerIn = el('input', { type: 'text', className: 'form-input', value: settings.footerText || '' });

  const saveBusinessBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: 'Save Studio Settings',
  });

  saveBusinessBtn.addEventListener('click', async () => {
    const businessName = businessNameIn.value.trim();
    const taxRate = Number(taxRateIn.value);
    if (!businessName) {
      toast('Business name cannot be empty.', 'error');
      return;
    }
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 28) {
      toast('Tax rate must be between 0 and 28%.', 'error');
      return;
    }

    await withSubmitLock(saveBusinessBtn, async () => {
      const latest = await db.get('settings', 1);
      await db.update(
        'settings',
        {
          ...latest,
          legalName: legalNameIn.value.trim(),
          businessName,
          address: addressIn.value.trim(),
          phone: phoneIn.value.trim(),
          stateCode: stateCodeIn.value.trim(),
          panNo: panIn.value.trim().toUpperCase(),
          gstNo: gstIn.value.trim().toUpperCase(),
          defaultHsnSac: defaultHsnIn.value.trim() || '998729',
          upiId: upiIn.value.trim(),
          taxMode: taxModeSelect.value,
          taxRate,
          footerText: footerIn.value.trim(),
        },
        'ADMIN'
      );
      toast('Studio settings saved.', 'success');
    });
  });

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', text: 'Studio Details & Tax' }),
      ]),
      el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Business / Brand Name *' }),
          businessNameIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Legal / Firm Name' }),
          legalNameIn,
        ]),
        el('div', { className: 'form-field is-full' }, [
          el('label', { className: 'form-label', text: 'Address' }),
          addressIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Studio Phone(s)' }),
          phoneIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'GSTN / GST Number' }),
          gstIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'State Code' }),
          stateCodeIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'PAN' }),
          panIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Default HSN/SAC Code' }),
          defaultHsnIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'UPI ID (for invoice)' }),
          upiIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Tax Mode' }),
          taxModeSelect,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Tax Rate (%)' }),
          taxRateIn,
        ]),
        el('div', { className: 'form-field is-full' }, [
          el('label', { className: 'form-label', text: 'Invoice Footer Text' }),
          footerIn,
        ]),
      ]),
      el('div', { style: 'margin-top: 16px; display: flex; justify-content: flex-end;' }, [saveBusinessBtn]),
    ])
  );

  // 2. Document Numbering (Spec §8.9: counters can only go up)
  const invPrefixIn = el('input', { type: 'text', className: 'form-input mono', value: settings.invoicePrefix ?? '', maxLength: '8', placeholder: `Blank = plain (e.g. ${DEFAULT_INVOICE_START})` });
  const jobPrefixIn = el('input', { type: 'text', className: 'form-input mono', value: settings.jobPrefix ?? '', maxLength: '8', placeholder: `Blank = plain (e.g. ${DEFAULT_JOB_START})` });
  const nextInvIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: String(currentCounters.invoice + 1),
    value: String(currentCounters.invoice + 1),
  });
  const nextJobIn = el('input', {
    type: 'number',
    className: 'form-input mono',
    min: String(currentCounters.job + 1),
    value: String(currentCounters.job + 1),
  });

  const saveNumberingBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: 'Save Numbering',
  });

  saveNumberingBtn.addEventListener('click', async () => {
    const invPrefix = invPrefixIn.value.trim().toUpperCase();
    const jobPrefix = jobPrefixIn.value.trim().toUpperCase();
    const nextInv = Number(nextInvIn.value);
    const nextJob = Number(nextJobIn.value);

    await withSubmitLock(saveNumberingBtn, async () => {
      const [latest, allInvoices, allJobs] = await Promise.all([
        db.get('settings', 1),
        db.getAll('invoices'),
        db.getAll('jobs'),
      ]);
      const latestFy = latest.counters?.[fyCode] || { invoice: 0, job: 0 };
      const maxUsedInv = Math.max(
        Number(latestFy.invoice || 0),
        ...allInvoices.map((i) => db.extractDocSeq(i.invoiceNo))
      );
      const maxUsedJob = Math.max(
        Number(latestFy.job || 0),
        ...allJobs.map((j) => db.extractDocSeq(j.jobNo)),
        ...allInvoices.map((i) => db.extractDocSeq(i.jobNoSnapshot))
      );
      if (!Number.isInteger(nextInv) || nextInv < maxUsedInv + 1) {
        toast(`Next invoice number must be at least ${maxUsedInv + 1} (previous numbers are permanently retired).`, 'error');
        return;
      }
      if (!Number.isInteger(nextJob) || nextJob < maxUsedJob + 1) {
        toast(`Next job number must be at least ${maxUsedJob + 1} (previous numbers are permanently retired).`, 'error');
        return;
      }
      const nextCounters = {
        ...(latest.counters || {}),
        [fyCode]: { invoice: nextInv - 1, job: nextJob - 1 },
      };
      await db.update(
        'settings',
        { ...latest, invoicePrefix: invPrefix, jobPrefix: jobPrefix, counters: nextCounters },
        'ADMIN'
      );
      toast('Numbering settings updated.', 'success');
    });
  });

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', text: `Document Numbering · FY ${fyCode}` }),
      ]),
      el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Invoice Prefix (optional)' }),
          invPrefixIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Next Invoice Number (can only increase)' }),
          nextInvIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Job Prefix (optional)' }),
          jobPrefixIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Next Job Number (can only increase)' }),
          nextJobIn,
        ]),
      ]),
      el('div', { style: 'margin-top: 16px; display: flex; justify-content: flex-end;' }, [saveNumberingBtn]),
    ])
  );

  // 3. Change PINs
  const currentAdminPinIn = el('input', { type: 'password', inputMode: 'numeric', maxLength: '4', className: 'form-input mono', placeholder: 'Current Admin PIN' });
  const newAdminPinIn = el('input', { type: 'password', inputMode: 'numeric', maxLength: '4', className: 'form-input mono', placeholder: 'New 4-digit Admin PIN' });
  const newStaffPinIn = el('input', { type: 'password', inputMode: 'numeric', maxLength: '4', className: 'form-input mono', placeholder: 'Leave blank to keep unchanged' });

  const savePinsBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: 'Update PINs',
  });

  savePinsBtn.addEventListener('click', async () => {
    const curAdmin = currentAdminPinIn.value.trim();
    const newAdmin = newAdminPinIn.value.trim();
    const newStaff = newStaffPinIn.value.trim();

    if (!curAdmin) {
      toast('Enter your current Admin PIN to confirm PIN changes.', 'error');
      return;
    }

    await withSubmitLock(savePinsBtn, async () => {
      const latest = await db.get('settings', 1);
      const curHash = await hashPin(curAdmin);
      if (curHash !== latest.adminPinHash) {
        toast('Current Admin PIN is incorrect.', 'error');
        return;
      }

      let adminPinHash = latest.adminPinHash;
      let staffPinHash = latest.staffPinHash;

      if (newAdmin) {
        if (!isValidPin(newAdmin)) {
          toast('New Admin PIN must be 4 digits.', 'error');
          return;
        }
        adminPinHash = await hashPin(newAdmin);
      }

      if (newStaff) {
        if (!isValidPin(newStaff)) {
          toast('New Staff PIN must be 4 digits.', 'error');
          return;
        }
        staffPinHash = await hashPin(newStaff);
        if (staffPinHash === adminPinHash) {
          toast('Staff PIN must differ from Admin PIN.', 'error');
          return;
        }
      }

      await db.update('settings', { ...latest, adminPinHash, staffPinHash }, 'ADMIN');
      currentAdminPinIn.value = '';
      newAdminPinIn.value = '';
      newStaffPinIn.value = '';
      toast('PINs updated.', 'success');
    });
  });

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', text: 'Security PINs' }),
        el('span', {
          className: 'muted-meta',
          text: settings.staffPinHash ? 'Staff PIN is configured' : 'Staff PIN not set yet',
        }),
      ]),
      el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Current Admin PIN *' }),
          currentAdminPinIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'New Admin PIN (optional)' }),
          newAdminPinIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'New Staff PIN (optional)' }),
          newStaffPinIn,
        ]),
      ]),
      el('div', { style: 'margin-top: 16px; display: flex; justify-content: flex-end;' }, [savePinsBtn]),
    ])
  );

  // 4. Custom Vehicle Makes & Models
  const customMakeList = el('datalist', { id: 'settings-custom-make-list' });
  const customMakeIn = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'e.g. MG, VinFast, Force',
    list: 'settings-custom-make-list',
  });
  const customModelIn = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'e.g. Windsor EV, VF7',
  });
  const customSegSel = el(
    'select',
    { className: 'form-select' },
    SEGMENTS.map((s) => el('option', { value: s, text: SEGMENT_LABELS[s] || s, selected: s === 'MEDIUM' }))
  );
  customSegSel.value = 'MEDIUM';

  const customListWrap = el('div', { style: 'margin-top: 16px;' });

  function refreshCustomMakeOptions() {
    clearNode(customMakeList);
    for (const c of getAllCarCompanies()) {
      customMakeList.appendChild(el('option', { value: c }));
    }
  }

  function renderCustomCarsTable() {
    refreshCustomMakeOptions();
    clearNode(customListWrap);
    const list = getCustomCarModels();
    if (list.length === 0) {
      customListWrap.appendChild(
        el('p', {
          className: 'muted-meta',
          style: 'margin: 0;',
          text: 'No custom makes or models added yet. Add any vehicle not found in the built-in list above.',
        })
      );
      return;
    }

    customListWrap.appendChild(
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Make' }),
              el('th', { text: 'Model' }),
              el('th', { text: 'Segment' }),
              el('th', { className: 'text-right', text: 'Action' }),
            ]),
          ]),
          el(
            'tbody',
            {},
            list.map((item) =>
              el('tr', {}, [
                el('td', { style: 'font-weight: 600;', text: item.make }),
                el('td', { text: item.model }),
                el('td', { text: formatSegmentLabel(item.segment) }),
                el('td', { className: 'text-right' }, [
                  el('button', {
                    type: 'button',
                    className: 'btn btn-ghost btn-sm',
                    style: 'color: var(--status-danger);',
                    text: 'Remove',
                    onClick: () => {
                      removeCustomCarModel(item.make, item.model);
                      toast(`Removed "${item.make} ${item.model}" from custom list.`, 'success');
                      renderCustomCarsTable();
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

  const addCustomCarBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: '+ Add to List',
    onClick: () => {
      const make = customMakeIn.value.trim();
      const model = customModelIn.value.trim();
      if (!make || !model) {
        toast('Enter both vehicle make and model.', 'error');
        return;
      }
      const res = saveCustomCarModel({ make, model, segment: customSegSel.value });
      if (!res.saved) {
        toast(res.reason || 'Could not save vehicle.', 'error');
        return;
      }
      customModelIn.value = '';
      toast(
        res.added
          ? `Added "${res.entry.make} ${res.entry.model}" (${formatSegmentLabel(res.entry.segment)}).`
          : `Updated "${res.entry.make} ${res.entry.model}" (${formatSegmentLabel(res.entry.segment)}).`,
        'success'
      );
      renderCustomCarsTable();
    },
  });

  renderCustomCarsTable();

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('div', {}, [
          el('h2', { className: 'section-title', text: 'Custom Vehicle Makes & Models' }),
          el('p', {
            className: 'muted-meta',
            style: 'margin: 4px 0 0;',
            text: 'Manually add makes and models not in the default list so they auto-fill with the right segment.',
          }),
        ]),
      ]),
      el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Make *' }),
          customMakeIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Model *' }),
          customModelIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Segment *' }),
          customSegSel,
        ]),
        customMakeList,
      ]),
      el('div', { style: 'margin-top: 14px; display: flex; justify-content: flex-end;' }, [addCustomCarBtn]),
      customListWrap,
    ])
  );
}
