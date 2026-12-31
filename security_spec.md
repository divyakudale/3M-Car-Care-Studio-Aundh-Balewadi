# Studio Billing — Firestore Security Specification

## 1. Data Invariants
- All studio data lives under `/users/{uid}/...` and is strictly isolated to the verified Google account matching `request.auth.uid == uid` and `request.auth.token.email_verified == true`.
- Every document stores an immutable `ownerId` matching `request.auth.uid`.
- Every document ID path variable must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
- Every `allow list` query enforces `resource.data.ownerId == request.auth.uid`.
- All `createdAt` timestamps equal `request.time` on create and remain immutable on update.
- All `updatedAt` timestamps equal `request.time` on create and update.
- `auditLog` entries are append-only (update and delete denied).
- `invoices` and `jobs` cannot be hard-deleted by clients (soft-delete/void preserves retired sequential numbers permanently).
- `itemsSnapshot` arrays on invoices are bounded to `<= 100` entries and validate element 0 is a map when non-empty.
- Every string field has strict `.size()` upper bounds, and all writes enforce strict `hasAll` / `hasOnly` key allowlists.

## 2. Dirty Dozen Adversarial Payloads (all must return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /users/uidA/customers/1` with `auth = null`.
2. **Unverified Email**: `GET /users/uidA/customers/1` with `auth.uid = uidA`, `email_verified = false`.
3. **Cross-Tenant Read**: `GET /users/uidA/invoices/1` with `auth.uid = uidB`.
4. **Cross-Tenant List Scraping**: `LIST /users/uidA/customers` with `auth.uid = uidB`.
5. **Owner Spoofing on Create**: `CREATE /users/uidA/customers/1` with `ownerId: "uidB"`.
6. **Shadow Field Injection**: `CREATE /users/uidA/customers/1` with extra field `isSuperAdmin: true`.
7. **ID Poisoning**: `CREATE /users/uidA/customers/<150-char string>` or containing `/`.
8. **Type / Size Poisoning on Update**: `UPDATE /users/uidA/customers/1` setting `name` to a 500-char string or boolean.
9. **Immutable Field Tampering**: `UPDATE /users/uidA/invoices/1` modifying `createdAt` or `ownerId`.
10. **Client Timestamp Spoofing**: `CREATE /users/uidA/jobs/1` with fake `createdAt` instead of `request.time`.
11. **Audit Log Tampering**: `UPDATE` or `DELETE /users/uidA/auditLog/1` by owner.
12. **Hard Delete Retired Invoice/Job**: `DELETE /users/uidA/invoices/1` or `DELETE /users/uidA/jobs/1`.
