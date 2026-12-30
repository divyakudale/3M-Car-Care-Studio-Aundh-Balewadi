# Studio Billing — 3M Car Care Studio, Aundh-Balewadi

Browser-based billing and workshop management software built with HTML, CSS, vanilla JavaScript (ES modules), IndexedDB, and jsPDF.

## Deploy Live on GitHub Pages

This project includes a ready-to-use GitHub Actions workflow (`.github/workflows/deploy.yml`) and uses relative asset paths (`./`) and hash routing (`#/`), so it works directly at `https://<your-username>.github.io/<repo-name>/`.

1. Create a new repository on GitHub (for example, `studio-billing`).
2. Push this project to the `main` branch (via GitHub Desktop, VS Code, or Git CLI):
   ```bash
   git init
   git add .
   git commit -m "Initial commit: Studio Billing"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<repo-name>.git
   git push -u origin main
   ```
3. On GitHub, open **Settings → Pages**.
4. Under **Build and deployment → Source**, choose **GitHub Actions**.
5. Wait ~1 minute for the workflow in the **Actions** tab to finish — your live URL will appear under **Settings → Pages**.

## First Launch & Local Data

- On first launch, configure a 4-digit **Admin PIN** (and optionally a 4-digit **Staff PIN**).
- All business records (`customers`, `vehicles`, `services`, `jobs`, `jobItems`, `invoices`, `payments`, `settings`, `auditLog`) are stored locally in the browser's **IndexedDB** (`studio_billing_db`) — no backend server or database setup is required.
- Use **Settings → Backup & Restore** to export/import JSON backups regularly.

> **Privacy note:** Before pushing to a *public* GitHub repository, consider removing any sample customer PDFs inside `public/assets/aistudio/` (keep `public/assets/3m_studio_logo.png`), or keep the repository **Private**.
