import fs from 'node:fs';
import path from 'node:path';
import type {
  ActivityLog,
  AppUser,
  Booking,
  BookingHistory,
  CompanySettings,
  Customer,
  EmailLog,
  FinancialLedger,
  InternalRateCost,
  Invoice,
  Payment,
  Quotation,
  RateHistory,
  ResortRate,
  SafariRate,
  ServiceRate,
  TourReminderSetting,
} from '../src/types/domain.ts';

export const DATA_DIR = path.resolve(process.cwd(), '.data');
const CRM_STORE_PATH = path.resolve(DATA_DIR, 'crm-store.json');

export const BOOTSTRAP_ADMIN_EMAILS = [
  'tadobaonestepsolution@gmail.com',
  'truesathivehicleinsurance@gmail.com',
];

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  agencyName: 'Tadoba One Step Solution',
  logoDataUrl: '',
  officeAddress: 'Moharli Gate Road, Chandrapur, Maharashtra 442404',
  contactNumber: '7888123670 / 7020662744',
  whatsappNumber: '7888123670',
  emailAddress: 'tadobaonestepsolution@gmail.com',
  website: 'https://tadobaonestepsolution.com',
  gstNumber: '',
  panNumber: '',
  bankAccountDetails:
    'Tadoba One Step Solution\nBank: State Bank of India, Chandrapur\nA/C: 000000000000 | IFSC: SBIN0000000',
  upiId: 'tadobaonestep@sbi',
  paymentInstructions:
    '50% advance required to lock safari permits and resort rooms. Balance due 7 days before tour.',
  termsAndConditions:
    '1. Safari permits are issued as per Maharashtra Forest Department guidelines and are non-transferable.\n2. Valid government photo ID (Aadhaar/Passport/Driving License) is mandatory for all guests during entry.\n3. Resort check-in/check-out follows standard property timings.\n4. Cancellation charges apply as per forest permit and resort policies.',
  authorizedSignatory: 'Suyog Bhoyar',
  defaultTaxEnabled: false,
  defaultTaxLabel: 'GST',
  defaultTaxRate: 5,
  reminderDaysBefore: 3,
  lateBookingRule: 'pending',
  autoRemindersEnabled: true,
  emailTemplateSubject: 'Your Tadoba Wildlife Safari Adventure is Just [Days] Days Away!',
  emailTemplateIntro: '',
};

export interface CrmStore {
  users: Record<string, AppUser>;
  companySettings: CompanySettings;
  counters: Record<string, number>;
  customers: Record<string, Customer>;
  safariRates: Record<string, SafariRate>;
  resortRates: Record<string, ResortRate>;
  serviceRates: Record<string, ServiceRate>;
  internalRateCosts: Record<string, InternalRateCost>;
  rateHistory: RateHistory[];
  quotations: Record<string, Quotation>;
  invoices: Record<string, Invoice>;
  payments: Record<string, Payment>;
  bookings: Record<string, Booking>;
  bookingHistory: BookingHistory[];
  tourReminders: Record<string, TourReminderSetting>;
  emailLogs: EmailLog[];
  activityLogs: ActivityLog[];
  financialLedgers: Record<string, FinancialLedger>;
}

