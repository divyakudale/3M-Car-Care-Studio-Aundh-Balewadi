// Reusable DOM & UI helpers: safe element builder, toast, modal, confirm, pagination (Spec §11, §12, §16).

// Safe DOM builder — sets text via textContent to prevent XSS (Spec §12).
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs || {})) {
    if (val === undefined || val === null || val === false) continue;
    if (key === 'className') {
      node.className = val;
    } else if (key === 'text') {
      node.textContent = String(val);
    } else if (key === 'dataset' && typeof val === 'object') {
      for (const [dKey, dVal] of Object.entries(val)) {
        node.dataset[dKey] = String(dVal);
      }
    } else if (key.startsWith('on') && typeof val === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (key === 'checked' || key === 'disabled' || key === 'required' || key === 'readOnly') {
      node[key] = Boolean(val);
    } else if (key === 'value') {
      node.value = String(val);
    } else {
      node.setAttribute(key, String(val));
    }
  }

  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

export function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function toast(message, type = 'info', durationMs = 3600) {
  const region = document.getElementById('toast-region');
  if (!region) return;

  const item = el('div', {
    className: `toast toast-${type}`,
    role: 'status',
    text: message,
  });
  region.appendChild(item);

  window.setTimeout(() => {
    item.remove();
  }, durationMs);
}

// Spec §9: Disable Save button on first click until async work finishes.
export async function withSubmitLock(button, asyncFn) {
  if (!button || button.disabled) return;
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Saving...';
  try {
    return await asyncFn();
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

let activeModalCleanup = null;

export function closeModal(force = false) {
  const root = document.getElementById('modal-root');
  if (!root || root.hidden) return;
  if (!force && typeof root._dirtyCheck === 'function' && root._dirtyCheck()) {
    confirmDialog({
      title: 'Discard unsaved changes?',
      message: 'You have unsaved edits in this form. Leaving now will discard them.',
      confirmLabel: 'Discard changes',
      cancelLabel: 'Keep editing',
      danger: true,
    }).then((confirmed) => {
      if (confirmed) closeModal(true);
    });
    return;
  }
  if (activeModalCleanup) {
    activeModalCleanup();
    activeModalCleanup = null;
  }
  root._dirtyCheck = null;
  clearNode(root);
  root.hidden = true;
}

export function openModal({ title, body, footer = null, dirtyCheck = null, dialogClass = '', onClose = null }) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  closeModal(true);
  root._dirtyCheck = dirtyCheck;

  const closeBtn = el('button', {
    type: 'button',
    className: 'modal-close',
    'aria-label': 'Close dialog',
    text: '×',
    onClick: () => closeModal(false),
  });

  const dialog = el('div', { className: `modal-dialog ${dialogClass}`.trim(), role: 'dialog', 'aria-modal': 'true' }, [
    el('div', { className: 'modal-header' }, [
      el('h2', { className: 'modal-title', text: title }),
      closeBtn,
    ]),
    el('div', { className: 'modal-body' }, body),
    footer ? el('div', { className: 'modal-footer' }, footer) : null,
  ]);

  const onBackdropClick = (e) => {
    if (e.target === root) closeModal(false);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') closeModal(false);
  };

  root.addEventListener('click', onBackdropClick);
  document.addEventListener('keydown', onKeyDown);
  activeModalCleanup = () => {
    root.removeEventListener('click', onBackdropClick);
    document.removeEventListener('keydown', onKeyDown);
    if (typeof onClose === 'function') onClose();
  };

  root.appendChild(dialog);
  root.hidden = false;
  const firstInput = dialog.querySelector('input, select, textarea, button:not(.modal-close)');
  if (firstInput) firstInput.focus();
}

// Spec §11: Confirmation dialog instead of window.confirm / window.alert.
export function confirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
}) {
  return new Promise((resolve) => {
    const overlay = el('div', {
      className: 'modal-root',
      style: 'z-index: 70;',
    });

    const cleanup = (result) => {
      document.removeEventListener('keydown', onEsc);
      overlay.remove();
      resolve(result);
    };

    const onEsc = (e) => {
      if (e.key === 'Escape') cleanup(false);
    };
    document.addEventListener('keydown', onEsc);

    const dialog = el('div', { className: 'modal-dialog', style: 'max-width: 420px;' }, [
      el('div', { className: 'modal-header' }, [
        el('h2', { className: 'modal-title', text: title }),
      ]),
      el('div', { className: 'modal-body' }, [
        el('p', { style: 'margin: 0; color: var(--text-secondary);', text: message }),
      ]),
      el('div', { className: 'modal-footer' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          text: cancelLabel,
          onClick: () => cleanup(false),
        }),
        el('button', {
          type: 'button',
          className: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
          text: confirmLabel,
          onClick: () => cleanup(true),
        }),
      ]),
    ]);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup(false);
    });
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
  });
}

export function renderPagination({ page, pageSize, total, onPageChange }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return el('div', { className: 'pagination' }, [
    el('span', { className: 'tabular-nums', text: `Showing ${start}–${end} of ${total}` }),
    el('div', { className: 'pagination-controls' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: 'Previous',
        disabled: page <= 1,
        onClick: () => onPageChange(page - 1),
      }),
      el('span', { className: 'tabular-nums', text: `Page ${page} / ${totalPages}` }),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: 'Next',
        disabled: page >= totalPages,
        onClick: () => onPageChange(page + 1),
      }),
    ]),
  ]);
}

export function renderEmptyState({ title, text, actionLabel = '', onAction = null }) {
  return el('div', { className: 'empty-state' }, [
    el('h3', { className: 'empty-state-title', text: title }),
    el('p', { className: 'empty-state-text', text: text }),
    actionLabel && onAction
      ? el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: actionLabel,
          onClick: onAction,
        })
      : null,
  ]);
}

// Spec §11: Storage unavailable screen when IndexedDB is blocked.
export function renderStorageUnavailable(root) {
  clearNode(root);
  root.appendChild(
    el('div', { className: 'auth-screen' }, [
      el('div', { className: 'auth-card' }, [
        el('div', { className: 'auth-brand' }, [
          el('div', { className: 'auth-logo', text: '3M' }),
          el('div', {}, [
            el('h1', { className: 'auth-title', text: 'Storage Unavailable' }),
            el('p', { className: 'auth-subtitle', text: 'IndexedDB is blocked in this browser.' }),
          ]),
        ]),
        el('p', {
          style: 'font-size: 14px; color: var(--text-secondary); margin: 0;',
          text: 'Studio Billing stores all customers, vehicles, jobs, and invoices locally in IndexedDB. Disable private browsing or allow site storage, then reload.',
        }),
      ]),
    ])
  );
}
