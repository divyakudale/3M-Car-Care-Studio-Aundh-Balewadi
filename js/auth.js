// PIN authentication, SHA-256 hashing, 5-attempt 60s lockout, and 15-min inactivity timer (Spec §8.1, §12).
import * as db from './db.js';
import { ROLES, isValidPin } from './models.js';
import { el, clearNode, toast, withSubmitLock } from './ui.js';
import {
  getCurrentFirebaseUser,
  signInWithGoogle,
  signOutGoogle,
} from './firebaseClient.js';

const SESSION_KEY = 'studio_billing_session';
const LOCK_KEY = 'studio_billing_lock';
const INACTIVITY_MS = 15 * 60 * 1000;
const LOCKOUT_SECONDS = 60;
const MAX_ATTEMPTS = 5;

let currentSession = null;
let inactivityTimerId = null;
let onAuthChangeCallback = null;

export async function hashPin(pin) {
  const bytes = new TextEncoder().encode(String(pin));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getSession() {
  return currentSession;
}

export function isAuthenticated() {
  return Boolean(currentSession && currentSession.role);
}

export function isAdmin() {
  return currentSession?.role === ROLES.ADMIN;
}

export function getRoleLabel() {
  return isAdmin() ? 'Admin' : 'Staff';
}

function saveSessionToTab(session) {
  try {
    if (session) {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore sessionStorage errors
  }
}

function loadSessionFromTab() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.role || !parsed.lastActivity) return null;
    if (Date.now() - parsed.lastActivity > INACTIVITY_MS) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getLockState() {
  try {
    const raw = sessionStorage.getItem(LOCK_KEY);
    return raw ? JSON.parse(raw) : { attempts: 0, lockUntil: 0 };
  } catch {
    return { attempts: 0, lockUntil: 0 };
  }
}

function setLockState(state) {
  try {
    sessionStorage.setItem(LOCK_KEY, JSON.stringify(state));
  } catch {
    // Ignore
  }
}

function resetActivityTimer() {
  if (!currentSession) return;
  currentSession.lastActivity = Date.now();
  saveSessionToTab(currentSession);
  if (inactivityTimerId) window.clearTimeout(inactivityTimerId);
  inactivityTimerId = window.setTimeout(() => {
    logout('Session locked after 15 minutes of inactivity.');
  }, INACTIVITY_MS);
}

export function initActivityListeners() {
  const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
  let throttled = false;
  const handler = () => {
    if (!currentSession || throttled) return;
    throttled = true;
    resetActivityTimer();
    window.setTimeout(() => {
      throttled = false;
    }, 5000);
  };
  for (const evt of events) {
    window.addEventListener(evt, handler, { passive: true });
  }
}

export function logout(reason = '') {
  currentSession = null;
  saveSessionToTab(null);
  if (inactivityTimerId) {
    window.clearTimeout(inactivityTimerId);
    inactivityTimerId = null;
  }
  if (reason) toast(reason, 'info');
  if (onAuthChangeCallback) onAuthChangeCallback();
}

export async function signOutCloudAccount() {
  currentSession = null;
  saveSessionToTab(null);
  if (inactivityTimerId) {
    window.clearTimeout(inactivityTimerId);
    inactivityTimerId = null;
  }
  db.clearCloudUser();
  await signOutGoogle();
  toast('Signed out of Google account.', 'info');
  if (onAuthChangeCallback) onAuthChangeCallback();
}

// Cloud Sync Google Sign-In gate (required before accessing synced studio data).
export function renderGoogleSignIn(root, onSignedIn) {
  clearNode(root);
  const errorEl = el('p', { className: 'auth-error', text: '' });
  const googleBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    style: 'width: 100%; min-height: 46px; font-size: 14.5px; display: inline-flex; align-items: center; justify-content: center; gap: 10px;',
    text: 'Continue with Google',
  });

  googleBtn.addEventListener('click', async () => {
    errorEl.textContent = '';
    googleBtn.disabled = true;
    const prevText = googleBtn.textContent;
    googleBtn.textContent = 'Signing in...';
    try {
      const user = await signInWithGoogle();
      if (user && onSignedIn) onSignedIn(user);
    } catch (err) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        errorEl.textContent = 'Sign-in cancelled. Click again to continue.';
      } else if (code === 'auth/popup-blocked') {
        errorEl.textContent = 'Popup was blocked by your browser. Please allow popups for this site and try again.';
      } else {
        errorEl.textContent = err?.message || 'Could not sign in with Google.';
      }
    } finally {
      googleBtn.disabled = false;
      googleBtn.textContent = prevText;
    }
  });

  root.appendChild(
    el('div', { className: 'auth-screen' }, [
      el('div', { className: 'auth-card' }, [
        el('div', { className: 'auth-brand' }, [
          el('div', { className: 'auth-logo', text: '3M' }),
          el('div', {}, [
            el('h1', { className: 'auth-title', text: 'Studio Billing' }),
            el('p', { className: 'auth-subtitle', text: '3M Car Care Studio · Aundh-Balewadi' }),
          ]),
        ]),
        el('p', {
          className: 'muted-meta',
          style: 'margin: 0 0 18px; line-height: 1.5; font-size: 13.5px;',
          text: 'Sign in with your approved Google account (Owner, Admin, Manager, or Staff) to access the live shared 3M Car Care Studio data across all devices.',
        }),
        googleBtn,
        errorEl,
      ]),
    ])
  );
}

