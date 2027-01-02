// Customers Dashboard: View, Edit, Add New (with Vehicle & GST), Delete (safe archive) (Spec §4.1, §8.3 + User Request).
import * as db from './db.js';
import { getRoleLabel, isAdmin } from './auth.js';
import {
  SEGMENTS,
  SEGMENT_LABELS,
  formatSegmentLabel,
  normalizePhone,
  normalizeRegNo,
  validateCustomerInput,
  validateVehicleInput,
} from './models.js';
import { attachCarModelAutocomplete, isKnownCarModel, saveCustomCarModel } from './carModels.js';
import { formatDateIST, formatPhoneDisplay, formatRupees } from './format.js';
import {
  el,
  clearNode,
  toast,
  openModal,
  closeModal,
  confirmDialog,
  withSubmitLock,
  renderPagination,
  renderEmptyState,
} from './ui.js';
import {
  createDialogSvgIcon,
  findDuplicateActiveVehicles,
  openDuplicateVehicleDialog,
  openVehicleModal,
  toggleVehicleActive,
  openReassignVehicleModal,
} from './vehicles.js';

const PAGE_SIZE = 20;

let listState = {
  search: '',
  filter: 'active',
  page: 1,
};

export async function findDuplicatePhoneCustomers(phone, excludeCustomerId = null) {
  const norm = normalizePhone(phone);
  if (!norm) return [];
  const matches = await db.queryByIndex('customers', 'phone', norm);
  return matches
    .filter((c) => c.id !== excludeCustomerId && c.isDeleted !== true)
    .sort((a, b) => b.id - a.id);
}

export async function findDuplicatePhoneCustomer(phone, excludeCustomerId = null) {
  const list = await findDuplicatePhoneCustomers(phone, excludeCustomerId);
  return list[0] || null;
}

function openDuplicatePhoneDialog({
  phone,
  matches,
  vehiclesByCustomerId,
  isEdit,
  vehicleSummary = '',
}) {
  return new Promise((resolve) => {
    const overlay = el('div', { className: 'modal-root', style: 'z-index: 70;' });
    let selectedCustomer = matches[0];
    const hasMultiple = matches.length > 1;

    const cleanup = (result) => {
      document.removeEventListener('keydown', onEsc);
      overlay.remove();
      resolve(result);
    };

    const onEsc = (e) => {
      if (e.key === 'Escape') cleanup({ action: 'cancel' });
    };
    document.addEventListener('keydown', onEsc);

    const recordNodes = [];
    const addVehTitleEl = el('span', { className: 'dup-choice-title' });
    const addVehDescEl = el('div', { className: 'dup-choice-desc' });
    const useExistingDescEl = el('div', { className: 'dup-choice-desc' });

    function syncSelectedLabels() {
      const name = selectedCustomer?.name || 'this customer';
      addVehTitleEl.textContent = `Add new vehicle to ${name}`;
      addVehDescEl.textContent = vehicleSummary
        ? `Attach ${vehicleSummary} to ${name}'s existing profile without duplicating the customer.`
        : `Add this vehicle under ${name}'s existing customer record.`;
      useExistingDescEl.textContent = isEdit
        ? `Discard edits and open ${name}'s existing record in the system.`
        : `Keep using ${name}'s existing record without creating a duplicate.`;
      recordNodes.forEach(({ card, radio, cust }) => {
        const active = cust.id === selectedCustomer.id;
        card.classList.toggle('is-selected', hasMultiple && active);
        if (radio) radio.checked = active;
      });
    }

    const recordList = el(
      'div',
      { className: 'dup-record-list' },
      matches.map((cust) => {
        const vehs = (vehiclesByCustomerId.get(cust.id) || []).filter((v) => v.isActive !== false);
        const vehText = vehs.length
          ? vehs.map((v) => `${v.make} ${v.model}${v.regNo ? ` (${v.regNo})` : ''}`).join(', ')
          : 'No vehicles registered yet';
        const subParts = [vehText];
        if (cust.gstNo) subParts.push(`GST: ${cust.gstNo}`);

        const radio = hasMultiple
          ? el('input', {
              type: 'radio',
              name: 'dup-existing-customer',
              className: 'dup-record-radio',
              checked: cust.id === selectedCustomer.id,
            })
          : null;

        const card = el(
          'div',
          {
            className: `dup-record-card${hasMultiple ? ' is-selectable' : ''}`,
            onClick: hasMultiple
              ? () => {
                  selectedCustomer = cust;
                  syncSelectedLabels();
                }
              : null,
          },
          [
            radio,
            el('div', { className: 'dup-record-meta' }, [
              el('div', { className: 'dup-record-head' }, [
                el('span', { className: 'dup-record-name', text: cust.name }),
                el('span', { className: 'dup-record-phone mono', text: formatPhoneDisplay(cust.phone) }),
              ]),
              el('div', { className: 'dup-record-sub', text: subParts.join(' · ') }),
            ]),
          ]
        );
        recordNodes.push({ card, radio, cust });
        return card;
      })
    );

    const choices = [];
    if (!isEdit) {
      choices.push(
        el(
          'button',
          {
            type: 'button',
            className: 'dup-choice-card is-primary',
            onClick: () => cleanup({ action: 'add_vehicle', customer: selectedCustomer }),
          },
          [
            el('span', { className: 'dup-choice-icon' }, [
              createDialogSvgIcon('M19 17h2l.64-2.54a6 6 0 0 0-5.82-7.46H8.18a6 6 0 0 0-5.82 7.46L3 17h2M7 17h10M12 10v6M9 13h6'),
            ]),
            el('div', { className: 'dup-choice-body' }, [
              el('div', { className: 'dup-choice-title-row' }, [
                addVehTitleEl,
                el('span', { className: 'dup-choice-tag', text: 'Recommended' }),
              ]),
              addVehDescEl,
            ]),
            el('span', { className: 'dup-choice-arrow', 'aria-hidden': 'true', text: '›' }),
          ]
        )
      );
    }

    choices.push(
      el(
        'button',
        {
          type: 'button',
          className: `dup-choice-card${isEdit ? ' is-primary' : ''}`,
          onClick: () => cleanup({ action: 'use_existing', customer: selectedCustomer }),
        },
        [
          el('span', { className: 'dup-choice-icon' }, [
            createDialogSvgIcon('M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8'),
          ]),
          el('div', { className: 'dup-choice-body' }, [
            el('div', { className: 'dup-choice-title-row' }, [
              el('span', {
                className: 'dup-choice-title',
                text: isEdit ? 'Go with existing record' : 'Use existing customer record',
              }),
            ]),
            useExistingDescEl,
          ]),
          el('span', { className: 'dup-choice-arrow', 'aria-hidden': 'true', text: '›' }),
        ]
      )
    );

    choices.push(
      el(
        'button',
        {
          type: 'button',
          className: 'dup-choice-card',
          onClick: () => cleanup({ action: 'create_new' }),
        },
        [
          el('span', { className: 'dup-choice-icon' }, [
            createDialogSvgIcon('M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M20 8v6M23 11h-6'),
          ]),
          el('div', { className: 'dup-choice-body' }, [
            el('div', { className: 'dup-choice-title-row' }, [
              el('span', {
                className: 'dup-choice-title',
                text: isEdit ? 'Save with shared phone number' : 'Create new customer with this number',
              }),
            ]),
            el('div', {
              className: 'dup-choice-desc',
              text: isEdit
                ? 'Keep editing and allow both customer records to share this phone number.'
                : 'Register a separate customer account using the same phone number (e.g. family or company fleet).',
            }),
          ]),
          el('span', { className: 'dup-choice-arrow', 'aria-hidden': 'true', text: '›' }),
        ]
      )
    );

    syncSelectedLabels();

    const alertText =
      matches.length === 1
        ? `The phone number ${formatPhoneDisplay(phone)} is already registered to an existing customer. How would you like to proceed?`
        : `The phone number ${formatPhoneDisplay(phone)} is already shared by ${matches.length} existing customer records. Select one below and choose how to proceed.`;

    const dialog = el(
      'div',
      {
        className: 'modal-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        style: 'max-width: 520px;',
      },
      [
        el('div', { className: 'modal-header' }, [
          el('h2', { className: 'modal-title', text: 'Phone Number Already Exists' }),
          el('button', {
            type: 'button',
            className: 'modal-close',
            'aria-label': 'Close dialog',
            text: '×',
            onClick: () => cleanup({ action: 'cancel' }),
          }),
        ]),
        el('div', { className: 'modal-body' }, [
          el('div', { className: 'dup-alert-strip' }, [
            el('span', { className: 'dup-alert-icon', 'aria-hidden': 'true', text: '!' }),
            el('div', { text: alertText }),
          ]),
          el('div', {
            className: 'dup-section-label',
            text: hasMultiple ? 'Matching Existing Records (select one)' : 'Existing Record',
          }),
          recordList,
          el('div', { className: 'dup-section-label', text: 'Choose an Action' }),
          el('div', { className: 'dup-choice-list' }, choices),
        ]),
        el('div', { className: 'modal-footer' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            text: 'Back to Form',
            onClick: () => cleanup({ action: 'cancel' }),
          }),
        ]),
      ]
    );

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup({ action: 'cancel' });
    });
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
  });
}

