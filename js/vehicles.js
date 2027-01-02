// Vehicle CRUD, duplicate regNo check, and Admin-only owner reassignment (Spec §4.2, §8.3, §11).
import * as db from './db.js';
import { getRoleLabel, isAdmin } from './auth.js';
import { SEGMENTS, SEGMENT_LABELS, normalizeRegNo, normalizeSegment, validateVehicleInput } from './models.js';
import { attachCarModelAutocomplete, isKnownCarModel, saveCustomCarModel } from './carModels.js';
import { formatPhoneDisplay } from './format.js';
import { el, clearNode, toast, openModal, closeModal, confirmDialog, withSubmitLock } from './ui.js';

export function createDialogSvgIcon(pathData) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', pathData);
  svg.appendChild(path);
  return svg;
}

export async function findDuplicateActiveVehicles(regNo, excludeVehicleId = null) {
  const normalized = normalizeRegNo(regNo);
  if (!normalized) return [];
  const matches = await db.queryByIndex('vehicles', 'regNo', normalized);
  return matches
    .filter((v) => v.isActive !== false && v.id !== excludeVehicleId)
    .sort((a, b) => b.id - a.id);
}

export async function findDuplicateActiveVehicle(regNo, excludeVehicleId = null) {
  const list = await findDuplicateActiveVehicles(regNo, excludeVehicleId);
  return list[0] || null;
}

