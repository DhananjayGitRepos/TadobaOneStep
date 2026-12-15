# Security Specification — Tadoba One Step Solution

## 1. Data Invariants
1. **Verified Identity Gate**: Every database operation requires an authenticated Firebase user with `email_verified == true`.
2. **RBAC Tier Separation**:
   - `admin`: Bootstrapped owner (`truesathivehicleinsurance@gmail.com`) or users explicitly promoted to `role == 'admin'` with `active == true`. Can manage Rate Master, Users, Company Settings, Internal Costs (`internalRateCosts`), and Financial Profit Ledgers (`financialLedgers`).
   - `staff`: Activated staff (`role == 'staff'` and `active == true`). Can manage Customers, Quotations, Invoices, Payments, Bookings, Tour Reminders, and view non-sensitive selling prices. Strictly blocked from reading or writing `internalRateCosts`, `financialLedgers`, `companySettings` writes, or `users` role elevation.
3. **No Self-Assigned Privileges**: A user registering their own `users/{userId}` profile cannot assign themselves `role == 'admin'` or `active == true` (unless matching the verified bootstrap admin email).
4. **PII Isolation**: `users/{userId}` documents (containing personal user emails and role flags) are readable only by the document owner or an Admin—never via blanket signed-in list queries.
5. **Financial Integrity**: Internal cost collections (`internalRateCosts`, `financialLedgers`) deny all `staff` reads and writes at the Firestore rule layer.
6. **Immutability & Bounds**: Document IDs must match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), strings are length-bounded, arrays (`safariItems`, `accommodationItems`, `additionalServices`) are bounded (`<= 40` / `<= 20` / `<= 30`), and `createdAt` / `createdByUid` remain immutable on update.

## 2. Dirty Dozen Attack Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated read of `/customers/{id}` -> DENIED (`request.auth == null`).
2. Unverified email (`email_verified: false`) attempting write to `/customers/{id}` -> DENIED.
3. Non-active or newly registered user attempting to create `/users/{uid}` with `role: "admin"` -> DENIED.
4. Staff user attempting to update their own `/users/{uid}` `role` or `canEditSellingPrice` -> DENIED.
5. Staff user attempting to read `/financialLedgers/{id}` -> DENIED.
6. Staff user attempting to read or write `/internalRateCosts/{id}` -> DENIED.
7. Staff user attempting to modify `/companySettings/default` -> DENIED.
8. Staff user attempting to update `/safariRates/{id}` -> DENIED.
9. Shadow field injection: creating `/customers/{id}` with extra unknown field `isAdminBypass: true` -> DENIED (`keys().hasOnly(...)`).
10. ID poisoning: creating document with 500-char ID or invalid characters `../admin` -> DENIED (`isValidId`).
11. Unbounded array DoS: creating `/quotations/{id}` with `safariItems` array > 40 items -> DENIED.
12. Cross-user profile snooping: Staff user attempting `get` or `list` on `/users` -> DENIED.
