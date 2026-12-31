// Vehicle CRUD, duplicate regNo check, and Admin-only owner reassignment (Spec §4.2, §8.3, §11).
import * as db from './db.js';
import { getRoleLabel, isAdmin } from './auth.js';
import { SEGMENTS, SEGMENT_LABELS, normalizeRegNo, normalizeSegment, validateVehicleInput } from './models.js';
import { attachCarModelAutocomplete, isKnownCarModel, saveCustomCarModel } from './carModels.js';
import { el, clearNode, toast, openModal, closeModal, confirmDialog, withSubmitLock } from './ui.js';

export async function findDuplicateActiveVehicle(regNo, excludeVehicleId = null) {
  const normalized = normalizeRegNo(regNo);
  if (!normalized) return null;
  const matches = await db.queryByIndex('vehicles', 'regNo', normalized);
  return matches.find((v) => v.isActive !== false && v.id !== excludeVehicleId) || null;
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
        if (check.data.regNo) {
          duplicateMatch = await findDuplicateActiveVehicle(check.data.regNo, vehicle?.id || null);
        } else {
          duplicateMatch = null;
        }
        if (duplicateMatch) {
          const owner = await db.get('customers', duplicateMatch.customerId);
          regInput.classList.add('is-invalid');
          errorNodes.regNo.textContent = `Active vehicle ${check.data.regNo} already exists.`;
          duplicateBanner.hidden = false;
          duplicateBanner.appendChild(
            el('span', {
              text: `Vehicle ${check.data.regNo} (${duplicateMatch.make} ${duplicateMatch.model}) is registered to ${owner?.name || 'another customer'}.`,
            })
          );
          if (owner) {
            duplicateBanner.appendChild(
              el('button', {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                text: 'Open Owner',
                onClick: () => {
                  closeModal(true);
                  window.location.hash = `#/customers/${owner.id}`;
                },
              })
            );
          }
          return;
        }

        let saved;
        if (isEdit) {
          saved = await db.update(
            'vehicles',
            { ...vehicle, ...check.data },
            getRoleLabel().toUpperCase(),
            vehicle.updatedAt
          );
          toast('Vehicle updated.', 'success');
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