export async function deleteCustomerRecord(customer, onDone = null) {
  const [jobs, invoices] = await Promise.all([
    db.queryByIndex('jobs', 'customerId', customer.id),
    db.queryByIndex('invoices', 'customerId', customer.id),
  ]);
  const openJobs = jobs.filter((j) => !j.isDeleted && (j.status === 'OPEN' || j.status === 'WIP')).length;
  const unpaidInvoices = invoices.filter((i) => i.paymentStatus !== 'VOID' && !i.isDeleted && i.balance > 0).length;

  let message = `Delete ${customer.name} from active customers? Past invoices and audit records are preserved safely.`;
  if (openJobs > 0 || unpaidInvoices > 0) {
    message = `${customer.name} has ${openJobs} active job(s) and ${unpaidInvoices} unpaid invoice(s). Delete from the active customers list anyway? Historical records remain available.`;
  }

  const ok = await confirmDialog({
    title: 'Delete Customer?',
    message,
    confirmLabel: 'Delete Customer',
    danger: true,
  });
  if (!ok) return false;

  try {
    await db.update(
      'customers',
      { ...customer, isActive: false, isDeleted: true, deletedAt: new Date().toISOString() },
      getRoleLabel().toUpperCase(),
      customer.updatedAt
    );
    toast(`Customer "${customer.name}" deleted.`, 'success');
    if (onDone) await onDone();
    return true;
  } catch (err) {
    toast(`Could not delete customer: ${err.message}`, 'error');
    return false;
  }
}

