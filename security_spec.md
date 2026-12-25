# Security Specification — AtendeZap Firestore Rules

## 1. Data Invariants
1. **Strict Owner Isolation (PII Protection)**: Every workspace (`/workspaces/{ownerId}`) and all nested subcollections (`knowledge`, `conversations`, `messages`, `appointments`) contain business and customer PII (`customerPhone`, `customerEmail`). Only the verified workspace owner (`request.auth.uid == ownerId && request.auth.token.email_verified == true`) or a verified admin may read or write them.
2. **Master Gate Relational Integrity**: No `knowledge`, `conversation`, `message`, or `appointment` document may be created unless its parent `/workspaces/{ownerId}` document exists, and no `message` may be created unless its parent `/workspaces/{ownerId}/conversations/{conversationId}` exists.
3. **Immutable Audit Trail**: `ChatMessage` documents are append-only (`allow update: if false`). Ownership (`ownerId`) and creation timestamps (`createdAt`) are immutable across all collections.
4. **Temporal Integrity**: `createdAt` must equal `request.time` on creation; `updatedAt` must equal `request.time` on updates.
5. **Terminal State Locking**: Once a `Conversation` reaches `status == 'encerrado'` or an `Appointment` reaches `status == 'cancelado'`, subsequent non-admin updates are blocked.
6. **Bounded Payloads & Strict Keys**: Every write validates exact key sets (`hasAll`/`hasOnly` on create, `affectedKeys().hasOnly(...)` on update), strict string `.size()` bounds, bounded array sizes (`qualificationQuestions.size() <= 8`), and strict path ID regex (`^[a-zA-Z0-9_\-]+$`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Tenant PII Read**: Authenticated user B attempts `get` on `/workspaces/userA/conversations/conv1`. Expected: `PERMISSION_DENIED`.
2. **Unverified Email Spoofing**: User with matching admin email (`alexalvesbarbosaadd@gmail.com`) but `email_verified: false` attempts write. Expected: `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User A creates `/workspaces/userA/conversations/conv1` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
4. **Shadow Ghost Field Injection**: User A creates `/workspaces/userA/knowledge/k1` with extra key `isSystemVerified: true`. Expected: `PERMISSION_DENIED`.
5. **Orphaned Subcollection Write**: User A creates `/workspaces/userA/conversations/conv1/messages/m1` when parent conversation does not exist. Expected: `PERMISSION_DENIED`.
6. **ID Poisoning Attack**: User A attempts create on `/workspaces/userA/knowledge/bad$id..with..chars` or >128-char ID. Expected: `PERMISSION_DENIED`.
7. **Array Overflow Attack**: User A writes `qualificationQuestions` with 25 entries (> max 8) or non-string element. Expected: `PERMISSION_DENIED`.
8. **Value Poisoning on Allowed Update Key**: User A updates `Conversation.customerName` with a 500-char string or boolean. Expected: `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: User A creates a `ChatMessage` with `createdAt` set to a past timestamp instead of `request.time`. Expected: `PERMISSION_DENIED`.
10. **Terminal State Bypass**: Non-admin user updates a `Conversation` whose existing `status` is `'encerrado'`. Expected: `PERMISSION_DENIED`.
11. **Immutable Field Tampering**: User A updates `Conversation.createdAt` or `Conversation.ownerId`. Expected: `PERMISSION_DENIED`.
12. **Blanket List Query Scraping**: User B runs `list` on `/workspaces/userA/conversations`. Expected: `PERMISSION_DENIED`.
