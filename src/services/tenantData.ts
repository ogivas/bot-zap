import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import { addKnowledgeItem, createDefaultWorkspaceDraft } from './firestoreData.ts';
import { COMPLETE_BOT_PLAYBOOK } from '../data/defaultPlaybook.ts';
import {
  DEFAULT_PLATFORM_BILLING_CONFIG,
  FIELD_LIMITS,
  SUPER_ADMIN_EMAIL,
  type BillingPeriodDays,
  type CompanyRegistrationInput,
  type PlatformBillingConfig,
  type TenantRecord,
  type TenantStatus,
  type UserMembership,
} from '../types.ts';

const DAY_MS = 86_400_000;

function sanitizeTenantId(): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `ten_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clamp(val: string | undefined | null, max: number, fallback = ''): string {
  return (val ?? fallback).trim().slice(0, max);
}

export function isSuperAdminEmail(email?: string | null): boolean {
  return (email ?? '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

export function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatExpirationDate(ms: number): string {
  if (!ms || ms <= 0) return 'Sem data';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function buildSupportWhatsAppUrl(phoneRaw: string, message: string): string {
  const digits = (phoneRaw || DEFAULT_PLATFORM_BILLING_CONFIG.supportWhatsapp).replace(/\D/g, '');
  const normalized = digits.length >= 10 ? (digits.startsWith('55') ? digits : `55${digits}`) : '5561998492363';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function computeEffectiveTenantStatus(tenant: TenantRecord): {
  effectiveStatus: TenantStatus;
  hasActiveAccess: boolean;
  daysRemaining: number;
  label: string;
} {
  if (tenant.status === 'blocked') {
    return {
      effectiveStatus: 'blocked',
      hasActiveAccess: false,
      daysRemaining: 0,
      label: 'Bloqueada',
    };
  }
  if (tenant.status === 'pending') {
    return {
      effectiveStatus: 'pending',
      hasActiveAccess: false,
      daysRemaining: 0,
      label: 'Pendente',
    };
  }
  if (tenant.unlimitedAccess) {
    return {
      effectiveStatus: 'active',
      hasActiveAccess: true,
      daysRemaining: 9999,
      label: 'Ativa',
    };
  }

  const now = Date.now();
  const remainingMs = (tenant.accessExpiresAtMs || 0) - now;
  const daysRemaining = Math.max(0, Math.ceil(remainingMs / DAY_MS));

  if (remainingMs <= 0) {
    return {
      effectiveStatus: 'expired',
      hasActiveAccess: false,
      daysRemaining: 0,
      label: 'Vencida',
    };
  }

  if (tenant.status === 'trial') {
    return {
      effectiveStatus: 'trial',
      hasActiveAccess: true,
      daysRemaining,
      label: 'Teste ativo',
    };
  }

  return {
    effectiveStatus: 'active',
    hasActiveAccess: true,
    daysRemaining,
    label: 'Ativa',
  };
}

export async function fetchPlatformBillingConfig(): Promise<PlatformBillingConfig> {
  try {
    const snap = await getDoc(doc(db, 'platformConfig', 'billing'));
    if (!snap.exists()) {
      return { ...DEFAULT_PLATFORM_BILLING_CONFIG };
    }
    const data = snap.data() as Partial<PlatformBillingConfig>;
    return {
      trialDays: typeof data.trialDays === 'number' ? data.trialDays : DEFAULT_PLATFORM_BILLING_CONFIG.trialDays,
      price15d: typeof data.price15d === 'number' ? data.price15d : DEFAULT_PLATFORM_BILLING_CONFIG.price15d,
      price30d: typeof data.price30d === 'number' ? data.price30d : DEFAULT_PLATFORM_BILLING_CONFIG.price30d,
      price90d: typeof data.price90d === 'number' ? data.price90d : DEFAULT_PLATFORM_BILLING_CONFIG.price90d,
      price365d: typeof data.price365d === 'number' ? data.price365d : DEFAULT_PLATFORM_BILLING_CONFIG.price365d,
      plansTitle: data.plansTitle || DEFAULT_PLATFORM_BILLING_CONFIG.plansTitle,
      plansSubtitle: data.plansSubtitle ?? DEFAULT_PLATFORM_BILLING_CONFIG.plansSubtitle,
      supportWhatsapp: data.supportWhatsapp ?? DEFAULT_PLATFORM_BILLING_CONFIG.supportWhatsapp,
      updatedAt: data.updatedAt,
    };
  } catch {
    return { ...DEFAULT_PLATFORM_BILLING_CONFIG };
  }
}

export async function savePlatformBillingConfig(config: PlatformBillingConfig): Promise<void> {
  const path = 'platformConfig/billing';
  try {
    await setDoc(doc(db, 'platformConfig', 'billing'), {
      trialDays: Math.max(0, Math.min(90, Math.round(Number(config.trialDays) || 0))),
      price15d: Math.max(1, Math.min(50000, Math.round(Number(config.price15d) * 100) / 100)),
      price30d: Math.max(1, Math.min(50000, Math.round(Number(config.price30d) * 100) / 100)),
      price90d: Math.max(1, Math.min(50000, Math.round(Number(config.price90d) * 100) / 100)),
      price365d: Math.max(1, Math.min(100000, Math.round(Number(config.price365d) * 100) / 100)),
      plansTitle: clamp(config.plansTitle, FIELD_LIMITS.plansTitle, 'Planos AtendeZap') || 'Planos AtendeZap',
      plansSubtitle: clamp(config.plansSubtitle, FIELD_LIMITS.plansSubtitle),
      supportWhatsapp: clamp(config.supportWhatsapp, FIELD_LIMITS.whatsappPhone),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureSuperAdminTenant(user: User): Promise<{
  membership: UserMembership;
  tenant: TenantRecord;
}> {
  const uid = user.uid;
  const email = user.email || SUPER_ADMIN_EMAIL;
  const tenantId = uid; // Keeps Super Admin's existing /workspaces/{uid} data intact!

  // Seed default platformConfig/billing if it does not exist yet
  try {
    const cfgSnap = await getDoc(doc(db, 'platformConfig', 'billing'));
    if (!cfgSnap.exists()) {
      await savePlatformBillingConfig(DEFAULT_PLATFORM_BILLING_CONFIG);
    }
  } catch {
    // non-fatal
  }

  const tenantRef = doc(db, 'tenants', tenantId);
  const memberRef = doc(db, 'userMemberships', uid);
  const [tenantSnap, memberSnap] = await Promise.all([getDoc(tenantRef), getDoc(memberRef)]);

  if (tenantSnap.exists() && memberSnap.exists()) {
    return {
      tenant: tenantSnap.data() as TenantRecord,
      membership: memberSnap.data() as UserMembership,
    };
  }

  const batch = writeBatch(db);
  const nowPayloadTenant: TenantRecord = tenantSnap.exists()
    ? (tenantSnap.data() as TenantRecord)
    : {
        tenantId,
        ownerUid: uid,
        ownerEmail: email,
        companyName: user.displayName ? `${user.displayName} (Principal)` : 'AtendeZap Principal',
        responsibleName: user.displayName || 'Administrador Principal',
        whatsappPhone: DEFAULT_PLATFORM_BILLING_CONFIG.supportWhatsapp,
        cityState: 'GO',
        cnpj: '',
        notes: 'Conta do Super Admin',
        status: 'active',
        planLabel: 'Super Admin · Ilimitado',
        accessExpiresAtMs: 0,
        unlimitedAccess: true,
        blockedReason: '',
        mpSubscriptionId: '',
        mpSubscriptionStatus: '',
        lastPaymentId: '',
      };

  if (!tenantSnap.exists()) {
    batch.set(tenantRef, {
      ...nowPayloadTenant,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const membershipPayload: UserMembership = {
    uid,
    email,
    tenantId,
    role: 'super_admin',
  };

  if (!memberSnap.exists()) {
    batch.set(memberRef, {
      ...membershipPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}`);
  }

  return { tenant: nowPayloadTenant, membership: membershipPayload };
}