// Screen shown to signed-in Google accounts that are not yet approved for the shared studio workspace.
export function renderAccessPending(root, { email = '', requestStatus = null, onRequest, onRecheck, onSignOut }) {
  clearNode(root);
  const statusMsg =
    requestStatus === 'PENDING'
      ? 'Your access request has been sent. Ask the Studio Owner or Admin to approve it in Settings → Team & Multi-Device Access.'
      : requestStatus === 'REJECTED'
        ? 'Your previous access request was declined. Contact the Studio Owner or submit a new request.'
        : 'This Google account is not yet authorized to view the studio data. Ask the Studio Owner or Admin to add this email in Settings → Team & Multi-Device Access, or send a request below.';

  const feedbackEl = el('p', { className: 'auth-error', text: '' });

  const requestBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    style: 'width: 100%; min-height: 44px;',
    text: requestStatus === 'PENDING' ? 'Request Already Sent' : 'Request Studio Access',
    disabled: requestStatus === 'PENDING',
  });
  requestBtn.addEventListener('click', async () => {
    feedbackEl.textContent = '';
    requestBtn.disabled = true;
    const prev = requestBtn.textContent;
    requestBtn.textContent = 'Sending request...';
    try {
      await onRequest();
      requestBtn.textContent = 'Request Sent';
      toast('Access request sent to the Studio Owner.', 'success');
    } catch (err) {
      requestBtn.disabled = false;
      requestBtn.textContent = prev;
      feedbackEl.textContent = err?.message || 'Could not send access request.';
    }
  });

  const recheckBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    style: 'flex: 1;',
    text: 'Check Again',
    onClick: async () => {
      feedbackEl.textContent = '';
      recheckBtn.disabled = true;
      try {
        await onRecheck();
      } catch (err) {
        feedbackEl.textContent = err?.message || 'Could not verify access.';
      } finally {
        recheckBtn.disabled = false;
      }
    },
  });

  const switchBtn = el('button', {
    type: 'button',
    className: 'btn btn-ghost',
    style: 'flex: 1;',
    text: 'Switch Account',
    onClick: async () => {
      await onSignOut();
    },
  });

  root.appendChild(
    el('div', { className: 'auth-screen' }, [
      el('div', { className: 'auth-card' }, [
        el('div', { className: 'auth-brand' }, [
          el('div', { className: 'auth-logo', text: '3M' }),
          el('div', {}, [
            el('h1', { className: 'auth-title', text: 'Approval Required' }),
            el('p', { className: 'auth-subtitle', text: '3M Car Care Studio · Shared Workspace' }),
          ]),
        ]),
        el('div', {
          style: 'background: var(--bg-canvas); border: 1px solid var(--border-hairline); border-radius: var(--radius-md); padding: 10px 12px; margin-bottom: 14px; font-size: 13px;',
        }, [
          el('div', { className: 'muted-meta', style: 'font-size: 11.5px; margin-bottom: 2px;', text: 'Signed in as' }),
          el('div', { style: 'font-weight: 600; word-break: break-all;', text: email || 'Unknown account' }),
        ]),
        el('p', {
          className: 'muted-meta',
          style: 'margin: 0 0 16px; line-height: 1.5; font-size: 13.5px;',
          text: statusMsg,
        }),
        requestBtn,
        el('div', { style: 'display: flex; gap: 8px; margin-top: 10px;' }, [recheckBtn, switchBtn]),
        feedbackEl,
      ]),
    ])
  );
}

export async function initAuth(onAuthChange) {
  onAuthChangeCallback = onAuthChange;
  const settings = await db.get('settings', 1);
  if (!settings || !settings.adminPinHash) {
    currentSession = null;
    saveSessionToTab(null);
    return { needsSetup: true, authenticated: false };
  }
  const restored = loadSessionFromTab();
  if (restored) {
    currentSession = restored;
    resetActivityTimer();
    return { needsSetup: false, authenticated: true };
  }
  return { needsSetup: false, authenticated: false };
}