export function openDuplicateVehicleDialog({
  regNo,
  matches,
  ownersById,
  context = 'vehicle',
}) {
  return new Promise((resolve) => {
    const overlay = el('div', { className: 'modal-root', style: 'z-index: 70;' });
    let selectedVehicle = matches[0];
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
    const useExistingDescEl = el('div', { className: 'dup-choice-desc' });

    function syncSelectedLabels() {
      const owner = ownersById.get(selectedVehicle.customerId) || null;
      const ownerLabel = owner?.name || 'the existing owner';
      const vehLabel = `${selectedVehicle.make} ${selectedVehicle.model}`.trim();
      useExistingDescEl.textContent = `Use ${ownerLabel}'s existing ${vehLabel} (${selectedVehicle.regNo}) record without creating a duplicate.`;
      recordNodes.forEach(({ card, radio, veh }) => {
        const active = veh.id === selectedVehicle.id;
        card.classList.toggle('is-selected', hasMultiple && active);
        if (radio) radio.checked = active;
      });
    }

    const recordList = el(
      'div',
      { className: 'dup-record-list' },
      matches.map((veh) => {
        const owner = ownersById.get(veh.customerId) || null;
        const ownerParts = [owner?.name || 'Unknown customer'];
        if (owner?.phone) ownerParts.push(formatPhoneDisplay(owner.phone));
        const subParts = [`Owner: ${ownerParts.join(' · ')}`];
        if (veh.segment) subParts.push(SEGMENT_LABELS[veh.segment] || veh.segment);

        const radio = hasMultiple
          ? el('input', {
              type: 'radio',
              name: 'dup-existing-vehicle',
              className: 'dup-record-radio',
              checked: veh.id === selectedVehicle.id,
            })
          : null;

        const card = el(
          'div',
          {
            className: `dup-record-card${hasMultiple ? ' is-selectable' : ''}`,
            onClick: hasMultiple
              ? () => {
                  selectedVehicle = veh;
                  syncSelectedLabels();
                }
              : null,
          },
          [
            radio,
            el('div', { className: 'dup-record-meta' }, [
              el('div', { className: 'dup-record-head' }, [
                el('span', { className: 'dup-record-name', text: `${veh.make} ${veh.model}`.trim() || 'Vehicle' }),
                el('span', { className: 'dup-record-phone mono', text: veh.regNo }),
              ]),
              el('div', { className: 'dup-record-sub', text: subParts.join(' · ') }),
            ]),
          ]
        );
        recordNodes.push({ card, radio, veh });
        return card;
      })
    );

    const saveAnywayTitle =
      context === 'new_customer'
        ? 'Create new customer & vehicle anyway'
        : 'Save vehicle with this number anyway';
    const saveAnywayDesc =
      context === 'new_customer'
        ? `Register this new customer and vehicle using ${regNo} even though an active record already has this plate.`
        : `Keep saving this vehicle record with ${regNo} alongside the existing record.`;

    const choices = [
      el(
        'button',
        {
          type: 'button',
          className: 'dup-choice-card is-primary',
          onClick: () =>
            cleanup({
              action: 'use_existing',
              vehicle: selectedVehicle,
              owner: ownersById.get(selectedVehicle.customerId) || null,
            }),
        },
        [
          el('span', { className: 'dup-choice-icon' }, [
            createDialogSvgIcon('M19 17h2l.64-2.54a6 6 0 0 0-5.82-7.46H8.18a6 6 0 0 0-5.82 7.46L3 17h2M7 17h10'),
          ]),
          el('div', { className: 'dup-choice-body' }, [
            el('div', { className: 'dup-choice-title-row' }, [
              el('span', { className: 'dup-choice-title', text: 'Go with existing record' }),
              el('span', { className: 'dup-choice-tag', text: 'Recommended' }),
            ]),
            useExistingDescEl,
          ]),
          el('span', { className: 'dup-choice-arrow', 'aria-hidden': 'true', text: '›' }),
        ]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'dup-choice-card',
          onClick: () => cleanup({ action: 'save_anyway' }),
        },
        [
          el('span', { className: 'dup-choice-icon' }, [
            createDialogSvgIcon('M12 5v14M5 12h14'),
          ]),
          el('div', { className: 'dup-choice-body' }, [
            el('div', { className: 'dup-choice-title-row' }, [
              el('span', { className: 'dup-choice-title', text: saveAnywayTitle }),
            ]),
            el('div', { className: 'dup-choice-desc', text: saveAnywayDesc }),
          ]),
          el('span', { className: 'dup-choice-arrow', 'aria-hidden': 'true', text: '›' }),
        ]
      ),
    ];

    syncSelectedLabels();

    const alertText =
      matches.length === 1
        ? `The vehicle number ${regNo} is already registered to an existing active vehicle. How would you like to proceed?`
        : `The vehicle number ${regNo} is already shared by ${matches.length} active vehicle records. Select one below and choose how to proceed.`;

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
          el('h2', { className: 'modal-title', text: 'Vehicle Number Already Exists' }),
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
            text: hasMultiple ? 'Matching Existing Vehicles (select one)' : 'Existing Vehicle Record',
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

export function openVehicleModal({ customerId, vehicle = null, onSaved = null }) {
  const isEdit = Boolean(vehicle);
  let duplicateMatch = null;
  let initialSnapshot = '';

  const regInput = el('input', {
    type: 'text',
    className: 'form-input mono',
    placeholder: 'e.g. MH12AB1234',
    value: vehicle?.regNo || '',
    maxLength: '16',
  });
  const regPreview = el('div', { className: 'field-hint mono' });
  const makeInput = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'e.g. Hyundai, BMW, Tata',
    value: vehicle?.make || '',
  });
  const modelInput = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'e.g. Creta, 330i, Nexon',
    value: vehicle?.model || '',
  });
  const initialSeg = normalizeSegment(vehicle?.segment || 'MEDIUM');
  const segmentSelect = el(
    'select',
    { className: 'form-select' },
    SEGMENTS.map((seg) =>
      el('option', {
        value: seg,
        text: SEGMENT_LABELS[seg] || seg,
        selected: initialSeg === seg,
      })
    )
  );
  segmentSelect.value = initialSeg;
  const segHint = el('div', { className: 'field-hint', text: 'Auto-fills from the vehicle list, or select manually.' });
  const saveToListCb = el('input', { type: 'checkbox', checked: true });
  const saveToListText = el('span', { text: 'Save this make & model to list for future invoices' });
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
      segHint.textContent = `Auto-selected segment: ${SEGMENT_LABELS[detected] || detected}`;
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

  const colorInput = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'e.g. Pearl White',
    value: vehicle?.color || '',
  });
  const notesInput = el('textarea', {
    className: 'form-textarea',
    placeholder: 'Paint condition, PPF panels, or notes',
    value: vehicle?.notes || '',
  });

  const duplicateBanner = el('div', { className: 'inline-alert', hidden: true });
  const errorNodes = {
    regNo: el('div', { className: 'field-error' }),
    make: el('div', { className: 'field-error' }),
    model: el('div', { className: 'field-error' }),
    segment: el('div', { className: 'field-error' }),
  };

  function getSnapshot() {
    return JSON.stringify([
      regInput.value,
      makeInput.value,
      modelInput.value,
      segmentSelect.value,
      colorInput.value,
      notesInput.value,
    ]);
  }
  initialSnapshot = getSnapshot();

  function syncRegPreview() {
    const norm = normalizeRegNo(regInput.value);
    regPreview.textContent = norm ? `Normalized: ${norm}` : 'Spaces and dashes are removed automatically.';
  }
  regInput.addEventListener('input', syncRegPreview);
  syncRegPreview();

  function clearErrors() {
    duplicateBanner.hidden = true;
    clearNode(duplicateBanner);
    Object.values(errorNodes).forEach((node) => {
      node.textContent = '';
    });
    [regInput, makeInput, modelInput, segmentSelect].forEach((input) =>
      input.classList.remove('is-invalid')
    );
  }

  const saveBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: isEdit ? 'Save Vehicle' : 'Add Vehicle',
  });

  async function handleSave() {
    clearErrors();
    const check = validateVehicleInput({
      customerId: vehicle?.customerId || customerId,
      regNo: regInput.value,
      make: makeInput.value,
      model: modelInput.value,
      segment: segmentSelect.value,
      color: colorInput.value,
      notes: notesInput.value,
      isActive: vehicle ? vehicle.isActive : true,
    });

    if (!check.valid) {
      if (check.errors.regNo) {
        errorNodes.regNo.textContent = check.errors.regNo;
        regInput.classList.add('is-invalid');
      }
      if (check.errors.make) {
        errorNodes.make.textContent = check.errors.make;
        makeInput.classList.add('is-invalid');
      }
      if (check.errors.model) {
        errorNodes.model.textContent = check.errors.model;
        modelInput.classList.add('is-invalid');
      }
      if (check.errors.segment) {
        errorNodes.segment.textContent = check.errors.segment;
        segmentSelect.classList.add('is-invalid');
      }
      return;
    }

    await withSubmitLock(saveBtn, async () => {
      try {
        const dupMatches = check.data.regNo
          ? await findDuplicateActiveVehicles(check.data.regNo, vehicle?.id || null)
          : [];
        duplicateMatch = dupMatches[0] || null;
        if (dupMatches.length > 0) {
          const ownersById = new Map();
          await Promise.all(
            dupMatches.map(async (v) => {
              if (!ownersById.has(v.customerId)) {
                const ownerRec = await db.get('customers', v.customerId);
                if (ownerRec) ownersById.set(v.customerId, ownerRec);
              }
            })
          );
          const choice = await openDuplicateVehicleDialog({
            regNo: check.data.regNo,
            matches: dupMatches,
            ownersById,
            context: 'vehicle',
          });
          if (choice.action === 'cancel') {
            return;
          }
          if (choice.action === 'use_existing') {
            const targetVeh = choice.vehicle;
            const targetOwnerId = targetVeh.customerId;
            closeModal(true);
            if (targetOwnerId === (vehicle?.customerId || customerId) && onSaved) {
              await onSaved(targetVeh);
              return;
            }
            window.location.hash = `#/customers/${targetOwnerId}`;
            return;
          }
          // choice.action === 'save_anyway': proceed to save.
        }

        let saved;
        if (isEdit) {
          const role = getRoleLabel().toUpperCase();
          const now = new Date().toISOString();
          let updatedInvoicesCount = 0;
          saved = await db.runTransaction(['vehicles', 'invoices', 'auditLog'], 'readwrite', async (tx, req) => {
            const vehStore = tx.objectStore('vehicles');
            const currentVeh = await req(vehStore.get(vehicle.id));
            if (!currentVeh) throw new Error('Vehicle not found.');
            const nextVeh = { ...currentVeh, ...check.data, updatedAt: now };
            await req(vehStore.put(nextVeh));
            await req(tx.objectStore('auditLog').add({
              entity: 'vehicles',
              entityId: vehicle.id,
              action: 'UPDATE',
              oldValue: currentVeh,
              newValue: nextVeh,
              by: role,
              at: now,
            }));

            const invStore = tx.objectStore('invoices');
            const allInvoices = await req(invStore.getAll());
            const nextSnap = {
              regNo: nextVeh.regNo || '',
              make: nextVeh.make || '',
              model: nextVeh.model || '',
              segment: nextVeh.segment || '',
            };
            for (const inv of allInvoices) {
              if (inv.vehicleId !== vehicle.id) continue;
              if (inv.paymentStatus === 'VOID' || inv.isDeleted) continue;
              const nextInv = {
                ...inv,
                vehicleSnapshot: { ...(inv.vehicleSnapshot || {}), ...nextSnap },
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
            return nextVeh;
          });
          toast(
            updatedInvoicesCount > 0
              ? `Vehicle updated across ${updatedInvoicesCount} invoice${updatedInvoicesCount === 1 ? '' : 's'} & linked jobs.`
              : 'Vehicle updated.',
            'success'
          );
        } else {
          saved = await db.add('vehicles', check.data, getRoleLabel().toUpperCase());
          toast('Vehicle added.', 'success');
        }
        if (saveToListCb.checked && !isKnownCarModel(check.data.make, check.data.model)) {
          saveCustomCarModel({
            make: check.data.make,
            model: check.data.model,
            segment: check.data.segment,
          });
        }
        closeModal(true);
        if (onSaved) await onSaved(saved);
      } catch (err) {
        if (err.message === 'CONFLICT_UPDATED') {
          toast('This vehicle was updated in another tab. Reloading.', 'warning');
          closeModal(true);
          if (onSaved) await onSaved(null);
        } else {
          toast(`Could not save vehicle: ${err.message}`, 'error');
        }
      }
    });
  }

  saveBtn.addEventListener('click', handleSave);

  const formBody = el('div', {}, [
    duplicateBanner,
    el('div', { className: 'form-grid' }, [
      el('div', { className: 'form-field is-full' }, [
        el('label', { className: 'form-label', text: 'Registration Number (Optional)' }),
        regInput,
        regPreview,
        errorNodes.regNo,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Make *' }),
        makeInput,
        errorNodes.make,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Model *' }),
        modelInput,
        errorNodes.model,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Segment *' }),
        segmentSelect,
        segHint,
        saveToListRow,
        errorNodes.segment,
      ]),
      ...autoLists,
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Color' }),
        colorInput,
      ]),
      el('div', { className: 'form-field is-full' }, [
        el('label', { className: 'form-label', text: 'Notes' }),
        notesInput,
      ]),
    ]),
  ]);

  openModal({
    title: isEdit ? `Edit Vehicle · ${vehicle.regNo}` : 'Add Vehicle',
    body: formBody,
    dirtyCheck: () => getSnapshot() !== initialSnapshot,
    footer: [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        text: 'Cancel',
        onClick: () => closeModal(false),
      }),
      saveBtn,
    ],
  });
}