export function openCustomerModal({ customer = null, onSaved = null, showNextStepBtn = true }) {
  const isEdit = Boolean(customer);

  const nameInput = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'Full name',
    value: customer?.name || '',
    maxLength: '80',
  });
  const phoneInput = el('input', {
    type: 'tel',
    className: 'form-input mono',
    placeholder: 'Optional 10-digit mobile',
    value: customer?.phone || '',
    maxLength: '15',
  });
  const emailInput = el('input', {
    type: 'email',
    className: 'form-input',
    placeholder: 'Optional email',
    value: customer?.email || '',
  });
  const addressInput = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'Optional address / area',
    value: customer?.address || '',
  });
  const gstInput = el('input', {
    type: 'text',
    className: 'form-input mono',
    placeholder: 'Optional 15-char GSTIN',
    value: customer?.gstNo || '',
    maxLength: '15',
  });
  const notesInput = el('textarea', {
    className: 'form-textarea',
    placeholder: 'Optional customer or vehicle notes',
    value: customer?.notes || '',
  });

  // Vehicle fields included when adding a new customer (User request)
  const makeInput = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'e.g. Hyundai, BMW, Tata',
  });
  const modelInput = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'e.g. Creta, 330i, Nexon',
  });
  const regInput = el('input', {
    type: 'text',
    className: 'form-input mono',
    placeholder: 'Optional (e.g. MH12AB1234)',
    maxLength: '16',
  });
  const segmentSelect = el(
    'select',
    { className: 'form-select' },
    SEGMENTS.map((seg) =>
      el('option', { value: seg, text: SEGMENT_LABELS[seg] || seg, selected: seg === 'MEDIUM' })
    )
  );
  segmentSelect.value = 'MEDIUM';
  const segHint = el('div', { className: 'field-hint', text: 'Auto-fills from the vehicle list, or select manually.' });
  const saveToListCb = el('input', { type: 'checkbox', checked: true });
  const saveToListText = el('span', { text: 'Save this make & model to list' });
  const saveToListRow = el(
    'label',
    { className: 'checkbox-row', hidden: true, style: 'min-height: 32px; font-size: 13px; color: var(--text-secondary);' },
    [saveToListCb, saveToListText]
  );

  const autoLists = attachCarModelAutocomplete({
    makeInput,
    modelInput,
    onSegmentDetected: (detected) => {
      segmentSelect.value = detected;
      segHint.textContent = `Auto-selected: ${SEGMENT_LABELS[detected] || detected}`;
    },
    onUnknownCar: (isUnknown, make, model) => {
      if (isUnknown) {
        segHint.textContent = 'Not in vehicle list — pick the segment manually.';
        saveToListText.textContent = `Save "${make} ${model}" to vehicle list`;
        saveToListRow.hidden = false;
      } else {
        saveToListRow.hidden = true;
      }
    },
  });

  const duplicateBanner = el('div', { className: 'inline-alert', hidden: true });
  const phoneLabel = el('label', { className: 'form-label', text: 'Phone Number (Optional)' });
  const errorNodes = {
    name: el('div', { className: 'field-error' }),
    phone: el('div', { className: 'field-error' }),
    email: el('div', { className: 'field-error' }),
    gstNo: el('div', { className: 'field-error' }),
    make: el('div', { className: 'field-error' }),
    model: el('div', { className: 'field-error' }),
    regNo: el('div', { className: 'field-error' }),
  };

  const getSnapshot = () =>
    JSON.stringify([
      nameInput.value,
      phoneInput.value,
      emailInput.value,
      addressInput.value,
      gstInput.value,
      notesInput.value,
      makeInput.value,
      modelInput.value,
      regInput.value,
      segmentSelect.value,
    ]);
  const initialSnapshot = getSnapshot();

  function clearErrors() {
    duplicateBanner.hidden = true;
    clearNode(duplicateBanner);
    Object.values(errorNodes).forEach((n) => {
      n.textContent = '';
    });
    [nameInput, phoneInput, emailInput, gstInput, makeInput, modelInput, regInput].forEach((n) =>
      n.classList.remove('is-invalid')
    );
  }

  const saveBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: isEdit ? 'Save Customer' : 'Save Customer',
  });
  const saveAndJobBtn =
    !isEdit && showNextStepBtn
      ? el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: 'Save & Add Services →',
        })
      : null;

  async function doSave(button, goToAddServices = false) {
    clearErrors();
    const custCheck = validateCustomerInput({
      name: nameInput.value,
      phone: phoneInput.value,
      email: emailInput.value,
      address: addressInput.value,
      gstNo: gstInput.value,
      notes: notesInput.value,
      isActive: customer ? customer.isActive : true,
    });

    let vehCheck = { valid: true, errors: {}, data: null };
    if (!isEdit) {
      vehCheck = validateVehicleInput(
        {
          customerId: 0,
          make: makeInput.value,
          model: modelInput.value,
          regNo: regInput.value,
          segment: segmentSelect.value,
          notes: '',
        },
        { requireCustomer: false, requireRegNo: false }
      );
    }

    if (!custCheck.valid || !vehCheck.valid) {
      const allErrors = { ...custCheck.errors, ...vehCheck.errors };
      const map = {
        name: nameInput,
        phone: phoneInput,
        email: emailInput,
        gstNo: gstInput,
        make: makeInput,
        model: modelInput,
        regNo: regInput,
      };
      for (const [field, msg] of Object.entries(allErrors)) {
        if (errorNodes[field]) errorNodes[field].textContent = msg;
        if (map[field]) map[field].classList.add('is-invalid');
      }
      return;
    }

    await withSubmitLock(button, async () => {
      try {
        let savedCustomer;
        let savedVehicle = null;
        const role = getRoleLabel().toUpperCase();

        if (custCheck.data.phone) {
          const dupMatches = await findDuplicatePhoneCustomers(custCheck.data.phone, customer?.id || null);
          if (dupMatches.length > 0) {
            const vehiclesByCustomerId = new Map();
            await Promise.all(
              dupMatches.map(async (m) => {
                const list = await db.queryByIndex('vehicles', 'customerId', m.id);
                vehiclesByCustomerId.set(m.id, list);
              })
            );
            const vehicleSummary =
              !isEdit && vehCheck.data
                ? `${vehCheck.data.make} ${vehCheck.data.model}${vehCheck.data.regNo ? ` (${vehCheck.data.regNo})` : ''}`
                : '';

            const choice = await openDuplicatePhoneDialog({
              phone: custCheck.data.phone,
              matches: dupMatches,
              vehiclesByCustomerId,
              isEdit,
              vehicleSummary,
            });

            if (choice.action === 'cancel') {
              return;
            }

            if (choice.action === 'use_existing') {
              const existingCust = choice.customer;
              const existingVehs = (vehiclesByCustomerId.get(existingCust.id) || []).filter(
                (v) => v.isActive !== false
              );
              closeModal(true);
              if (!showNextStepBtn && onSaved) {
                await onSaved(existingCust, existingVehs[0] || null);
                return;
              }
              if (goToAddServices) {
                window.location.hash = `#/jobs/new?customerId=${existingCust.id}${
                  existingVehs[0] ? `&vehicleId=${existingVehs[0].id}` : ''
                }`;
                return;
              }
              window.location.hash = `#/customers/${existingCust.id}`;
              return;
            }

            if (choice.action === 'add_vehicle' && !isEdit) {
              const existingCust = choice.customer;
              if (vehCheck.data.regNo) {
                const dupVehs = await findDuplicateActiveVehicles(vehCheck.data.regNo, null);
                if (dupVehs.length > 0) {
                  const ownersById = new Map();
                  await Promise.all(
                    dupVehs.map(async (v) => {
                      if (!ownersById.has(v.customerId)) {
                        const o = await db.get('customers', v.customerId);
                        if (o) ownersById.set(v.customerId, o);
                      }
                    })
                  );
                  const vehChoice = await openDuplicateVehicleDialog({
                    regNo: vehCheck.data.regNo,
                    matches: dupVehs,
                    ownersById,
                    context: 'vehicle',
                  });
                  if (vehChoice.action === 'cancel') return;
                  if (vehChoice.action === 'use_existing') {
                    const targetVeh = vehChoice.vehicle;
                    const targetOwner = vehChoice.owner || existingCust;
                    closeModal(true);
                    if (!showNextStepBtn && onSaved) {
                      await onSaved(targetOwner, targetVeh);
                      return;
                    }
                    if (goToAddServices) {
                      window.location.hash = `#/jobs/new?customerId=${targetOwner.id}&vehicleId=${targetVeh.id}`;
                      return;
                    }
                    window.location.hash = `#/customers/${targetOwner.id}`;
                    return;
                  }
                }
              }

              savedVehicle = await db.add(
                'vehicles',
                { ...vehCheck.data, customerId: existingCust.id },
                role
              );
              if (saveToListCb.checked && !isKnownCarModel(vehCheck.data.make, vehCheck.data.model)) {
                saveCustomCarModel({
                  make: vehCheck.data.make,
                  model: vehCheck.data.model,
                  segment: vehCheck.data.segment,
                });
              }
              toast(`New vehicle added to "${existingCust.name}".`, 'success');
              closeModal(true);
              if (!showNextStepBtn && onSaved) {
                await onSaved(existingCust, savedVehicle);
                return;
              }
              if (goToAddServices) {
                window.location.hash = `#/jobs/new?customerId=${existingCust.id}&vehicleId=${savedVehicle.id}`;
                return;
              }
              window.location.hash = `#/customers/${existingCust.id}`;
              return;
            }
            // choice.action === 'create_new': fall through to save customer normally.
          }
        }

        if (!isEdit && vehCheck.data.regNo) {
          const dupVehs = await findDuplicateActiveVehicles(vehCheck.data.regNo, null);
          if (dupVehs.length > 0) {
            const ownersById = new Map();
            await Promise.all(
              dupVehs.map(async (v) => {
                if (!ownersById.has(v.customerId)) {
                  const o = await db.get('customers', v.customerId);
                  if (o) ownersById.set(v.customerId, o);
                }
              })
            );
            const vehChoice = await openDuplicateVehicleDialog({
              regNo: vehCheck.data.regNo,
              matches: dupVehs,
              ownersById,
              context: 'new_customer',
            });
            if (vehChoice.action === 'cancel') return;
            if (vehChoice.action === 'use_existing') {
              const targetVeh = vehChoice.vehicle;
              const targetOwner = vehChoice.owner || (await db.get('customers', targetVeh.customerId));
              closeModal(true);
              if (!showNextStepBtn && onSaved && targetOwner) {
                await onSaved(targetOwner, targetVeh);
                return;
              }
              if (goToAddServices && targetOwner) {
                window.location.hash = `#/jobs/new?customerId=${targetOwner.id}&vehicleId=${targetVeh.id}`;
                return;
              }
              window.location.hash = `#/customers/${targetVeh.customerId}`;
              return;
            }
            // vehChoice.action === 'save_anyway': fall through to save customer + vehicle.
          }
        }

        if (isEdit) {
          const now = new Date().toISOString();
          let updatedInvoicesCount = 0;
          savedCustomer = await db.runTransaction(['customers', 'invoices', 'auditLog'], 'readwrite', async (tx, req) => {
            const custStore = tx.objectStore('customers');
            const currentCust = await req(custStore.get(customer.id));
            if (!currentCust) throw new Error('Customer not found.');
            const nextCust = { ...currentCust, ...custCheck.data, updatedAt: now };
            await req(custStore.put(nextCust));
            await req(tx.objectStore('auditLog').add({
              entity: 'customers',
              entityId: customer.id,
              action: 'UPDATE',
              oldValue: currentCust,
              newValue: nextCust,
              by: role,
              at: now,
            }));

            const invStore = tx.objectStore('invoices');
            const allInvoices = await req(invStore.getAll());
            const nextSnap = {
              name: nextCust.name || '',
              phone: nextCust.phone || '',
              email: nextCust.email || '',
              address: nextCust.address || '',
              gstNo: nextCust.gstNo || '',
            };
            for (const inv of allInvoices) {
              if (inv.customerId !== customer.id) continue;
              if (inv.paymentStatus === 'VOID' || inv.isDeleted) continue;
              const nextInv = {
                ...inv,
                customerSnapshot: { ...(inv.customerSnapshot || {}), ...nextSnap },
                updatedAt: now,
              };
              await req(invStore.put(nextInv));
              await req(tx.objectStore('auditLog').add({
                entity: 'invoices',
                entityId: inv.id,
                action: 'UPDATE',
                oldValue: inv,
                newValue: nextInv,
                by: role,
                at: now,
              }));
              updatedInvoicesCount += 1;
            }
            return nextCust;
          });
          toast(
            updatedInvoicesCount > 0
              ? `Customer updated across ${updatedInvoicesCount} invoice${updatedInvoicesCount === 1 ? '' : 's'} & linked jobs.`
              : 'Customer updated.',
            'success'
          );
        } else {
          savedCustomer = await db.add('customers', { ...custCheck.data, isDeleted: false }, role);
          savedVehicle = await db.add(
            'vehicles',
            { ...vehCheck.data, customerId: savedCustomer.id },
            role
          );
          if (saveToListCb.checked && !isKnownCarModel(vehCheck.data.make, vehCheck.data.model)) {
            saveCustomCarModel({
              make: vehCheck.data.make,
              model: vehCheck.data.model,
              segment: vehCheck.data.segment,
            });
          }
          toast(`Customer "${savedCustomer.name}" added.`, 'success');
        }

        closeModal(true);
        if (goToAddServices && savedCustomer) {
          window.location.hash = `#/jobs/new?customerId=${savedCustomer.id}${
            savedVehicle ? `&vehicleId=${savedVehicle.id}` : ''
          }`;
          return;
        }
        if (onSaved) await onSaved(savedCustomer, savedVehicle);
      } catch (err) {
        if (err.message === 'CONFLICT_UPDATED') {
          toast('This customer was updated in another tab. Reloading.', 'warning');
          closeModal(true);
          if (onSaved) await onSaved(null, null);
        } else {
          toast(`Could not save customer: ${err.message}`, 'error');
        }
      }
    });
  }

  saveBtn.addEventListener('click', () => doSave(saveBtn, false));
  if (saveAndJobBtn) {
    saveAndJobBtn.addEventListener('click', () => doSave(saveAndJobBtn, true));
  } else {
    saveBtn.className = 'btn btn-primary';
  }

  const formFields = [
    el('div', { className: 'form-field is-full' }, [
      el('label', { className: 'form-label', text: 'Customer Name *' }),
      nameInput,
      errorNodes.name,
    ]),
    el('div', { className: 'form-field' }, [phoneLabel, phoneInput, errorNodes.phone]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', text: 'Email (Optional)' }),
      emailInput,
      errorNodes.email,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', text: 'Address (Optional)' }),
      addressInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', text: 'GST Number (Optional)' }),
      gstInput,
      errorNodes.gstNo,
    ]),
  ];

  if (!isEdit) {
    formFields.push(
      el('div', { className: 'form-field is-full', style: 'margin-top: 6px; padding-top: 12px; border-top: 1px solid var(--border-hairline);' }, [
        el('div', { className: 'form-label', style: 'font-size: 14px;', text: 'Vehicle Details' }),
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Vehicle Make *' }),
        makeInput,
        errorNodes.make,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Vehicle Model *' }),
        modelInput,
        errorNodes.model,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Registration Number (Optional)' }),
        regInput,
        errorNodes.regNo,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Segment' }),
        segmentSelect,
        segHint,
        saveToListRow,
      ]),
      ...autoLists
    );
  }

  formFields.push(
    el('div', { className: 'form-field is-full' }, [
      el('label', { className: 'form-label', text: 'Notes (Optional)' }),
      notesInput,
    ])
  );

  openModal({
    title: isEdit ? `Edit Customer · ${customer.name}` : 'Add Customer',
    dirtyCheck: () => getSnapshot() !== initialSnapshot,
    body: el('div', {}, [duplicateBanner, el('div', { className: 'form-grid' }, formFields)]),
    footer: [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        text: 'Cancel',
        onClick: () => closeModal(false),
      }),
      saveBtn,
      saveAndJobBtn,
    ],
  });
}

