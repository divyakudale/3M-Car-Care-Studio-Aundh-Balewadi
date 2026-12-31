// Admin-only Settings screen (Spec §8.9, §12).
import * as db from './db.js';
import { hashPin, isAdmin } from './auth.js';
import { DEFAULT_INVOICE_START, DEFAULT_JOB_START, TAX_MODES, getFinancialYearCode, isValidPin } from './models.js';
import { el, clearNode, toast, withSubmitLock } from './ui.js';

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

  const settings = await db.get('settings', 1);
  const fyCode = getFinancialYearCode();
  const rawCounters = settings.counters?.[fyCode] || { invoice: 0, job: 0 };
  const currentCounters = {
    invoice: Math.max(Number(rawCounters.invoice || 0), DEFAULT_INVOICE_START - 1),
    job: Math.max(Number(rawCounters.job || 0), DEFAULT_JOB_START - 1),
  };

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
      const latest = await db.get('settings', 1);
      const latestFy = latest.counters?.[fyCode] || { invoice: 0, job: 0 };
      if (!Number.isInteger(nextInv) || nextInv < latestFy.invoice + 1) {
        toast(`Next invoice number must be at least ${latestFy.invoice + 1}.`, 'error');
        return;
      }
      if (!Number.isInteger(nextJob) || nextJob < latestFy.job + 1) {
        toast(`Next job number must be at least ${latestFy.job + 1}.`, 'error');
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
}
