import { authFetch } from './apiClient.ts';
import type {
  ActivityLog,
  AppUser,
  Booking,
  BookingHistory,
  BookingStatus,
  CompanySettings,
  Customer,
  EmailLog,
  FinancialLedger,
  Invoice,
  Payment,
  PaymentMode,
  Quotation,
  QuotationStatus,
  RateHistory,
  ResortRate,
  SafariRate,
  ServiceRate,
  TourReminderSetting,
} from '../types/domain.ts';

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

async function parseJsonOrThrow<T>(resp: Response, fallbackMsg: string): Promise<T> {
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `${fallbackMsg} (HTTP ${resp.status})`);
  }
  return data;
}

export async function fetchWorkspaceBootstrap(): Promise<{
  companySettings: CompanySettings;
  customers: Customer[];
  safariRates: SafariRate[];
  resortRates: ResortRate[];
  serviceRates: ServiceRate[];
  internalCosts: Record<string, number>;
  rateHistory: RateHistory[];
  quotations: Quotation[];
  invoices: Invoice[];
  payments: Payment[];
  bookings: Booking[];
  bookingHistory: BookingHistory[];
  reminders: TourReminderSetting[];
  emailLogs: EmailLog[];
  activityLogs: ActivityLog[];
  users: AppUser[];
  ledgers: FinancialLedger[];
}> {
  const resp = await authFetch('/api/data/bootstrap');
  return parseJsonOrThrow(resp, 'Unable to load workspace data');
}

export async function fetchAllUsers(): Promise<AppUser[]> {
  const resp = await authFetch('/api/data/users');
  const data = await parseJsonOrThrow<{ users: AppUser[] }>(resp, 'Unable to load users');
  return data.users;
}