export async function renderCustomersList(container) {
  clearNode(container);

  const [customers, vehicles, invoices, jobs] = await Promise.all([
    db.getAll('customers'),
    db.getAll('vehicles'),
    db.getAll('invoices'),
    db.getAll('jobs'),
  ]);

  const activeCustomers = customers.filter((c) => c.isDeleted !== true);
  const vehiclesByCustomer = new Map();
  for (const v of vehicles) {
    if (!vehiclesByCustomer.has(v.customerId)) vehiclesByCustomer.set(v.customerId, []);
    vehiclesByCustomer.get(v.customerId).push(v);
  }

  const billingByCustomer = new Map();
  let totalOutstandingAll = 0;
  for (const inv of invoices) {
    if (inv.paymentStatus === 'VOID' || inv.isDeleted) continue;
    const prev = billingByCustomer.get(inv.customerId) || { billed: 0, outstanding: 0 };
    prev.billed += inv.grandTotal || 0;
    prev.outstanding += inv.balance || 0;
    totalOutstandingAll += inv.balance || 0;
    billingByCustomer.set(inv.customerId, prev);
  }

  const activeJobsCount = jobs.filter((j) => !j.isDeleted && (j.status === 'OPEN' || j.status === 'WIP')).length;

  // Customers Dashboard KPI strip
  container.appendChild(
    el('div', { className: 'kpi-strip' }, [
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Active Customers' }),
        el('div', { className: 'kpi-value', text: String(activeCustomers.filter((c) => c.isActive !== false).length) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Registered Vehicles' }),
        el('div', { className: 'kpi-value', text: String(vehicles.filter((v) => v.isActive !== false).length) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Open / Active Jobs' }),
        el('div', { className: 'kpi-value', text: String(activeJobsCount) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Total Outstanding' }),
        el('div', {
          className: 'kpi-value',
          style: totalOutstandingAll > 0 ? 'color: var(--status-danger);' : '',
          text: formatRupees(totalOutstandingAll),
        }),
      ]),
    ])
  );

  const searchInput = el('input', {
    type: 'search',
    className: 'search-input',
    placeholder: 'Search name, phone, GST, or vehicle...',
    value: listState.search,
  });

  const activeBtn = el('button', {
    type: 'button',
    className: `segmented-btn ${listState.filter === 'active' ? 'is-active' : ''}`,
    text: 'Active',
  });
  const deletedBtn = el('button', {
    type: 'button',
    className: `segmented-btn ${listState.filter === 'deleted' ? 'is-active' : ''}`,
    text: 'Deleted',
  });
  const allBtn = el('button', {
    type: 'button',
    className: `segmented-btn ${listState.filter === 'all' ? 'is-active' : ''}`,
    text: 'All',
  });

  const tableArea = el('div');

  function renderTable() {
    clearNode(tableArea);
    const queryRaw = listState.search.trim().toLowerCase();
    const queryReg = normalizeRegNo(listState.search);
    const queryPhone = normalizePhone(listState.search);

    const filtered = customers
      .filter((c) => {
        if (listState.filter === 'active') return c.isDeleted !== true && c.isActive !== false;
        if (listState.filter === 'deleted') return c.isDeleted === true || c.isActive === false;
        return true;
      })
      .filter((c) => {
        if (!queryRaw) return true;
        if (c.name.toLowerCase().includes(queryRaw)) return true;
        if (c.phone && (c.phone.includes(queryRaw) || (queryPhone && c.phone.includes(queryPhone)))) return true;
        if (c.gstNo && c.gstNo.toLowerCase().includes(queryRaw)) return true;
        const custVehicles = vehiclesByCustomer.get(c.id) || [];
        return custVehicles.some(
          (v) =>
            (v.regNo && v.regNo.includes(queryReg)) ||
            `${v.make} ${v.model}`.toLowerCase().includes(queryRaw)
        );
      })
      .sort((a, b) => b.id - a.id);

    if (filtered.length === 0) {
      tableArea.appendChild(
        renderEmptyState({
          title: activeCustomers.length === 0 ? 'No customers yet' : 'No matching customers',
          text:
            activeCustomers.length === 0
              ? 'Add your first customer with vehicle details to start adding services and creating invoices.'
              : 'Try a different name, phone number, GSTIN, or vehicle filter.',
          actionLabel: activeCustomers.length === 0 ? '+ Add Customer' : '',
          onAction: () => openCustomerModal({ onSaved: () => renderCustomersList(container) }),
        })
      );
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (listState.page > totalPages) listState.page = totalPages;
    const pageRows = filtered.slice((listState.page - 1) * PAGE_SIZE, listState.page * PAGE_SIZE);

    const tbody = el(
      'tbody',
      {},
      pageRows.map((c) => {
        const custVehicles = (vehiclesByCustomer.get(c.id) || []).filter((v) => v.isActive !== false);
        const billing = billingByCustomer.get(c.id) || { billed: 0, outstanding: 0 };
        const vehicleSummary = custVehicles
          .map((v) => `${v.make} ${v.model}${v.regNo ? ` (${v.regNo})` : ''}`)
          .slice(0, 1)
          .join('');

        return el('tr', {}, [
          el('td', {}, [
            el('a', {
              href: `#/customers/${c.id}`,
              style: 'font-weight: 600; color: var(--text-primary);',
              text: c.name,
            }),
            el('div', {
              className: 'muted-meta',
              text: vehicleSummary || (c.isWalkIn ? 'Walk-in' : 'No vehicle'),
            }),
          ]),
          el('td', { className: 'mono', text: formatPhoneDisplay(c.phone) }),
          el('td', { className: 'mono hide-mobile', text: c.gstNo || '—' }),
          el('td', { className: 'text-right tabular-nums hide-mobile', text: formatRupees(billing.billed) }),
          el('td', {
            className: 'text-right tabular-nums',
            style: billing.outstanding > 0 ? 'color: var(--status-danger); font-weight: 600;' : '',
            text: formatRupees(billing.outstanding),
          }),
          el('td', {}, [
            el('div', { className: 'row-actions' }, [
              el('button', {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                text: 'View',
                onClick: () => {
                  window.location.hash = `#/customers/${c.id}`;
                },
              }),
              el('button', {
                type: 'button',
                className: 'btn btn-ghost btn-sm hide-mobile',
                text: 'Edit',
                onClick: () => openCustomerModal({ customer: c, onSaved: () => renderCustomersList(container) }),
              }),
              c.isDeleted !== true
                ? el('button', {
                    type: 'button',
                    className: 'btn btn-ghost btn-sm hide-mobile',
                    style: 'color: var(--status-danger);',
                    text: 'Delete',
                    onClick: () => deleteCustomerRecord(c, () => renderCustomersList(container)),
                  })
                : null,
            ]),
          ]),
        ]);
      })
    );

    tableArea.appendChild(
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Customer & Vehicle' }),
              el('th', { text: 'Phone' }),
              el('th', { className: 'hide-mobile', text: 'GST No.' }),
              el('th', { className: 'text-right hide-mobile', text: 'Billed' }),
              el('th', { className: 'text-right', text: 'Balance' }),
              el('th', { className: 'text-right', text: 'Actions' }),
            ]),
          ]),
          tbody,
        ]),
      ])
    );

    if (filtered.length > PAGE_SIZE) {
      tableArea.appendChild(
        renderPagination({
          page: listState.page,
          pageSize: PAGE_SIZE,
          total: filtered.length,
          onPageChange: (nextPage) => {
            listState.page = nextPage;
            renderTable();
          },
        })
      );
    }
  }

  function setFilter(next) {
    listState.filter = next;
    listState.page = 1;
    activeBtn.classList.toggle('is-active', next === 'active');
    deletedBtn.classList.toggle('is-active', next === 'deleted');
    allBtn.classList.toggle('is-active', next === 'all');
    renderTable();
  }

  searchInput.addEventListener('input', () => {
    listState.search = searchInput.value;
    listState.page = 1;
    renderTable();
  });
  activeBtn.addEventListener('click', () => setFilter('active'));
  deletedBtn.addEventListener('click', () => setFilter('deleted'));
  allBtn.addEventListener('click', () => setFilter('all'));

  container.appendChild(
    el('div', { className: 'toolbar' }, [
      el('div', { className: 'toolbar-group' }, [
        el('div', { className: 'search-input-wrap' }, [searchInput]),
        el('div', { className: 'segmented' }, [activeBtn, deletedBtn, allBtn]),
      ]),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: '+ Add Customer',
        onClick: () => openCustomerModal({ onSaved: () => renderCustomersList(container) }),
      }),
    ])
  );
  container.appendChild(tableArea);
  renderTable();
}