export async function toggleVehicleActive(vehicle, onDone) {
  const nextActive = vehicle.isActive === false;
  const ok = await confirmDialog({
    title: nextActive ? 'Reactivate Vehicle?' : 'Deactivate Vehicle?',
    message: nextActive
      ? `Mark ${vehicle.regNo} (${vehicle.make} ${vehicle.model}) as active again?`
      : `Deactivate ${vehicle.regNo}? Past jobs remain intact, and the plate can be re-registered if needed.`,
    confirmLabel: nextActive ? 'Reactivate' : 'Deactivate',
    danger: !nextActive,
  });
  if (!ok) return;

  try {
    if (nextActive) {
      const dup = await findDuplicateActiveVehicle(vehicle.regNo, vehicle.id);
      if (dup) {
        toast(`Cannot reactivate: ${vehicle.regNo} is already active on another customer.`, 'error');
        return;
      }
    }
    await db.update(
      'vehicles',
      { ...vehicle, isActive: nextActive },
      getRoleLabel().toUpperCase(),
      vehicle.updatedAt
    );
    toast(nextActive ? 'Vehicle reactivated.' : 'Vehicle deactivated.', 'success');
    if (onDone) await onDone();
  } catch (err) {
    toast(`Action failed: ${err.message}`, 'error');
  }
}