export async function resolveUserTenantAccess(user: User): Promise<{
  membership: UserMembership | null;
  tenant: TenantRecord | null;
}> {
  if (isSuperAdminEmail(user.email)) {
    return ensureSuperAdminTenant(user);
  }

  const uid = user.uid;
  try {
    const memberSnap = await getDoc(doc(db, 'userMemberships', uid));
    if (memberSnap.exists()) {
      const membership = memberSnap.data() as UserMembership;
      const tenantSnap = await getDoc(doc(db, 'tenants', membership.tenantId));
      if (tenantSnap.exists()) {
        return {
          membership,
          tenant: tenantSnap.data() as TenantRecord,
        };
      }
    }

    // Fallback query by ownerUid in case membership doc was missing
    const q = query(collection(db, 'tenants'), where('ownerUid', '==', uid), limit(1));
    const snaps = await getDocs(q);
    if (!snaps.empty) {
      const tenant = snaps.docs[0].data() as TenantRecord;
      return {
        membership: {
          uid,
          email: user.email || '',
          tenantId: tenant.tenantId,
          role: 'tenant_admin',
        },
        tenant,
      };
    }

    return { membership: null, tenant: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `userMemberships/${uid}`);
  }
}

export async function registerCompanyTenant(
  user: User,
  input: CompanyRegistrationInput,
  platformConfig: PlatformBillingConfig
): Promise<{ tenant: TenantRecord; membership: UserMembership }> {
  // Check if user already has a tenant
  const existing = await resolveUserTenantAccess(user);
  if (existing.tenant && existing.membership) {
    return { tenant: existing.tenant, membership: existing.membership };
  }

  const uid = user.uid;
  const email = user.email || '';
  const tenantId = sanitizeTenantId();
  const trialDays = Math.max(0, Math.min(90, Math.round(platformConfig.trialDays || 0)));
  const hasTrial = trialDays > 0;
  const expiresMs = hasTrial ? Date.now() + trialDays * DAY_MS : 0;

  const tenantData: TenantRecord = {
    tenantId,
    ownerUid: uid,
    ownerEmail: clamp(email, FIELD_LIMITS.customerEmail, email),
    companyName: clamp(input.companyName, FIELD_LIMITS.companyName, 'Minha Empresa') || 'Minha Empresa',
    responsibleName:
      clamp(input.responsibleName, FIELD_LIMITS.responsibleName, user.displayName || 'Administrador') ||
      'Administrador',
    whatsappPhone: clamp(input.whatsappPhone, FIELD_LIMITS.whatsappPhone, '-') || '-',
    cityState: clamp(input.cityState, FIELD_LIMITS.cityState),
    cnpj: clamp(input.cnpj, FIELD_LIMITS.cnpj),
    notes: clamp(input.notes, FIELD_LIMITS.notes),
    status: hasTrial ? 'trial' : 'pending',
    planLabel: hasTrial ? `Teste grátis (${trialDays} dias)` : 'Cadastro em análise',
    accessExpiresAtMs: expiresMs,
    unlimitedAccess: false,
    blockedReason: '',
    mpSubscriptionId: '',
    mpSubscriptionStatus: '',
    lastPaymentId: '',
  };

  const membershipData: UserMembership = {
    uid,
    email: tenantData.ownerEmail,
    tenantId,
    role: isSuperAdminEmail(email) ? 'super_admin' : 'tenant_admin',
  };

  const workspaceDraft = {
    ...createDefaultWorkspaceDraft(tenantId, tenantData.responsibleName),
    companyName: tenantData.companyName,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'tenants', tenantId), {
    ...tenantData,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'userMemberships', uid), {
    ...membershipData,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'workspaces', tenantId), {
    ...workspaceDraft,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    // Seed initial editable playbook items for the brand-new isolated tenant
    await Promise.all(
      COMPLETE_BOT_PLAYBOOK.slice(0, 10).map((item) => addKnowledgeItem(tenantId, item))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tenants/${tenantId}`);
  }

  return { tenant: tenantData, membership: membershipData };
}

export function subscribeTenantDoc(
  tenantId: string,
  onData: (tenant: TenantRecord | null) => void
): () => void {
  const path = `tenants/${tenantId}`;
  return onSnapshot(
    doc(db, 'tenants', tenantId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as TenantRecord) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeAllTenants(onData: (tenants: TenantRecord[]) => void): () => void {
  const path = 'tenants';
  const q = query(collection(db, 'tenants'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list: TenantRecord[] = snap.docs.map((d) => d.data() as TenantRecord);
      list.sort((a, b) => {
        const aMs = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        const bMs = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        return bMs - aMs;
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function applyVerifiedBillingPayment(params: {
  tenant: TenantRecord;
  periodDays: BillingPeriodDays;
  paymentId: string;
  subscriptionId?: string;
  isRecurring?: boolean;
}): Promise<TenantRecord> {
  const { tenant, periodDays, paymentId, subscriptionId, isRecurring } = params;
  const uniquePaymentKey = clamp(paymentId || subscriptionId || `pay_${Date.now()}`, 128);

  // Prevent double crediting if already processed
  if (tenant.lastPaymentId === uniquePaymentKey) {
    return tenant;
  }

  const now = Date.now();
  const baseMs = tenant.accessExpiresAtMs > now ? tenant.accessExpiresAtMs : now;
  const nextExpiresAtMs = baseMs + periodDays * DAY_MS;

  const planLabels: Record<BillingPeriodDays, string> = {
    15: 'Plano 15 dias',
    30: isRecurring ? 'Plano Mensal Recorrente' : 'Plano 30 dias (Mensal)',
    90: 'Plano 90 dias (Trimestral)',
    365: 'Plano 365 dias (Anual)',
  };

  const patch = {
    status: 'active' as TenantStatus,
    planLabel: planLabels[periodDays],
    accessExpiresAtMs: nextExpiresAtMs,
    mpSubscriptionId: subscriptionId ? clamp(subscriptionId, 128) : tenant.mpSubscriptionId || '',
    mpSubscriptionStatus: (isRecurring
      ? 'authorized'
      : tenant.mpSubscriptionStatus || '') as TenantRecord['mpSubscriptionStatus'],
    lastPaymentId: uniquePaymentKey,
    updatedAt: serverTimestamp(),
  };

  const path = `tenants/${tenant.tenantId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenant.tenantId), patch);
    return {
      ...tenant,
      ...patch,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markSubscriptionCancelled(tenantId: string): Promise<void> {
  const path = `tenants/${tenantId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId), {
      mpSubscriptionStatus: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =========================================================================
// Super Admin Tenant Actions
// =========================================================================

export async function superAdminGrantAccess(params: {
  tenant: TenantRecord;
  daysToAdd?: number;
  unlimited?: boolean;
  planLabel?: string;
}): Promise<void> {
  const { tenant, daysToAdd = 30, unlimited = false, planLabel } = params;
  const path = `tenants/${tenant.tenantId}`;
  const now = Date.now();
  const baseMs = tenant.accessExpiresAtMs > now ? tenant.accessExpiresAtMs : now;
  const nextExpiresMs = unlimited ? 0 : baseMs + Math.max(1, Math.round(daysToAdd)) * DAY_MS;

  try {
    await updateDoc(doc(db, 'tenants', tenant.tenantId), {
      status: 'active',
      unlimitedAccess: unlimited,
      accessExpiresAtMs: nextExpiresMs,
      blockedReason: '',
      planLabel: clamp(
        planLabel || (unlimited ? 'Acesso ilimitado' : `Liberado +${daysToAdd} dias`),
        FIELD_LIMITS.planLabel
      ),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function superAdminApprovePending(
  tenant: TenantRecord,
  trialDays: number
): Promise<void> {
  const days = Math.max(1, Math.round(trialDays || 7));
  const path = `tenants/${tenant.tenantId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenant.tenantId), {
      status: 'trial',
      unlimitedAccess: false,
      accessExpiresAtMs: Date.now() + days * DAY_MS,
      blockedReason: '',
      planLabel: `Aprovado · ${days} dias`,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function superAdminBlockTenant(
  tenantId: string,
  reason: string
): Promise<void> {
  const path = `tenants/${tenantId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId), {
      status: 'blocked',
      blockedReason: clamp(reason, FIELD_LIMITS.blockedReason, 'Acesso bloqueado pelo administrador.') || 'Acesso bloqueado pelo administrador.',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function superAdminUnblockTenant(tenant: TenantRecord): Promise<void> {
  const path = `tenants/${tenant.tenantId}`;
  const hasTimeLeft = tenant.unlimitedAccess || tenant.accessExpiresAtMs > Date.now();
  try {
    await updateDoc(doc(db, 'tenants', tenant.tenantId), {
      status: hasTimeLeft ? 'active' : 'expired',
      blockedReason: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