export async function renderCustomerDetail(container, customerId) {
  clearNode(container);
  const customer = await db.get('customers', customerId);
  if (!customer) {
    container.appendChild(
      renderEmptyState({
        title: 'Customer not found',
        text: 'This customer record does not exist.',
        actionLabel: 'Back to Customers',
        onAction: () => {
          window.location.hash = '#/customers';
        },
      })
    );
    return;
  }

  const [vehicles, jobs, invoices] = await Promise.all([
    db.queryByIndex('vehicles', 'customerId', customerId),
    db.queryByIndex('jobs', 'customerId', customerId),
    db.queryByIndex('invoices', 'customerId', customerId),
  ]);

  const activeJobs = jobs.filter((j) => !j.isDeleted).sort((a, b) => b.id - a.id);
  const activeInvoices = invoices.filter((i) => !i.isDeleted).sort((a, b) => b.id - a.id);
  const activeVehicles = vehicles.filter((v) => v.isActive !== false);
  const totalBilled = activeInvoices
    .filter((i) => i.paymentStatus !== 'VOID')
    .reduce((sum, i) => sum + (i.grandTotal || 0), 0);
  const outstanding = activeInvoices
    .filter((i) => i.paymentStatus !== 'VOID')
    .reduce((sum, i) => sum + (i.balance || 0), 0);

  container.appendChild(
    el('button', {
      type: 'button',
      className: 'detail-back',
      text: '← Back to Customers',
      onClick: () => {
        window.location.hash = '#/customers';
      },
    })
  );

  // Header card with direct flow buttons
  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('div', {}, [
          el('h2', { className: 'section-title', text: customer.name }),
          el('div', {
            className: 'muted-meta',
            text: `${customer.isWalkIn ? 'Walk-in' : 'Customer'} · Added ${formatDateIST(customer.createdAt)}`,
          }),
        ]),
        el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px; align-items: center;' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            text: '+ New Job',
            onClick: () => {
              const firstV = activeVehicles[0];
              window.location.hash = `#/jobs/new?customerId=${customer.id}${
                firstV ? `&vehicleId=${firstV.id}` : ''
              }`;
            },
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            text: '+ Create Invoice',
            onClick: () => {
              window.location.hash = `#/invoices/new?customerId=${customer.id}`;
            },
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            text: 'Edit',
            onClick: () =>
              openCustomerModal({
                customer,
                onSaved: () => renderCustomerDetail(container, customerId),
              }),
          }),
          customer.isDeleted === true
            ? el('button', {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                text: 'Restore',
                onClick: async () => {
                  await db.update(
                    'customers',
                    { ...customer, isActive: true, isDeleted: false },
                    getRoleLabel().toUpperCase(),
                    customer.updatedAt
                  );
                  toast('Customer restored.', 'success');
                  renderCustomerDetail(container, customerId);
                },
              })
            : el('button', {
                type: 'button',
                className: 'btn btn-danger btn-sm',
                text: 'Delete',
                onClick: async () => {
                  const deleted = await deleteCustomerRecord(customer);
                  if (deleted) window.location.hash = '#/customers';
                },
              }),
        ]),
      ]),
      el('div', { className: 'info-grid' }, [
        el('div', {}, [
          el('div', { className: 'info-item-label', text: 'Phone' }),
          el('div', { className: 'info-item-value mono', text: formatPhoneDisplay(customer.phone) }),
        ]),
        el('div', {}, [
          el('div', { className: 'info-item-label', text: 'Email' }),
          el('div', { className: 'info-item-value', text: customer.email || '—' }),
        ]),
        el('div', {}, [
          el('div', { className: 'info-item-label', text: 'GST Number' }),
          el('div', { className: 'info-item-value mono', text: customer.gstNo || '—' }),
        ]),
        el('div', {}, [
          el('div', { className: 'info-item-label', text: 'Address' }),
          el('div', { className: 'info-item-value', text: customer.address || '—' }),
        ]),
        customer.notes
          ? el('div', { style: 'grid-column: 1 / -1;' }, [
              el('div', { className: 'info-item-label', text: 'Notes' }),
              el('div', { className: 'info-item-value', text: customer.notes }),
            ])
          : null,
      ]),
    ])
  );

  // Summary KPIs
  container.appendChild(
    el('div', { className: 'kpi-strip', style: 'margin-top: 16px;' }, [
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Vehicles' }),
        el('div', { className: 'kpi-value', text: String(activeVehicles.length) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Jobs' }),
        el('div', { className: 'kpi-value', text: String(activeJobs.length) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Total Billed' }),
        el('div', { className: 'kpi-value', text: formatRupees(totalBilled) }),
      ]),
      el('div', { className: 'kpi-box' }, [
        el('div', { className: 'kpi-label', text: 'Balance Due' }),
        el('div', {
          className: 'kpi-value',
          style: outstanding > 0 ? 'color: var(--status-danger);' : '',
          text: formatRupees(outstanding),
        }),
      ]),
    ])
  );

  // Vehicles section
  const vehiclesCard = el('div', { className: 'surface-card' }, [
    el('div', { className: 'section-header' }, [
      el('h3', { className: 'section-title', text: 'Vehicles' }),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: '+ Add Vehicle',
        onClick: () =>
          openVehicleModal({
            customerId: customer.id,
            onSaved: () => renderCustomerDetail(container, customerId),
          }),
      }),
    ]),
  ]);

  if (vehicles.length === 0) {
    vehiclesCard.appendChild(el('p', { className: 'muted-meta', style: 'margin: 0;', text: 'No vehicles added yet.' }));
  } else {
    vehiclesCard.appendChild(
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Reg. No.' }),
              el('th', { text: 'Make & Model' }),
              el('th', { text: 'Segment' }),
              el('th', { text: 'Status' }),
              el('th', { className: 'text-right', text: 'Actions' }),
            ]),
          ]),
          el(
            'tbody',
            {},
            vehicles.map((v) =>
              el('tr', {}, [
                el('td', { className: 'mono', style: 'font-weight: 600;', text: v.regNo || '—' }),
                el('td', { text: `${v.make} ${v.model}` }),
                el('td', { text: formatSegmentLabel(v.segment) }),
                el('td', {}, [
                  el('span', {
                    className: `status-tag ${v.isActive !== false ? 'status-active' : 'status-inactive'}`,
                    text: v.isActive !== false ? 'Active' : 'Inactive',
                  }),
                ]),
                el('td', {}, [
                  el('div', { className: 'row-actions' }, [
                    el('button', {
                      type: 'button',
                      className: 'btn btn-secondary btn-sm',
                      text: 'Edit',
                      onClick: () =>
                        openVehicleModal({
                          customerId: customer.id,
                          vehicle: v,
                          onSaved: () => renderCustomerDetail(container, customerId),
                        }),
                    }),
                    isAdmin()
                      ? el('button', {
                          type: 'button',
                          className: 'btn btn-ghost btn-sm hide-mobile',
                          text: 'Reassign',
                          onClick: () =>
                            openReassignVehicleModal(v, () => renderCustomerDetail(container, customerId)),
                        })
                      : null,
                    el('button', {
                      type: 'button',
                      className: 'btn btn-ghost btn-sm',
                      text: v.isActive !== false ? 'Deactivate' : 'Activate',
                      onClick: () =>
                        toggleVehicleActive(v, () => renderCustomerDetail(container, customerId)),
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
  container.appendChild(vehiclesCard);

  // Jobs History
  const jobsCard = el('div', { className: 'surface-card' }, [
    el('div', { className: 'section-header' }, [
      el('h3', { className: 'section-title', text: 'Jobs History' }),
    ]),
  ]);
  if (activeJobs.length === 0) {
    jobsCard.appendChild(el('p', { className: 'muted-meta', style: 'margin: 0;', text: 'No jobs created yet.' }));
  } else {
    jobsCard.appendChild(
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Job No.' }),
              el('th', { text: 'Date' }),
              el('th', { text: 'Status' }),
              el('th', { className: 'text-right', text: 'Action' }),
            ]),
          ]),
          el(
            'tbody',
            {},
            activeJobs.map((j) =>
              el('tr', {}, [
                el('td', { className: 'mono', style: 'font-weight: 600;', text: j.jobNo }),
                el('td', { text: formatDateIST(j.jobDate) }),
                el('td', {}, [el('span', { className: 'status-tag status-inactive', text: j.status })]),
                el('td', { className: 'text-right' }, [
                  el('button', {
                    type: 'button',
                    className: 'btn btn-secondary btn-sm',
                    text: 'View',
                    onClick: () => {
                      window.location.hash = `#/jobs/${j.id}`;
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
  container.appendChild(jobsCard);

  // Invoices History
  const invCard = el('div', { className: 'surface-card' }, [
    el('div', { className: 'section-header' }, [
      el('h3', { className: 'section-title', text: 'Invoices History' }),
    ]),
  ]);
  if (activeInvoices.length === 0) {
    invCard.appendChild(el('p', { className: 'muted-meta', style: 'margin: 0;', text: 'No invoices generated yet.' }));
  } else {
    invCard.appendChild(
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Invoice No.' }),
              el('th', { text: 'Date' }),
              el('th', { className: 'text-right', text: 'Total' }),
              el('th', { className: 'text-right', text: 'Balance' }),
              el('th', { text: 'Status' }),
              el('th', { className: 'text-right', text: 'Action' }),
            ]),
          ]),
          el(
            'tbody',
            {},
            activeInvoices.map((i) =>
              el('tr', {}, [
                el('td', { className: 'mono', style: 'font-weight: 600;', text: i.invoiceNo }),
                el('td', { text: formatDateIST(i.invoiceDate) }),
                el('td', { className: 'text-right tabular-nums', text: formatRupees(i.grandTotal) }),
                el('td', { className: 'text-right tabular-nums', text: formatRupees(i.balance) }),
                el('td', {}, [
                  el('span', {
                    className: `status-tag ${
                      i.paymentStatus === 'PAID'
                        ? 'status-active'
                        : i.paymentStatus === 'VOID'
                        ? 'status-inactive'
                        : i.paymentStatus === 'PARTIAL'
                        ? 'status-warn'
                        : 'status-danger'
                    }`,
                    text: i.paymentStatus,
                  }),
                ]),
                el('td', { className: 'text-right' }, [
                  el('button', {
                    type: 'button',
                    className: 'btn btn-secondary btn-sm',
                    text: 'View',
                    onClick: () => {
                      window.location.hash = `#/invoices/${i.id}`;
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
  container.appendChild(invCard);
}
