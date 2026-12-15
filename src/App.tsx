/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  BarChart3,
  CalendarCheck2,
  CreditCard,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Tags,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { LoginScreen } from './components/AuthGate.tsx';
import { BrandCrest } from './components/BrandMark.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { auth, authFetch, logOut, testConnection } from './lib/firebase.ts';
import {
  DEFAULT_COMPANY_SETTINGS,
  fetchActivityLogs,
  fetchAllUsers,
  fetchBookings,
  fetchCompanySettings,
  fetchCustomers,
  fetchEmailDashboardData,
  fetchFinancialLedgers,
  fetchInvoices,
  fetchPayments,
  fetchQuotations,
  fetchRateMaster,
  persistServerEmailResultsToFirestore,
  syncOrCreateUserProfile,
} from './lib/firestoreService.ts';
import { formatINR, formatReadableDate } from './lib/formatters.ts';
import { BookingsPage } from './pages/BookingsPage.tsx';
import { CompanySettingsPage } from './pages/CompanySettingsPage.tsx';
import { CustomersPage } from './pages/CustomersPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { EmailRemindersPage } from './pages/EmailRemindersPage.tsx';
import { InvoicesPage } from './pages/InvoicesPage.tsx';
import { PaymentsPage } from './pages/PaymentsPage.tsx';
import { ProfitLossPage } from './pages/ProfitLossPage.tsx';
import { QuotationBuilderPage } from './pages/QuotationBuilderPage.tsx';
import { QuotationsListPage } from './pages/QuotationsListPage.tsx';
import { RateMasterPage } from './pages/RateMasterPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { UserManagementPage } from './pages/UserManagementPage.tsx';
import type {
  ActivityLog,
  AppRoute,
  AppUser,
  Booking,
  BookingHistory,
  CompanySettings,
  Customer,
  EmailLog,
  FinancialLedger,
  Invoice,
  Payment,
  Quotation,
  RateHistory,
  ResortRate,
  SafariRate,
  ServiceRate,
  TourReminderSetting,
} from './types/domain.ts';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'rate-master', label: 'Rate Master', icon: Tags },
  { id: 'create-quotation', label: 'Create Quotation', icon: FilePlus2 },
  { id: 'quotations', label: 'All Quotations', icon: FileText },
  { id: 'create-invoice', label: 'Create Invoice', icon: FileSpreadsheet },
  { id: 'invoices', label: 'All Invoices', icon: ReceiptText },
  { id: 'bookings', label: 'Booking Management', icon: CalendarCheck2 },
  { id: 'payments', label: 'Payment Management', icon: CreditCard },
  { id: 'email-reminders', label: 'Email Reminders', icon: Mail },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'profit-loss', label: 'Profit & Loss', icon: TrendingUp, adminOnly: true },
  { id: 'users', label: 'User Management', icon: ShieldCheck, adminOnly: true },
  { id: 'company-settings', label: 'Company Settings', icon: Settings, adminOnly: true },
];

function AppWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [actor, setActor] = useState<AppUser | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [editingQuotation, setEditingQuotation] = useState<Quotation | null>(null);

  // Domain datasets
  const [company, setCompany] = useState<CompanySettings>(DEFAULT_COMPANY_SETTINGS);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [safariRates, setSafariRates] = useState<SafariRate[]>([]);
  const [resortRates, setResortRates] = useState<ResortRate[]>([]);
  const [serviceRates, setServiceRates] = useState<ServiceRate[]>([]);
  const [internalCosts, setInternalCosts] = useState<Record<string, number>>({});
  const [rateHistory, setRateHistory] = useState<RateHistory[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingHistory, setBookingHistory] = useState<BookingHistory[]>([]);
  const [reminders, setReminders] = useState<TourReminderSetting[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [ledgers, setLedgers] = useState<FinancialLedger[]>([]);

  // Global search
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const syncedServerOnce = useRef(false);

  const loadAppData = useCallback(async (currentUser: AppUser) => {
    setLoadingData(true);
    try {
      const isAdmin = currentUser.role === 'admin';
      const [
        comp,
        custs,
        rates,
        qtns,
        invs,
        pays,
        bkgs,
        emailData,
        acts,
        allUsers,
        finLedgers,
      ] = await Promise.all([
        fetchCompanySettings(),
        fetchCustomers(),
        fetchRateMaster(isAdmin),
        fetchQuotations(),
        fetchInvoices(),
        fetchPayments(),
        fetchBookings(),
        fetchEmailDashboardData(),
        fetchActivityLogs(),
        isAdmin ? fetchAllUsers() : Promise.resolve([]),
        isAdmin ? fetchFinancialLedgers() : Promise.resolve([]),
      ]);

      setCompany(comp);
      setCustomers(custs);
      setSafariRates(rates.safariRates);
      setResortRates(rates.resortRates);
      setServiceRates(rates.serviceRates);
      setInternalCosts(rates.internalCosts);
      setRateHistory(rates.rateHistory);
      setQuotations(qtns);
      setInvoices(invs);
      setPayments(pays);
      setBookings(bkgs.bookings);
      setBookingHistory(bkgs.bookingHistory);
      setReminders(emailData.reminders);
      setEmailLogs(emailData.logs);
      setActivityLogs(acts);
      setUsers(allUsers);
      setLedgers(finLedgers);

      // Background sync with server-side email scheduler so offline-sent emails reflect in Firestore
      if (!syncedServerOnce.current) {
        syncedServerOnce.current = true;
        void (async () => {
          try {
            const syncBookings = bkgs.bookings.filter((b) =>
              ['Confirmed', 'Partially Paid', 'Fully Paid', 'Cancelled'].includes(b.status),
            );
            if (syncBookings.length > 0) {
              await authFetch('/api/email/sync-bookings', {
                method: 'POST',
                body: JSON.stringify({
                  bookings: syncBookings.map((b) => ({
                    bookingId: b.id,
                    bookingCode: b.bookingCode,
                    customerId: b.customerId,
                    customerName: b.customerName,
                    emailAddress: b.customerEmail,
                    tourStartDate: b.tourStartDate,
                    tourEndDate: b.tourEndDate,
                    adults: b.adults,
                    children: b.children,
                    totalGuests: b.totalGuests,
                    safariEntries: b.safariEntries.map((s) => ({
                      safariDate: s.safariDate,
                      zoneName: s.zoneName,
                      shift: s.shift,
                      gypsyCount: s.gypsyCount,
                    })),
                    accommodationEntries: b.accommodationEntries.map((a) => ({
                      resortName: a.resortName,
                      roomCategory: a.roomCategory,
                      checkInDate: a.checkInDate,
                      checkOutDate: a.checkOutDate,
                      roomsCount: a.roomsCount,
                      villasCount: a.villasCount,
                      mealPlan: a.mealPlan,
                    })),
                    status: b.status,
                  })),
                  agencyBrand: {
                    agencyName: comp.agencyName,
                    contactNumber: comp.contactNumber,
                    whatsappNumber: comp.whatsappNumber,
                    emailAddress: comp.emailAddress,
                    website: comp.website,
                    officeAddress: comp.officeAddress,
                  },
                }),
              });
            }
            const statusResp = await authFetch('/api/email/status');
            if (statusResp.ok) {
              const payload = (await statusResp.json()) as {
                jobs?: Parameters<typeof persistServerEmailResultsToFirestore>[0];
                logs?: Parameters<typeof persistServerEmailResultsToFirestore>[1];
              };
              if (payload.jobs?.length || payload.logs?.length) {
                await persistServerEmailResultsToFirestore(
                  payload.jobs || [],
                  payload.logs || [],
                );
                const freshEmail = await fetchEmailDashboardData();
                setReminders(freshEmail.reminders);
                setEmailLogs(freshEmail.logs);
              }
            }
          } catch {
            // Non-blocking background sync
          }
        })();
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setAuthError('');
      if (!firebaseUser) {
        setActor(null);
        setAuthReady(true);
        syncedServerOnce.current = false;
        return;
      }
      try {
        const profile = await syncOrCreateUserProfile(
          firebaseUser.uid,
          firebaseUser.email || '',
          firebaseUser.displayName || '',
        );
        setActor(profile);
        setAuthReady(true);
        await loadAppData(profile);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to verify user profile.');
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [loadAppData]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSearchFocused(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const refreshAll = useCallback(async () => {
    if (!actor || !actor.active) return;
    await loadAppData(actor);
  }, [actor, loadAppData]);

  const navigateTo = useCallback((nextRoute: AppRoute) => {
    if (nextRoute === 'create-quotation') {
      setEditingQuotation(null);
    }
    setRoute(nextRoute);
    setSidebarOpen(false);
    setSearchFocused(false);
  }, []);

  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return null;

    const matchedCustomers = customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.mobile.toLowerCase().includes(q) ||
          c.whatsapp.toLowerCase().includes(q) ||
          c.customerCode.toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q),
      )
      .slice(0, 4);

    const matchedQuotations = quotations
      .filter(
        (qt) =>
          qt.quotationNumber.toLowerCase().includes(q) ||
          qt.customerSnapshot.name.toLowerCase().includes(q) ||
          qt.customerSnapshot.mobile.toLowerCase().includes(q) ||
          qt.tourDetails.startDate.toLowerCase().includes(q) ||
          qt.status.toLowerCase().includes(q) ||
          qt.safariItems.some(
            (s) =>
              s.zoneName.toLowerCase().includes(q) || s.safariDate.toLowerCase().includes(q),
          ) ||
          qt.accommodationItems.some((a) => a.resortName.toLowerCase().includes(q)),
      )
      .slice(0, 4);

    const matchedInvoices = invoices
      .filter(
        (inv) =>
          inv.invoiceNumber.toLowerCase().includes(q) ||
          (inv.quotationNumber || '').toLowerCase().includes(q) ||
          inv.customerSnapshot.name.toLowerCase().includes(q) ||
          inv.customerSnapshot.mobile.toLowerCase().includes(q) ||
          inv.paymentStatus.toLowerCase().includes(q) ||
          inv.tourDetails.startDate.toLowerCase().includes(q) ||
          inv.safariItems.some(
            (s) =>
              s.zoneName.toLowerCase().includes(q) || s.safariDate.toLowerCase().includes(q),
          ) ||
          inv.accommodationItems.some((a) => a.resortName.toLowerCase().includes(q)),
      )
      .slice(0, 4);

    const matchedBookings = bookings
      .filter(
        (b) =>
          b.bookingCode.toLowerCase().includes(q) ||
          b.customerName.toLowerCase().includes(q) ||
          b.customerMobile.toLowerCase().includes(q) ||
          b.tourStartDate.toLowerCase().includes(q) ||
          b.status.toLowerCase().includes(q) ||
          b.safariEntries.some(
            (s) =>
              s.zoneName.toLowerCase().includes(q) || s.safariDate.toLowerCase().includes(q),
          ) ||
          b.accommodationEntries.some((a) => a.resortName.toLowerCase().includes(q)),
      )
      .slice(0, 4);

    const totalCount =
      matchedCustomers.length +
      matchedQuotations.length +
      matchedInvoices.length +
      matchedBookings.length;

    return {
      customers: matchedCustomers,
      quotations: matchedQuotations,
      invoices: matchedInvoices,
      bookings: matchedBookings,
      totalCount,
    };
  }, [globalSearch, customers, quotations, invoices, bookings]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F7F8F7] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-slate-600 text-sm">
          <BrandCrest className="w-8 h-8" />
          <span>Loading Tadoba One Step Solution...</span>
        </div>
      </div>
    );
  }

  if (!actor) {
    return <LoginScreen errorMsg={authError} />;
  }

  const isAdmin = true;
  const visibleNavItems = NAV_ITEMS;
  const activeRoute: AppRoute = route;

  return (
    <div className="min-h-screen bg-[#F7F8F7] flex text-slate-900">
      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-[#143326] text-white flex flex-col shrink-0 transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-4 border-b border-white/10 flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => navigateTo('dashboard')}
            className="flex items-center gap-2.5 text-left min-w-0"
          >
            <img
              src={company.logoDataUrl || '/src/assets/images/tadoba_agency_logo_1797351827329.jpg'}
              alt={company.agencyName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg object-contain bg-white p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate font-display leading-tight">
                {company.agencyName || 'TADOBA ONE STEP SOLUTION'}
              </div>
              <div className="text-[11px] text-[#D8B48A] truncate">Safari Operations Portal</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 text-white/75 hover:text-white"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNavItems.map((item, idx) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            const showAdminDivider = item.adminOnly && idx > 0 && !visibleNavItems[idx - 1]?.adminOnly;
            return (
              <div key={item.id}>
                {showAdminDivider && (
                  <div className="pt-3 pb-1.5 px-2 text-[10px] font-semibold tracking-wider uppercase text-[#D8B48A]/80">
                    Administration
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#1B4332] text-white ring-1 ring-[#D8B48A]/40'
                      : 'text-white/80 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0 text-[#D8B48A]" />
                  <span className="truncate">{item.label}</span>
                </button>
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 text-xs">
          <div className="px-2 py-1.5">
            <div className="font-medium text-white truncate">{actor.displayName || actor.email}</div>
            <div className="text-[11px] text-white/65 truncate">
              {isAdmin ? 'Administrator' : 'Staff Operator'}
              {!isAdmin && actor.canEditSellingPrice ? ' · Price Override' : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logOut()}
            className="mt-1 w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-white/80 hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Global Search */}
            <div ref={searchBoxRef} className="relative flex-1 max-w-xl">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalSearch}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setGlobalSearch(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search customer, mobile, quote, invoice, booking, safari date, zone, resort..."
                className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#1B4332]"
              />
              {globalSearch && (
                <button
                  type="button"
                  onClick={() => setGlobalSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {searchFocused && searchResults && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg max-h-[70vh] overflow-y-auto z-50 divide-y divide-slate-100">
                  {searchResults.totalCount === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">
                      No matching customers, quotations, invoices, or bookings found.
                    </div>
                  ) : (
                    <>
                      {searchResults.customers.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Customers
                          </div>
                          {searchResults.customers.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => navigateTo('customers')}
                              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                            >
                              <div>
                                <span className="font-medium text-slate-900">{c.name}</span>
                                <span className="text-slate-500 ml-2">{c.mobile}</span>
                              </div>
                              <span className="font-mono text-[11px] text-[#1B4332]">{c.customerCode}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {searchResults.quotations.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Quotations
                          </div>
                          {searchResults.quotations.map((qt) => (
                            <button
                              key={qt.id}
                              type="button"
                              onClick={() => {
                                setEditingQuotation(qt);
                                setRoute('create-quotation');
                                setSearchFocused(false);
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-mono font-medium text-[#1B4332]">
                                  {qt.quotationNumber}
                                </span>
                                <span className="text-slate-700 ml-2">{qt.customerSnapshot.name}</span>
                                <span className="text-slate-400 ml-2">
                                  {formatReadableDate(qt.tourDetails.startDate)}
                                </span>
                              </div>
                              <span className="tabular-nums text-slate-700 shrink-0">
                                {formatINR(qt.pricingSummary.grandTotal)} · {qt.status}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {searchResults.invoices.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Invoices
                          </div>
                          {searchResults.invoices.map((inv) => (
                            <button
                              key={inv.id}
                              type="button"
                              onClick={() => navigateTo('invoices')}
                              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-mono font-medium text-[#1B4332]">
                                  {inv.invoiceNumber}
                                </span>
                                <span className="text-slate-700 ml-2">{inv.customerSnapshot.name}</span>
                              </div>
                              <span className="tabular-nums text-slate-700 shrink-0">
                                {formatINR(inv.pricingSummary.grandTotal)} · {inv.paymentStatus}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {searchResults.bookings.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Bookings
                          </div>
                          {searchResults.bookings.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => navigateTo('bookings')}
                              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-mono font-medium text-[#1B4332]">
                                  {b.bookingCode}
                                </span>
                                <span className="text-slate-700 ml-2">{b.customerName}</span>
                                <span className="text-slate-400 ml-2">
                                  {formatReadableDate(b.tourStartDate)}
                                </span>
                              </div>
                              <span className="text-slate-700 shrink-0">{b.status}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={loadingData}
              title="Refresh workspace data"
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => navigateTo('create-quotation')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">New Quotation</span>
              <span className="sm:hidden">Quote</span>
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {activeRoute === 'dashboard' && (
            <DashboardPage
              customers={customers}
              quotations={quotations}
              invoices={invoices}
              payments={payments}
              bookings={bookings}
              activityLogs={activityLogs}
              onNavigate={navigateTo}
            />
          )}

          {activeRoute === 'customers' && (
            <CustomersPage
              customers={customers}
              quotations={quotations}
              invoices={invoices}
              bookings={bookings}
              payments={payments}
              actor={actor}
              onRefresh={refreshAll}
            />
          )}

          {activeRoute === 'rate-master' && (
            <RateMasterPage
              safariRates={safariRates}
              resortRates={resortRates}
              serviceRates={serviceRates}
              internalCosts={internalCosts}
              rateHistory={rateHistory}
              actor={actor}
              onRefresh={refreshAll}
            />
          )}

          {activeRoute === 'create-quotation' && (
            <QuotationBuilderPage
              customers={customers}
              safariRates={safariRates}
              resortRates={resortRates}
              serviceRates={serviceRates}
              internalCosts={internalCosts}
              company={company}
              actor={actor}
              editingQuotation={editingQuotation}
              onClearEditing={() => setEditingQuotation(null)}
              onSaved={refreshAll}
              onGoToQuotations={() => navigateTo('quotations')}
            />
          )}

          {activeRoute === 'quotations' && (
            <QuotationsListPage
              quotations={quotations}
              company={company}
              actor={actor}
              onEditQuotation={(q) => {
                setEditingQuotation(q);
                setRoute('create-quotation');
              }}
              onCreateNew={() => navigateTo('create-quotation')}
              onRefresh={refreshAll}
              onGoToInvoices={() => navigateTo('invoices')}
              onGoToBookings={() => navigateTo('bookings')}
            />
          )}

          {(activeRoute === 'invoices' || activeRoute === 'create-invoice') && (
            <InvoicesPage
              key={activeRoute === 'create-invoice' ? 'create-invoice' : 'invoices-list'}
              invoices={invoices}
              customers={customers}
              company={company}
              actor={actor}
              openDirectModalInitial={activeRoute === 'create-invoice'}
              onClearDirectModalInitial={() => setRoute('invoices')}
              onRefresh={refreshAll}
            />
          )}

          {activeRoute === 'bookings' && (
            <BookingsPage
              bookings={bookings}
              bookingHistory={bookingHistory}
              customers={customers}
              quotations={quotations}
              company={company}
              actor={actor}
              onRefresh={refreshAll}
            />
          )}

          {activeRoute === 'payments' && (
            <PaymentsPage
              payments={payments}
              invoices={invoices}
              company={company}
              actor={actor}
              onRefresh={refreshAll}
            />
          )}

          {activeRoute === 'email-reminders' && (
            <EmailRemindersPage
              bookings={bookings}
              reminders={reminders}
              emailLogs={emailLogs}
              company={company}
              actor={actor}
              onRefresh={refreshAll}
            />
          )}

          {activeRoute === 'reports' && (
            <ReportsPage
              customers={customers}
              quotations={quotations}
              invoices={invoices}
              bookings={bookings}
              payments={payments}
              ledgers={ledgers}
              company={company}
              actor={actor}
            />
          )}

          {activeRoute === 'profit-loss' && isAdmin && <ProfitLossPage ledgers={ledgers} />}

          {activeRoute === 'users' && isAdmin && (
            <UserManagementPage users={users} currentActor={actor} onRefresh={refreshAll} />
          )}

          {activeRoute === 'company-settings' && isAdmin && (
            <CompanySettingsPage company={company} actor={actor} onRefresh={refreshAll} />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppWorkspace />
    </ErrorBoundary>
  );
}
