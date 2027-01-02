# Studio Billing — Firestore Security Specification (Shared Studio Workspace)

## 1. Data Invariants
- Shared studio data lives under `/studios/main/{collection}/{docId}`.
- Access to `/studios/main/...` requires a verified Google account (`request.auth.token.email_verified == true`) that is either:
  - the bootstrapped studio owner (`divyakudale8@gmail.com`, verified), OR
  - an active entry in `/studios/main/team/{emailKey}` where `data.isActive == true` and `data.email == request.auth.token.email.lower()`.
- Team membership management (`create`, `update`, `delete`, `list` on `/studios/main/team` and `/studios/main/accessRequests`) is restricted to `OWNER` and `ADMIN` roles (or the bootstrapped owner). The bootstrapped owner email cannot be removed or deactivated by another user.
- Every document in `/studios/main/...` stores `studioId == 'main'` and an immutable `ownerId` (set to `request.auth.uid` on create and unchanged on update).
- Every document ID path variable must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars) on single-document operations (`get`, `create`, `update`, `delete`).
- Every `allow list` query enforces `resource.data.studioId == studioId` (for shared studio collections) or `resource.data.ownerId == request.auth.uid` (for legacy `/users/{uid}` collections).
- All `createdAt` timestamps equal `request.time` on create and remain immutable on update.
- All `updatedAt` timestamps equal `request.time` on create and update.
- `auditLog` entries are append-only (update and delete denied).
- `invoices` and `jobs` cannot be hard-deleted by clients (soft-delete/void preserves retired sequential numbers permanently).
- `settings/main` full edits require `OWNER` or `ADMIN`; `MANAGER`/`STAFF` may only advance `counters` and `updatedAt` during job/invoice creation.
- Legacy `/users/{uid}/...` collections remain strictly isolated to `isOwner(uid)` as a migration source and backup.

## 2. Dirty Dozen Adversarial Payloads (all must return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /studios/main/customers/1` with `auth = null`.
2. **Unverified Email Spoof**: `GET /studios/main/customers/1` with `auth.token.email = "divyakudale8@gmail.com"`, `email_verified = false`.
3. **Unapproved User Read**: `GET /studios/main/invoices/1` with verified Google account not in `/studios/main/team`.
4. **Unapproved User List Scraping**: `LIST /studios/main/customers` with verified Google account not in `/studios/main/team`.
5. **Self-Promotion to Team**: `CREATE /studios/main/team/evil_gmail_com` with `role: "OWNER"` by an unapproved user or `STAFF` user.
6. **Deactivating Bootstrapped Owner**: `UPDATE /studios/main/team/divyakudale8_gmail_com` with `isActive: false` by another `ADMIN`.
7. **Shadow Field Injection**: `CREATE /studios/main/customers/1` with extra field `isSuperAdmin: true`.
8. **ID Poisoning**: `CREATE /studios/main/customers/<150-char string>` or containing `/`.
9. **Studio/Owner Spoofing on Create**: `CREATE /studios/main/customers/1` with `studioId: "other"` or `ownerId: "otherUid"`.
10. **Staff Editing Studio Settings/PINs**: `UPDATE /studios/main/settings/main` modifying `adminPinHash` or `taxRate` as a `STAFF` team member.
11. **Audit Log Tampering**: `UPDATE` or `DELETE /studios/main/auditLog/1` by owner.
12. **Hard Delete Retired Invoice/Job**: `DELETE /studios/main/invoices/1` or `DELETE /studios/main/jobs/1`.