// Spec §11: Admin can reassign a vehicle to a new owner; old jobs keep the old customer.
export async function openReassignVehicleModal(vehicle, onDone) {
  if (!isAdmin()) {
    toast('Only Admin can reassign vehicle ownership.', 'error');
    return;
  }
  const allCustomers = await db.getAll('customers');
  const candidates = allCustomers
    .filter((c) => c.isActive !== false && c.id !== vehicle.customerId)
    .sort((a, b) => a.name.localeCompare(b.name));

  if (candidates.length === 0) {
    toast('Add another active customer before reassigning.', 'warning');
    return;
  }

  const selectEl = el(
    'select',
    { className: 'form-select' },
    candidates.map((c) =>
      el('option', {
        value: String(c.id),
        text: c.phone ? `${c.name} (${c.phone})` : `${c.name} (Walk-in)`,
      })
    )
  );

  const saveBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: 'Reassign Owner',
  });

  saveBtn.addEventListener('click', async () => {
    const newCustomerId = Number(selectEl.value);
    const target = candidates.find((c) => c.id === newCustomerId);
    if (!target) return;

    const ok = await confirmDialog({
      title: 'Confirm Vehicle Reassignment',
      message: `Move ${vehicle.regNo} to ${target.name}? Existing jobs and invoices stay linked to the previous owner.`,
      confirmLabel: 'Reassign',
    });
    if (!ok) return;

    await withSubmitLock(saveBtn, async () => {
      try {
        await db.update(
          'vehicles',
          { ...vehicle, customerId: newCustomerId },
          'ADMIN',
          vehicle.updatedAt
        );
        toast(`Vehicle ${vehicle.regNo} reassigned to ${target.name}.`, 'success');
        closeModal(true);
        if (onDone) await onDone();
      } catch (err) {
        toast(`Could not reassign vehicle: ${err.message}`, 'error');
      }
    });
  });

  openModal({
    title: `Reassign ${vehicle.regNo}`,
    body: el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', text: 'Select New Owner' }),
      selectEl,
      el('p', {
        className: 'field-hint',
        text: 'Historical jobs and invoices remain attached to the original customer.',
      }),
    ]),
    footer: [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        text: 'Cancel',
        onClick: () => closeModal(false),
      }),
      saveBtn,
    ],
  });
}