function buildDefaultUsers(): Record<string, AppUser> {
  const now = new Date().toISOString();
  return {
    usr_tadoba_admin: {
      uid: 'usr_tadoba_admin',
      email: 'tadobaonestepsolution@gmail.com',
      displayName: 'Tadoba One Step Solution',
      role: 'admin',
      canEditSellingPrice: true,
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    usr_truesathi_admin: {
      uid: 'usr_truesathi_admin',
      email: 'truesathivehicleinsurance@gmail.com',
      displayName: 'Suyog Bhoyar',
      role: 'admin',
      canEditSellingPrice: true,
      active: true,
      createdAt: now,
      updatedAt: now,
    },
  };
}

function createDefaultStore(): CrmStore {
  return {
    users: buildDefaultUsers(),
    companySettings: { ...DEFAULT_COMPANY_SETTINGS },
    counters: {
      customers: 0,
      quotations: 0,
      invoices: 0,
      payments: 0,
      bookings: 0,
    },
    customers: {},
    safariRates: {},
    resortRates: {},
    serviceRates: {},
    internalRateCosts: {},
    rateHistory: [],
    quotations: {},
    invoices: {},
    payments: {},
    bookings: {},
    bookingHistory: [],
    tourReminders: {},
    emailLogs: [],
    activityLogs: [],
    financialLedgers: {},
  };
}

export function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDataDir();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function readCrmStore(): CrmStore {
  ensureDataDir();
  if (!fs.existsSync(CRM_STORE_PATH)) {
    const initial = createDefaultStore();
    writeJsonAtomic(CRM_STORE_PATH, initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(CRM_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<CrmStore>;
    const defaults = createDefaultStore();
    const users: Record<string, AppUser> = {
      ...defaults.users,
      ...(parsed.users || {}),
    };
    // Guarantee bootstrap admin accounts always exist and stay active
    for (const email of BOOTSTRAP_ADMIN_EMAILS) {
      const existing = Object.values(users).find(
        (u) => u.email.trim().toLowerCase() === email.toLowerCase(),
      );
      if (!existing) {
        const uid = `usr_${email.split('@')[0].replace(/[^a-z0-9]/gi, '_')}`;
        users[uid] = {
          uid,
          email,
          displayName:
            email === 'tadobaonestepsolution@gmail.com'
              ? 'Tadoba One Step Solution'
              : 'Suyog Bhoyar',
          role: 'admin',
          canEditSellingPrice: true,
          active: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      }
    }

    return {
      users,
      companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...(parsed.companySettings || {}) },
      counters: { ...defaults.counters, ...(parsed.counters || {}) },
      customers: parsed.customers || {},
      safariRates: parsed.safariRates || {},
      resortRates: parsed.resortRates || {},
      serviceRates: parsed.serviceRates || {},
      internalRateCosts: parsed.internalRateCosts || {},
      rateHistory: Array.isArray(parsed.rateHistory) ? parsed.rateHistory : [],
      quotations: parsed.quotations || {},
      invoices: parsed.invoices || {},
      payments: parsed.payments || {},
      bookings: parsed.bookings || {},
      bookingHistory: Array.isArray(parsed.bookingHistory) ? parsed.bookingHistory : [],
      tourReminders: parsed.tourReminders || {},
      emailLogs: Array.isArray(parsed.emailLogs) ? parsed.emailLogs : [],
      activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [],
      financialLedgers: parsed.financialLedgers || {},
    };
  } catch (err) {
    console.error('Failed to read CRM store:', err);
    return createDefaultStore();
  }
}

export function writeCrmStore(store: CrmStore): void {
  store.rateHistory = store.rateHistory.slice(0, 300);
  store.bookingHistory = store.bookingHistory.slice(0, 500);
  store.emailLogs = store.emailLogs.slice(0, 500);
  store.activityLogs = store.activityLogs.slice(0, 300);
  writeJsonAtomic(CRM_STORE_PATH, store);
}

export function findUserByEmail(store: CrmStore, email: string): AppUser | undefined {
  const normalized = email.trim().toLowerCase();
  return Object.values(store.users).find(
    (u) => u.email.trim().toLowerCase() === normalized,
  );
}

export function nextSequenceServer(store: CrmStore, counterId: string, prefix: string): string {
  const year = new Date().getFullYear();
  const current = Number(store.counters[counterId] || 0);
  const next = current + 1;
  store.counters[counterId] = next;
  return `${prefix}-${year}-${String(next).padStart(4, '0')}`;
}

export function appendActivityLog(
  store: CrmStore,
  actionType: string,
  entityType: string,
  entityId: string,
  entityNumber: string,
  summary: string,
  actor: AppUser,
): void {
  const id = `act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  store.activityLogs.unshift({
    id,
    actionType: String(actionType || '').slice(0, 60),
    entityType: String(entityType || '').slice(0, 60),
    entityId: String(entityId || '').slice(0, 128),
    entityNumber: String(entityNumber || '').slice(0, 60),
    summary: String(summary || '').slice(0, 300),
    actorUid: actor.uid,
    actorName: String(actor.displayName || actor.email).slice(0, 120),
    createdAt: new Date().toISOString(),
  });
}