// First-run Admin PIN setup screen (Spec §8.1).
export function renderFirstRunSetup(root, onComplete) {
  clearNode(root);

  const adminPinInput = el('input', {
    type: 'password',
    inputMode: 'numeric',
    maxLength: '4',
    className: 'form-input mono',
    placeholder: '4-digit Admin PIN',
    autocomplete: 'new-password',
  });
  const confirmPinInput = el('input', {
    type: 'password',
    inputMode: 'numeric',
    maxLength: '4',
    className: 'form-input mono',
    placeholder: 'Confirm Admin PIN',
    autocomplete: 'new-password',
  });
  const staffPinInput = el('input', {
    type: 'password',
    inputMode: 'numeric',
    maxLength: '4',
    className: 'form-input mono',
    placeholder: 'Optional 4-digit Staff PIN',
    autocomplete: 'new-password',
  });
  const errorBox = el('div', { className: 'field-error', style: 'min-height: 18px;' });
  const submitBtn = el('button', {
    type: 'submit',
    className: 'btn btn-primary',
    style: 'width: 100%; margin-top: 8px;',
    text: 'Save PINs and Continue',
  });

  const form = el(
    'form',
    {
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.textContent = '';
        const adminPin = adminPinInput.value.trim();
        const confirmPin = confirmPinInput.value.trim();
        const staffPin = staffPinInput.value.trim();

        if (!isValidPin(adminPin)) {
          errorBox.textContent = 'Admin PIN must be exactly 4 digits.';
          return;
        }
        if (adminPin !== confirmPin) {
          errorBox.textContent = 'Admin PIN and confirmation do not match.';
          return;
        }
        if (staffPin && !isValidPin(staffPin)) {
          errorBox.textContent = 'Staff PIN must be exactly 4 digits (or leave blank).';
          return;
        }
        if (staffPin && staffPin === adminPin) {
          errorBox.textContent = 'Staff PIN must be different from Admin PIN.';
          return;
        }

        await withSubmitLock(submitBtn, async () => {
          const settings = await db.get('settings', 1);
          const adminPinHash = await hashPin(adminPin);
          const staffPinHash = staffPin ? await hashPin(staffPin) : '';
          await db.update('settings', { ...settings, adminPinHash, staffPinHash }, ROLES.ADMIN);
          await db.logAudit({
            entity: 'settings',
            entityId: 1,
            action: 'LOGIN',
            newValue: { setup: true, role: ROLES.ADMIN },
            by: ROLES.ADMIN,
          });
          currentSession = { role: ROLES.ADMIN, loggedInAt: Date.now(), lastActivity: Date.now() };
          saveSessionToTab(currentSession);
          resetActivityTimer();
          toast('Admin PIN configured. Welcome to Studio Billing.', 'success');
          onComplete();
        });
      },
    },
    [
      el('div', { className: 'form-field', style: 'margin-bottom: 12px;' }, [
        el('label', { className: 'form-label', text: 'Admin PIN (4 digits) *' }),
        adminPinInput,
      ]),
      el('div', { className: 'form-field', style: 'margin-bottom: 12px;' }, [
        el('label', { className: 'form-label', text: 'Confirm Admin PIN *' }),
        confirmPinInput,
      ]),
      el('div', { className: 'form-field', style: 'margin-bottom: 12px;' }, [
        el('label', { className: 'form-label', text: 'Staff PIN (optional — can be set later)' }),
        staffPinInput,
      ]),
      errorBox,
      submitBtn,
    ]
  );

  root.appendChild(
    el('div', { className: 'auth-screen' }, [
      el('div', { className: 'auth-card' }, [
        el('div', { className: 'auth-brand' }, [
          el('div', { className: 'auth-logo', text: '3M' }),
          el('div', {}, [
            el('h1', { className: 'auth-title', text: 'First-Time Setup' }),
            el('p', { className: 'auth-subtitle', text: '3M Car Care Studio, Aundh-Balewadi' }),
          ]),
        ]),
        form,
      ]),
    ])
  );
  adminPinInput.focus();
}

