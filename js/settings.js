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
import { el, clearNode, toast, confirmDialog, openModal, closeModal, withSubmitLock } from './ui.js';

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

  const cloudRole = db.getCloudTeamRole();
  const canManage = db.canManageTeam();
  const isPrimaryOwner = db.isBootstrappedOwnerEmail(fbUser?.email);

  function openClearDataModal() {
    const startInvIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '1',
      value: String(DEFAULT_INVOICE_START),
    });
    const startJobIn = el('input', {
      type: 'number',
      className: 'form-input mono',
      min: '1',
      value: String(DEFAULT_JOB_START),
    });
    const confirmTextIn = el('input', {
      type: 'text',
      className: 'form-input mono',
      placeholder: 'Type CLEAR to confirm',
      autocomplete: 'off',
    });
    const errorEl = el('p', { className: 'field-error', style: 'margin: 6px 0 0; min-height: 18px;', text: '' });

    const runBtn = el('button', {
      type: 'button',
      className: 'btn btn-danger',
      text: 'Clear Testing Data',
      disabled: true,
    });
    const cancelBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary',
      text: 'Cancel',
      onClick: () => closeModal(true),
    });

    confirmTextIn.addEventListener('input', () => {
      runBtn.disabled = confirmTextIn.value.trim().toUpperCase() !== 'CLEAR';
    });

    runBtn.addEventListener('click', async () => {
      errorEl.textContent = '';
      if (confirmTextIn.value.trim().toUpperCase() !== 'CLEAR') {
        errorEl.textContent = 'Please type CLEAR to confirm.';
        return;
      }
      const firstInvoiceNo = Math.trunc(Number(startInvIn.value));
      const firstJobNo = Math.trunc(Number(startJobIn.value));
      if (!Number.isInteger(firstInvoiceNo) || firstInvoiceNo < 1) {
        errorEl.textContent = 'First Invoice Number must be at least 1.';
        return;
      }
      if (!Number.isInteger(firstJobNo) || firstJobNo < 1) {
        errorEl.textContent = 'First Job Number must be at least 1.';
        return;
      }
      runBtn.disabled = true;
      cancelBtn.disabled = true;
      runBtn.textContent = 'Clearing...';
      try {
        const res = await db.resetTestingData({ firstInvoiceNo, firstJobNo });
        const d = res.deleted || {};
        closeModal(true);
        toast(
          `Cleared ${d.customers || 0} customer(s), ${d.vehicles || 0} vehicle(s), ${d.jobs || 0} job(s), ${d.invoices || 0} invoice(s), ${d.payments || 0} payment(s). Services and team data kept safe.`,
          'success',
          6000
        );
        renderSettings(container);
      } catch (err) {
        errorEl.textContent = err?.message || 'Could not clear testing data.';
        runBtn.disabled = false;
        cancelBtn.disabled = false;
        runBtn.textContent = 'Clear Testing Data';
      }
    });

    openModal({
      title: 'Clear Testing Data & Start Fresh',
      body: el('div', { style: 'display: flex; flex-direction: column; gap: 12px;' }, [
        el('div', {
          style: 'padding: 10px 12px; border-radius: var(--radius-md); background: #fef2f2; border: 1px solid #fecaca; font-size: 13px; color: #991b1b; line-height: 1.5;',
          text: 'Will be permanently deleted: Customers, Vehicles, Jobs, Job Items, Invoices, Payments, and Activity Log across all devices.',
        }),
        el('div', {
          style: 'padding: 10px 12px; border-radius: var(--radius-md); background: #f0fdf4; border: 1px solid #bbf7d0; font-size: 13px; color: #166534; line-height: 1.5;',
          text: 'Will be kept safe: Services & Price List, Team Members & Roles, Studio Details, GST, UPI & PINs.',
        }),
        el('div', { className: 'form-grid' }, [
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'First Invoice Number' }),
            startInvIn,
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'First Job Number' }),
            startJobIn,
          ]),
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Type CLEAR to confirm *' }),
          confirmTextIn,
          errorEl,
        ]),
      ]),
      footer: [cancelBtn, runBtn],
    });
  }

  const clearDataBtn = isPrimaryOwner
    ? el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        style: 'color: var(--status-danger);',
        text: 'Clear Testing Data',
        onClick: openClearDataModal,
      })
    : null;

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('div', {}, [
          el('h2', { className: 'section-title', text: 'Cloud Sync & Account' }),
          el('p', {
            className: 'muted-meta',
            style: 'margin: 2px 0 0;',
            text: fbUser?.email
              ? `Shared studio database synced across all approved devices · Signed in as ${fbUser.email} (${cloudRole})`
              : 'Shared studio database synced across approved devices',
          }),
        ]),
        el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px; align-items: center;' }, [
          syncRefreshBtn,
          canManage ? importLocalBtn : null,
          clearDataBtn,
          signOutBtn,
        ]),
      ]),
    ])
  );

  // 0b. Team & Multi-Device Access Card
  const teamCard = el('div', { className: 'surface-card' });
  const teamContent = el('div', {});
  teamCard.appendChild(
    el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', text: 'Team & Multi-Device Access' }),
        el('p', {
          className: 'muted-meta',
          style: 'margin: 2px 0 0;',
          text: 'Every approved Google email shares the exact same customers, jobs, invoices, payments, and settings on any phone, tablet, or computer.',
        }),
      ]),
    ])
  );
  teamCard.appendChild(teamContent);
  container.appendChild(teamCard);

  async function renderTeamSection() {
    clearNode(teamContent);
    if (!canManage) {
      teamContent.appendChild(
        el('p', {
          className: 'muted-meta',
          style: 'margin: 0;',
          text: 'Only Google accounts with the OWNER or ADMIN role can add or remove team members and update studio settings.',
        })
      );
      return;
    }

    let members = [];
    let requests = [];
    try {
      [members, requests] = await Promise.all([
        db.listTeamMembers(),
        db.listAccessRequests(),
      ]);
    } catch (err) {
      teamContent.appendChild(
        el('p', { className: 'field-error', text: `Could not load team list: ${err.message}` })
      );
      return;
    }

    // Pending access requests
    if (requests.length > 0) {
      const reqWrap = el('div', {
        style: 'margin-bottom: 16px; padding: 12px; border: 1px solid #f59e0b; background: #fffbeb; border-radius: var(--radius-md);',
      });
      reqWrap.appendChild(
        el('div', {
          style: 'font-weight: 700; font-size: 13px; color: #92400e; margin-bottom: 8px;',
          text: `Pending Access Requests (${requests.length})`,
        })
      );
      for (const reqItem of requests) {
        const reqRoleSel = el(
          'select',
          { className: 'form-select', style: 'min-height: 34px; width: auto; min-width: 120px;' },
          db.TEAM_ROLES.map((r) => el('option', { value: r, text: r, selected: r === 'STAFF' }))
        );
        reqRoleSel.value = 'STAFF';
        const approveBtn = el('button', {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          text: 'Approve',
          onClick: async () => {
            await withSubmitLock(approveBtn, async () => {
              try {
                await db.approveAccessRequest(reqItem, reqRoleSel.value);
                toast(`Approved ${reqItem.email} as ${reqRoleSel.value}.`, 'success');
                renderTeamSection();
              } catch (err) {
                toast(`Could not approve: ${err.message}`, 'error');
              }
            });
          },
        });
        const rejectBtn = el('button', {
          type: 'button',
          className: 'btn btn-ghost btn-sm',
          style: 'color: var(--status-danger);',
          text: 'Decline',
          onClick: async () => {
            await withSubmitLock(rejectBtn, async () => {
              try {
                await db.rejectAccessRequest(reqItem.uid);
                toast(`Declined request from ${reqItem.email}.`, 'info');
                renderTeamSection();
              } catch (err) {
                toast(`Could not decline: ${err.message}`, 'error');
              }
            });
          },
        });
        reqWrap.appendChild(
          el('div', {
            style: 'display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid rgba(217,119,6,0.2);',
          }, [
            el('div', {}, [
              el('div', { style: 'font-weight: 600; font-size: 13.5px;', text: reqItem.email }),
              reqItem.displayName
                ? el('div', { className: 'muted-meta', style: 'font-size: 12px;', text: reqItem.displayName })
                : null,
            ]),
            el('div', { style: 'display: flex; flex-wrap: wrap; align-items: center; gap: 8px;' }, [
              reqRoleSel,
              approveBtn,
              rejectBtn,
            ]),
          ])
        );
      }
      teamContent.appendChild(reqWrap);
    }

    // Add Team Member form
    const newEmailIn = el('input', {
      type: 'email',
      className: 'form-input',
      placeholder: 'staff@gmail.com',
    });
    const newNameIn = el('input', {
      type: 'text',
      className: 'form-input',
      placeholder: 'Name (optional)',
    });
    const newRoleSel = el(
      'select',
      { className: 'form-select' },
      db.TEAM_ROLES.map((r) => el('option', { value: r, text: r, selected: r === 'STAFF' }))
    );
    newRoleSel.value = 'STAFF';
    const addMemberBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: '+ Add Member',
      onClick: async () => {
        const email = newEmailIn.value.trim().toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          toast('Enter a valid Google email address.', 'error');
          return;
        }
        await withSubmitLock(addMemberBtn, async () => {
          try {
            await db.saveTeamMember({
              email,
              displayName: newNameIn.value.trim(),
              role: newRoleSel.value,
              isActive: true,
            });
            toast(`Added ${email} (${newRoleSel.value}). They can now sign in from any device.`, 'success');
            renderTeamSection();
          } catch (err) {
            toast(`Could not add member: ${err.message}`, 'error');
          }
        });
      },
    });

    teamContent.appendChild(
      el('div', { className: 'form-grid', style: 'margin-bottom: 14px; align-items: end;' }, [
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Google Email *' }),
          newEmailIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Name (optional)' }),
          newNameIn,
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Role *' }),
          newRoleSel,
        ]),
        el('div', { style: 'display: flex; justify-content: flex-end;' }, [addMemberBtn]),
      ])
    );

    // Existing team table
    if (members.length === 0) {
      teamContent.appendChild(
        el('p', { className: 'muted-meta', style: 'margin: 0;', text: 'No additional team members added yet.' })
      );
      return;
    }

    teamContent.appendChild(
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Email' }),
              el('th', { text: 'Name' }),
              el('th', { text: 'Role' }),
              el('th', { text: 'Status' }),
              el('th', { className: 'text-right', text: 'Action' }),
            ]),
          ]),
          el(
            'tbody',
            {},
            members.map((m) => {
              const isPrimaryOwner = db.isBootstrappedOwnerEmail(m.email);
              const roleSel = el(
                'select',
                { className: 'form-select', style: 'min-height: 32px; width: auto; min-width: 112px;', disabled: isPrimaryOwner },
                db.TEAM_ROLES.map((r) => el('option', { value: r, text: r }))
              );
              roleSel.value = m.role;
              roleSel.addEventListener('change', async () => {
                try {
                  await db.saveTeamMember({ ...m, role: roleSel.value });
                  toast(`Updated ${m.email} to ${roleSel.value}.`, 'success');
                } catch (err) {
                  roleSel.value = m.role;
                  toast(`Could not update role: ${err.message}`, 'error');
                }
              });

              const toggleBtn = isPrimaryOwner
                ? el('span', { className: 'muted-meta', style: 'font-size: 12px; font-weight: 600;', text: 'Primary Owner' })
                : el('button', {
                    type: 'button',
                    className: 'btn btn-secondary btn-sm',
                    text: m.isActive ? 'Disable' : 'Enable',
                    onClick: async () => {
                      try {
                        await db.saveTeamMember({ ...m, isActive: !m.isActive });
                        toast(`${m.email} ${m.isActive ? 'disabled' : 'enabled'}.`, 'success');
                        renderTeamSection();
                      } catch (err) {
                        toast(`Could not update status: ${err.message}`, 'error');
                      }
                    },
                  });

              const removeBtn = isPrimaryOwner
                ? null
                : el('button', {
                    type: 'button',
                    className: 'btn btn-ghost btn-sm',
                    style: 'color: var(--status-danger);',
                    text: 'Remove',
                    onClick: async () => {
                      const ok = await confirmDialog({
                        title: 'Remove Team Member?',
                        message: `Remove ${m.email} from the shared studio database? They will immediately lose access on all devices.`,
                        confirmLabel: 'Remove',
                        danger: true,
                      });
                      if (!ok) return;
                      try {
                        await db.removeTeamMember(m.email);
                        toast(`Removed ${m.email}.`, 'success');
                        renderTeamSection();
                      } catch (err) {
                        toast(`Could not remove: ${err.message}`, 'error');
                      }
                    },
                  });

              return el('tr', {}, [
                el('td', { style: 'font-weight: 600; word-break: break-all;', text: m.email }),
                el('td', { text: m.displayName || '—' }),
                el('td', {}, [roleSel]),
                el('td', { text: m.isActive ? 'Active' : 'Disabled' }),
                el('td', { className: 'text-right' }, [
                  el('div', { style: 'display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end;' }, [
                    toggleBtn,
                    removeBtn,
                  ]),
                ]),
              ]);
            })
          ),
        ]),
      ])
    );
  }

  renderTeamSection();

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
    disabled: !canManage,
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
    disabled: !canManage,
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
    disabled: !canManage,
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
