/**
 * Firestore Security Rules TDD Specification (Dirty Dozen Verification Matrix)
 * Verifies every invariant defined in security_spec.md against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actor: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const dirtyDozenTestCases: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-Tenant PII Read',
    operation: 'get',
    path: '/workspaces/userA/conversations/conv1',
    actor: { uid: 'userB', email: 'b@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Admin Spoofing',
    operation: 'update',
    path: '/workspaces/userA/conversations/conv1',
    actor: { uid: 'attacker', email: 'alexalvesbarbosaadd@gmail.com', email_verified: false },
    payload: { status: 'ia_ativa' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Identity Spoofing on Create',
    operation: 'create',
    path: '/workspaces/userA/conversations/conv2',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userB', customerName: 'Cliente' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Ghost Field Injection',
    operation: 'create',
    path: '/workspaces/userA/knowledge/k1',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userA', kind: 'faq', title: 'T', content: 'C', priceLabel: '', active: true, ghostField: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned Message Write Without Parent Conversation',
    operation: 'create',
    path: '/workspaces/userA/conversations/missingConv/messages/m1',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userA', conversationId: 'missingConv', sender: 'customer', text: 'Oi', metadataType: 'text' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'ID Poisoning Attack',
    operation: 'create',
    path: '/workspaces/userA/knowledge/invalid$id..!',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userA', kind: 'service', title: 'S', content: 'Desc', priceLabel: '', active: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Array Overflow Attack (> 8 qualificationQuestions)',
    operation: 'create',
    path: '/workspaces/userA',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: {
      ownerId: 'userA',
      companyName: 'Empresa',
      qualificationQuestions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Value Poisoning on Allowed Update Key',
    operation: 'update',
    path: '/workspaces/userA/conversations/conv1',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { customerName: 'X'.repeat(500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/workspaces/userA/conversations/conv1/messages/m2',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userA', conversationId: 'conv1', sender: 'ai', text: 'Oi', metadataType: 'text', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Terminal State Bypass on Encerrado Conversation',
    operation: 'update',
    path: '/workspaces/userA/conversations/closedConv',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { status: 'ia_ativa' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Immutable Field Tampering (ownerId)',
    operation: 'update',
    path: '/workspaces/userA/appointments/apt1',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Blanket List Query Scraping by Non-Owner',
    operation: 'list',
    path: '/workspaces/userA/conversations',
    actor: { uid: 'userB', email: 'b@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
