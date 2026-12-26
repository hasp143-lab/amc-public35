# Firestore Security Specification (Single-User Exact-UID Isolation)

## 1. Core Data Invariants
1. **Single Authorized Owner**: Only the single Firebase Authentication account with the exact configured UID (`authorizedUid()`) may read or write any document across all 7 collections (`vouchers`, `layoutConfigs`, `expenditureHeads`, `annualAllocations`, `budgetTransactions`, `contractedProjects`, `contractHistory`).
2. **No Anonymous or Cross-User Reads**: Unauthenticated requests (`request.auth == null`) and any other authenticated UID (`request.auth.uid != authorizedUid()`) are rejected with `PERMISSION_DENIED`.
3. **Immutable Ledger Integrity**: `budgetTransactions` and `contractHistory` are strictly append-only (`update` and `delete` always denied).
4. **Non-Deletable Master Records**: `expenditureHeads`, `annualAllocations`, and `contractedProjects` prohibit deletion (`delete` denied; heads deactivate via `isActive`, contracts cancel via `status: 'cancelled'`).
5. **Server Timestamp & Schema Enforcement**: All writes validate required keys, allowed keys (`hasOnly`), string length bounds, non-negative integer cents where applicable, bounded array sizes, `ownerId == request.auth.uid`, and server timestamps (`request.time`).

## 2. Adversarial Payloads ("Dirty Dozen") Tested Against Rules
1. Unauthenticated read (`request.auth == null`) on `/vouchers` -> `PERMISSION_DENIED`
2. Unauthenticated write on `/vouchers/{id}` -> `PERMISSION_DENIED`
3. Different authenticated UID (`uid != authorizedUid()`) reading `/vouchers/{id}` -> `PERMISSION_DENIED`
4. Different authenticated UID claiming matching email without matching exact UID -> `PERMISSION_DENIED`
5. Shadow/ghost field injection (`isAdmin: true`) on voucher create -> `PERMISSION_DENIED`
6. Oversized document ID (> 128 chars or invalid characters `../`) -> `PERMISSION_DENIED`
7. Oversized `paymentParticulars` (> 5000 chars) or unbounded `lineItems` (> 100 items) -> `PERMISSION_DENIED`
8. Spoofed `ownerId` (`ownerId != request.auth.uid`) -> `PERMISSION_DENIED`
9. Client-spoofed `createdAtServer` / `updatedAtServer` (`!= request.time`) -> `PERMISSION_DENIED`
10. Attempt to mutate `ownerId` or `createdAtServer` on voucher update -> `PERMISSION_DENIED`
11. Attempt to update or delete an existing immutable `budgetTransactions` or `contractHistory` entry -> `PERMISSION_DENIED`
12. Attempt to delete an `expenditureHeads`, `annualAllocations`, or `contractedProjects` document -> `PERMISSION_DENIED`
