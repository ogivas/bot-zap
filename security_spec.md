# AtendeZap Multi-Tenant SaaS Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Super Admin Identity**: Only verified Google accounts with `email == 'alexalvesbarbosaadd@gmail.com'` and `email_verified == true` hold Super Admin privileges (`platformConfig` writes, listing/managing all `tenants`, granting unlimited access, blocking/unblocking companies).
2. **Tenant Isolation**: Every company owns a distinct `tenantId`. Operational workspace collections (`/workspaces/{tenantId}/**`) are strictly accessible only to the verified user whose `/userMemberships/{uid}.tenantId == tenantId` (or legacy `tenantId == request.auth.uid`) or the Super Admin. Company A can never read, list, create, update, or delete Company B's data.
3. **Atomic Registration & Anti-Escalation**: Creating a `/userMemberships/{uid}` requires `existsAfter(/tenants/{tenantId})` with `ownerUid == request.auth.uid`, forbids self-assigning `role: 'super_admin'`, and enforces `unlimitedAccess == false` and bounded `accessExpiresAtMs` matching `platformConfig/billing.trialDays` on self-registration.
4. **Strict Billing Boundaries**: Tenant owners cannot self-grant `unlimitedAccess: true`, cannot bypass `status == 'blocked'`, cannot alter `ownerUid`/`tenantId`/`createdAt`, and can only update billing fields with a non-empty distinct `lastPaymentId` and bounded expiration delta.
5. **Immutable Audit Trails & Timestamps**: All `createdAt`/`updatedAt` timestamps must match `request.time`; chat messages under `/messages/{messageId}` remain append-only (`update: if false`).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Non-SuperAdmin writing `/platformConfig/billing`**: Regular tenant tries to set `price30d: 0.01` or `trialDays: 999`.
2. **Cross-Tenant Read**: Tenant A tries `get(/workspaces/tenant_B/conversations/conv_1)`.
3. **Cross-Tenant List**: Tenant A tries `list(/workspaces/tenant_B/knowledge)` without matching `ownerId` and membership.
4. **Self-Assigned Super Admin Role**: New user tries creating `/userMemberships/{uid}` with `role: 'super_admin'`.
5. **Membership Hijacking**: Attacker tries creating `/userMemberships/{attackerUid}` pointing to `tenantId: 'tenant_victim'`.
6. **Self-Granted Unlimited Access**: Tenant tries creating `/tenants/{tenantId}` with `unlimitedAccess: true`.
7. **Forged 10-Year Free Trial**: New tenant tries creating `/tenants/{tenantId}` with `accessExpiresAtMs: request.time + 3650 days` when `trialDays == 7`.
8. **Blocked Tenant Self-Unblock**: Blocked tenant (`status: 'blocked'`) tries updating `status: 'active'` or clearing `blockedReason`.
9. **Shadow Field Injection**: Tenant updates `/tenants/{tenantId}` with extra ghost field `isSuperAdmin: true`.
10. **Email Spoofing (Unverified)**: Request with `email: 'alexalvesbarbosaadd@gmail.com'` and `email_verified: false` tries reading `/tenants`.
11. **ID Poisoning**: Document creation with 200-char or invalid-character `tenantId: '../admin'`.
12. **Timestamp Forgery**: Document creation with client-forged `createdAt` not equal to `request.time`.