export async function createPortalUser(input: {
  email: string;
  displayName: string;
  role: AppUser['role'];
  canEditSellingPrice: boolean;
  active: boolean;
}): Promise<AppUser> {
  const resp = await authFetch('/api/data/users', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const data = await parseJsonOrThrow<{ user: AppUser }>(resp, 'Unable to add user');
  return data.user;
}

export async function updateUserAccess(
  targetUid: string,
  updates: Pick<AppUser, 'role' | 'canEditSellingPrice' | 'active' | 'displayName'>,
): Promise<void> {
  const resp = await authFetch(`/api/data/users/${encodeURIComponent(targetUid)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  await parseJsonOrThrow(resp, 'Unable to update user access');
}

export async function fetchCompanySettings(): Promise<CompanySettings> {
  const resp = await authFetch('/api/data/company-settings');
  const data = await parseJsonOrThrow<{ settings: CompanySettings }>(
    resp,
    'Unable to load company settings',
  );
  return { ...DEFAULT_COMPANY_SETTINGS, ...data.settings };
}

export async function saveCompanySettings(
  settings: CompanySettings,
  _actor: AppUser,
): Promise<void> {
  const resp = await authFetch('/api/data/company-settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
  await parseJsonOrThrow(resp, 'Unable to save company settings');
}

export async function fetchCustomers(): Promise<Customer[]> {
  const resp = await authFetch('/api/data/customers');
  const data = await parseJsonOrThrow<{ customers: Customer[] }>(resp, 'Unable to load customers');
  return data.customers;
}

export async function saveCustomer(
  input: Omit<Customer, 'id' | 'customerCode' | 'createdByUid' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    customerCode?: string;
  },
  _actor: AppUser,
): Promise<Customer> {
  const resp = await authFetch('/api/data/customers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const data = await parseJsonOrThrow<{ customer: Customer }>(resp, 'Unable to save customer');
  return data.customer;
}

export async function fetchRateMaster(_isAdminUser: boolean): Promise<{
  safariRates: SafariRate[];
  resortRates: ResortRate[];
  serviceRates: ServiceRate[];
  internalCosts: Record<string, number>;
  rateHistory: RateHistory[];
}> {
  const resp = await authFetch('/api/data/rate-master');
  return parseJsonOrThrow(resp, 'Unable to load rate master');
}

export async function saveSafariRate(
  rate: Omit<SafariRate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  internalCost: number,
  previousSellingPrice: number | undefined,
  _actor: AppUser,
): Promise<void> {
  const resp = await authFetch('/api/data/rate-master/safari', {
    method: 'POST',
    body: JSON.stringify({ rate, internalCost, previousSellingPrice }),
  });
  await parseJsonOrThrow(resp, 'Unable to save safari rate');
}

export async function saveResortRate(
  rate: Omit<ResortRate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  internalCost: number,
  previousSellingPrice: number | undefined,
  _actor: AppUser,
): Promise<void> {
  const resp = await authFetch('/api/data/rate-master/resort', {
    method: 'POST',
    body: JSON.stringify({ rate, internalCost, previousSellingPrice }),
  });
  await parseJsonOrThrow(resp, 'Unable to save resort rate');
}

export async function saveServiceRate(
  rate: Omit<ServiceRate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  internalCost: number,
  previousSellingPrice: number | undefined,
  _actor: AppUser,
): Promise<void> {
  const resp = await authFetch('/api/data/rate-master/service', {
    method: 'POST',
    body: JSON.stringify({ rate, internalCost, previousSellingPrice }),
  });
  await parseJsonOrThrow(resp, 'Unable to save service rate');
}

export async function seedTadobaStarterRates(_actor: AppUser): Promise<void> {
  const resp = await authFetch('/api/data/rate-master/seed', { method: 'POST' });
  await parseJsonOrThrow(resp, 'Unable to seed starter rates');
}

export async function fetchQuotations(): Promise<Quotation[]> {
  const resp = await authFetch('/api/data/quotations');
  const data = await parseJsonOrThrow<{ quotations: Quotation[] }>(resp, 'Unable to load quotations');
  return data.quotations;
}

export async function saveQuotation(
  input: Omit<Quotation, 'id' | 'quotationNumber' | 'createdByUid' | 'createdByName' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    quotationNumber?: string;
  },
  internalLedgerInput: {
    safariInternalCost: number;
    resortInternalCost: number;
    serviceInternalCost: number;
  } | null,
  _actor: AppUser,
): Promise<Quotation> {
  const resp = await authFetch('/api/data/quotations', {
    method: 'POST',
    body: JSON.stringify({ quotation: input, internalLedgerInput }),
  });
  const data = await parseJsonOrThrow<{ quotation: Quotation }>(resp, 'Unable to save quotation');
  return data.quotation;
}

export async function updateQuotationStatus(
  quotationId: string,
  _quotationNumber: string,
  status: QuotationStatus,
  _actor: AppUser,
): Promise<void> {
  const resp = await authFetch(`/api/data/quotations/${encodeURIComponent(quotationId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  await parseJsonOrThrow(resp, 'Unable to update quotation status');
}

export async function deleteQuotationDraft(
  quotationId: string,
  _quotationNumber: string,
  _actor: AppUser,
): Promise<void> {
  const resp = await authFetch(`/api/data/quotations/${encodeURIComponent(quotationId)}`, {
    method: 'DELETE',
  });
  await parseJsonOrThrow(resp, 'Unable to delete draft quotation');
}

export async function convertQuotationToInvoice(
  quotation: Quotation,
  _actor: AppUser,
): Promise<Invoice> {
  const resp = await authFetch(
    `/api/data/quotations/${encodeURIComponent(quotation.id)}/convert-invoice`,
    { method: 'POST' },
  );
  const data = await parseJsonOrThrow<{ invoice: Invoice }>(resp, 'Unable to convert quotation to invoice');
  return data.invoice;
}

export async function fetchInvoices(): Promise<Invoice[]> {
  const resp = await authFetch('/api/data/invoices');
  const data = await parseJsonOrThrow<{ invoices: Invoice[] }>(resp, 'Unable to load invoices');
  return data.invoices;
}

export async function createDirectInvoice(
  input: Omit<Invoice, 'id' | 'invoiceNumber' | 'totalPaid' | 'outstandingBalance' | 'paymentStatus' | 'createdByUid' | 'createdByName' | 'createdAt' | 'updatedAt'>,
  _actor: AppUser,
): Promise<Invoice> {
  const resp = await authFetch('/api/data/invoices', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const data = await parseJsonOrThrow<{ invoice: Invoice }>(resp, 'Unable to create invoice');
  return data.invoice;
}

export async function fetchPayments(): Promise<Payment[]> {
  const resp = await authFetch('/api/data/payments');
  const data = await parseJsonOrThrow<{ payments: Payment[] }>(resp, 'Unable to load payments');
  return data.payments;
}

export async function recordInvoicePayment(
  params: {
    invoice: Invoice;
    paymentDate: string;
    amount: number;
    mode: PaymentMode;
    transactionRef: string;
    remarks: string;
    isRefund: boolean;
  },
  _actor: AppUser,
): Promise<Payment> {
  const resp = await authFetch('/api/data/payments', {
    method: 'POST',
    body: JSON.stringify({
      invoiceId: params.invoice.id,
      paymentDate: params.paymentDate,
      amount: params.amount,
      mode: params.mode,
      transactionRef: params.transactionRef,
      remarks: params.remarks,
      isRefund: params.isRefund,
    }),
  });
  const data = await parseJsonOrThrow<{ payment: Payment }>(resp, 'Unable to record payment');
  return data.payment;
}

export async function fetchBookings(): Promise<{
  bookings: Booking[];
  bookingHistory: BookingHistory[];
}> {
  const resp = await authFetch('/api/data/bookings');
  return parseJsonOrThrow(resp, 'Unable to load bookings');
}

export async function saveBooking(
  input: Omit<Booking, 'id' | 'bookingCode' | 'createdByUid' | 'createdByName' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    bookingCode?: string;
    previousStatus?: string;
  },
  _company: CompanySettings,
  _actor: AppUser,
): Promise<Booking> {
  const resp = await authFetch('/api/data/bookings', {
    method: 'POST',
    body: JSON.stringify({ booking: input }),
  });
  const data = await parseJsonOrThrow<{ booking: Booking }>(resp, 'Unable to save booking');
  return data.booking;
}

export async function updateBookingStatusOnly(
  booking: Booking,
  newStatus: BookingStatus,
  note: string,
  company: CompanySettings,
  actor: AppUser,
): Promise<void> {
  await saveBooking(
    {
      ...booking,
      status: newStatus,
      previousStatus: booking.status,
      remarks: note || booking.remarks,
    },
    company,
    actor,
  );
}

export async function fetchEmailDashboardData(): Promise<{
  reminders: TourReminderSetting[];
  logs: EmailLog[];
}> {
  const resp = await authFetch('/api/data/email-dashboard');
  return parseJsonOrThrow(resp, 'Unable to load email dashboard data');
}

export async function fetchFinancialLedgers(): Promise<FinancialLedger[]> {
  const resp = await authFetch('/api/data/financial-ledgers');
  const data = await parseJsonOrThrow<{ ledgers: FinancialLedger[] }>(
    resp,
    'Unable to load financial ledgers',
  );
  return data.ledgers;
}

export async function fetchActivityLogs(): Promise<ActivityLog[]> {
  const resp = await authFetch('/api/data/activity-logs');
  const data = await parseJsonOrThrow<{ activityLogs: ActivityLog[] }>(
    resp,
    'Unable to load activity logs',
  );
  return data.activityLogs;
}
