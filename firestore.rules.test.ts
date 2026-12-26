/**
 * Phase 0 TDD Security Rules Verification Spec for AtendeZap Multi-Tenant SaaS.
 * Documents the Dirty Dozen attack payloads expected to return PERMISSION_DENIED.
 */

export interface SecurityTestCase {
  id: string;
  description: string;
  actor: { uid: string; email: string; emailVerified: boolean };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_SECURITY_TESTS: SecurityTestCase[] = [
  {
    id: 'DD-01',
    description: 'Regular tenant attempts to modify global platform billing prices',
    actor: { uid: 'user_a', email: 'buyer@empresa.com', emailVerified: true },
    operation: 'update',
    path: '/platformConfig/billing',
    payload: { price30d: 1, trialDays: 999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    description: 'Tenant A attempts to read Tenant B conversations',
    actor: { uid: 'user_a', email: 'a@empresa.com', emailVerified: true },
    operation: 'get',
    path: '/workspaces/tenant_b/conversations/conv_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    description: 'Tenant A attempts to list Tenant B knowledge base',
    actor: { uid: 'user_a', email: 'a@empresa.com', emailVerified: true },
    operation: 'list',
    path: '/workspaces/tenant_b/knowledge',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    description: 'Regular user attempts to self-assign super_admin role in userMemberships',
    actor: { uid: 'attacker', email: 'evil@test.com', emailVerified: true },
    operation: 'create',
    path: '/userMemberships/attacker',
    payload: { uid: 'attacker', email: 'evil@test.com', tenantId: 'ten_1', role: 'super_admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    description: 'Attacker attempts to bind membership to another owner tenantId',
    actor: { uid: 'attacker', email: 'evil@test.com', emailVerified: true },
    operation: 'create',
    path: '/userMemberships/attacker',
    payload: { uid: 'attacker', email: 'evil@test.com', tenantId: 'tenant_victim', role: 'tenant_admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    description: 'New tenant attempts to self-grant unlimitedAccess on registration',
    actor: { uid: 'user_a', email: 'a@empresa.com', emailVerified: true },
    operation: 'create',
    path: '/tenants/ten_a',
    payload: { tenantId: 'ten_a', ownerUid: 'user_a', unlimitedAccess: true, status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    description: 'New tenant attempts to forge a 10-year trial expiration timestamp',
    actor: { uid: 'user_a', email: 'a@empresa.com', emailVerified: true },
    operation: 'create',
    path: '/tenants/ten_a',
    payload: {
      tenantId: 'ten_a',
      ownerUid: 'user_a',
      status: 'trial',
      accessExpiresAtMs: Date.now() + 3650 * 86_400_000,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    description: 'Manually blocked tenant attempts to reactivate itself',
    actor: { uid: 'user_blocked', email: 'blocked@empresa.com', emailVerified: true },
    operation: 'update',
    path: '/tenants/ten_blocked',
    payload: { status: 'active', blockedReason: '' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    description: 'Tenant attempts shadow field injection on tenant document',
    actor: { uid: 'user_a', email: 'a@empresa.com', emailVerified: true },
    operation: 'update',
    path: '/tenants/ten_a',
    payload: { companyName: 'Acme', isSuperAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    description: 'Unverified email spoofing Super Admin attempts to list all tenants',
    actor: { uid: 'spoof', email: 'alexalvesbarbosaadd@gmail.com', emailVerified: false },
    operation: 'list',
    path: '/tenants',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    description: 'ID poisoning attempt with path traversal characters',
    actor: { uid: 'user_a', email: 'a@empresa.com', emailVerified: true },
    operation: 'create',
    path: '/tenants/..%2Fadmin',
    payload: { tenantId: '../admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    description: 'Client-forged createdAt timestamp not matching server request.time',
    actor: { uid: 'user_a', email: 'a@empresa.com', emailVerified: true },
    operation: 'create',
    path: '/workspaces/ten_a/knowledge/kb_1',
    payload: { ownerId: 'ten_a', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
];
