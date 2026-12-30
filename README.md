# Studio Billing — 3M Car Care Studio, Aundh-Balewadi

Browser-based billing and workshop management software built with plain HTML, CSS, and vanilla JavaScript (ES modules).

## How to Open the App

1. Serve the project directory over HTTP (ES modules require a local or hosted HTTP server rather than `file://`), or open the hosted app URL.
2. On first launch, configure a 4-digit **Admin PIN** (and optionally a 4-digit **Staff PIN**).
3. Enter your PIN on the keypad to unlock the workspace.

## Where Data Is Stored

- All business records (`customers`, `vehicles`, `services`, `jobs`, `jobItems`, `invoices`, `payments`, `settings`, `auditLog`) are stored locally in the browser's **IndexedDB** database (`studio_billing_db`).
- Only lightweight UI preferences (such as the last opened tab) use `localStorage`.
- Private/incognito modes that block IndexedDB will display a **Storage Unavailable** notice.

## Backup & Restore

- Full JSON Backup / Restore and Clear Data controls will be completed in **Phase 5** under **Settings** (Admin only).
- Until then, keep your browser profile intact and avoid clearing site data for this origin.