// 4-digit PIN Pad Login screen (Spec §8.1).
export function renderPinLogin(root, onSuccess) {
  clearNode(root);
  let pin = '';
  let checking = false;
  let countdownTimer = null;

  const dots = [0, 1, 2, 3].map(() => el('div', { className: 'pin-dot' }));
  const errorEl = el('p', { className: 'auth-error', text: '' });
  const keyButtons = [];

  function syncDots() {
    dots.forEach((dot, idx) => {
      dot.classList.toggle('is-filled', idx < pin.length);
    });
  }

  function updateLockUI() {
    const lock = getLockState();
    const remainingMs = lock.lockUntil - Date.now();
    if (remainingMs > 0) {
      const secs = Math.ceil(remainingMs / 1000);
      errorEl.textContent = `Too many wrong attempts. Try again in ${secs}s.`;
      keyButtons.forEach((btn) => {
        btn.disabled = true;
      });
      if (!countdownTimer) {
        countdownTimer = window.setInterval(() => {
          const left = getLockState().lockUntil - Date.now();
          if (left <= 0) {
            window.clearInterval(countdownTimer);
            countdownTimer = null;
            setLockState({ attempts: 0, lockUntil: 0 });
            errorEl.textContent = '';
            keyButtons.forEach((btn) => {
              btn.disabled = false;
            });
          } else {
            errorEl.textContent = `Too many wrong attempts. Try again in ${Math.ceil(left / 1000)}s.`;
          }
        }, 500);
      }
      return true;
    }
    return false;
  }

  async function tryVerifyPin() {
    if (checking || pin.length !== 4 || updateLockUI()) return;
    checking = true;
    try {
      const settings = await db.get('settings', 1);
      const hashed = await hashPin(pin);
      let matchedRole = null;

      if (settings.adminPinHash && hashed === settings.adminPinHash) {
        matchedRole = ROLES.ADMIN;
      } else if (settings.staffPinHash && hashed === settings.staffPinHash) {
        matchedRole = ROLES.STAFF;
      }

      if (matchedRole) {
        setLockState({ attempts: 0, lockUntil: 0 });
        if (countdownTimer) {
          window.clearInterval(countdownTimer);
          countdownTimer = null;
        }
        window.removeEventListener('keydown', onKeyDown);
        await db.logAudit({
          entity: 'auth',
          entityId: 1,
          action: 'LOGIN',
          newValue: { role: matchedRole },
          by: matchedRole,
        });
        currentSession = { role: matchedRole, loggedInAt: Date.now(), lastActivity: Date.now() };
        saveSessionToTab(currentSession);
        resetActivityTimer();
        onSuccess();
      } else {
        const state = getLockState();
        const attempts = state.attempts + 1;
        if (attempts >= MAX_ATTEMPTS) {
          setLockState({ attempts, lockUntil: Date.now() + LOCKOUT_SECONDS * 1000 });
          pin = '';
          syncDots();
          updateLockUI();
        } else {
          setLockState({ attempts, lockUntil: 0 });
          pin = '';
          syncDots();
          errorEl.textContent = `Incorrect PIN (${attempts}/${MAX_ATTEMPTS} attempts).`;
        }
      }
    } catch (err) {
      errorEl.textContent = 'Unable to verify PIN.';
    } finally {
      checking = false;
    }
  }

  function pushDigit(d) {
    if (checking || updateLockUI()) return;
    if (pin.length >= 4) return;
    errorEl.textContent = '';
    pin += d;
    syncDots();
    if (pin.length === 4) {
      tryVerifyPin();
    }
  }

  function popDigit() {
    if (checking || updateLockUI()) return;
    pin = pin.slice(0, -1);
    syncDots();
  }

  function clearPin() {
    if (checking || updateLockUI()) return;
    pin = '';
    errorEl.textContent = '';
    syncDots();
  }

  const onKeyDown = (e) => {
    if (/^\d$/.test(e.key)) {
      pushDigit(e.key);
    } else if (e.key === 'Backspace') {
      popDigit();
    } else if (e.key === 'Escape') {
      clearPin();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Back'];
  const keypad = el('div', { className: 'pin-keypad' },
    keys.map((label) => {
      const isAction = label === 'Clear' || label === 'Back';
      const btn = el('button', {
        type: 'button',
        className: `pin-key ${isAction ? 'pin-key-action' : ''}`,
        text: label,
        onClick: () => {
          if (label === 'Clear') clearPin();
          else if (label === 'Back') popDigit();
          else pushDigit(label);
        },
      });
      keyButtons.push(btn);
      return btn;
    })
  );

  const fbUser = getCurrentFirebaseUser();
  root.appendChild(
    el('div', { className: 'auth-screen' }, [
      el('div', { className: 'auth-card' }, [
        el('div', { className: 'auth-brand' }, [
          el('div', { className: 'auth-logo', text: '3M' }),
          el('div', {}, [
            el('h1', { className: 'auth-title', text: 'Studio Billing' }),
            el('p', { className: 'auth-subtitle', text: 'Enter your 4-digit Admin or Staff PIN' }),
          ]),
        ]),
        el('div', { className: 'pin-dots', 'aria-label': 'PIN progress' }, dots),
        keypad,
        errorEl,
        fbUser?.email
          ? el('div', {
              style: 'margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border-hairline); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px;',
            }, [
              el('span', { className: 'muted-meta', text: fbUser.email }),
              el('button', {
                type: 'button',
                className: 'btn btn-ghost btn-sm',
                text: 'Switch Account',
                onClick: async () => {
                  window.removeEventListener('keydown', onKeyDown);
                  await signOutCloudAccount();
                },
              }),
            ])
          : null,
      ]),
    ])
  );

  updateLockUI();
}
