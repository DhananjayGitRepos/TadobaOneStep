import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Calendar, Compass, Plus } from 'lucide-react';
import { SafeImage } from '../components/BrandMark.tsx';
import { formatINR, formatReadableDate, formatTimestamp, todayIso } from '../lib/formatters.ts';
import type {
  ActivityLog,
  AppRoute,
  Booking,
  Customer,
  Invoice,
  Payment,
  Quotation,
} from '../types/domain.ts';

interface DashboardProps {
  customers: Customer[];
  quotations: Quotation[];
  invoices: Invoice[];
  payments: Payment[];
  bookings: Booking[];
  activityLogs: ActivityLog[];
  onNavigate: (route: AppRoute) => void;
}

export function DashboardPage({
  customers,
  quotations,
  invoices,
  payments,
  bookings,
  activityLogs,
  onNavigate,
}: DashboardProps) {
  const today = todayIso();

  const metrics = useMemo(() => {
    const pendingQuotes = quotations.filter((q) => ['Draft', 'Sent', 'Pending'].includes(q.status)).length;
    const acceptedQuotes = quotations.filter((q) =>
      ['Accepted', 'Converted to Invoice'].includes(q.status),
    ).length;
    const confirmedBookings = bookings.filter((b) =>
      ['Confirmed', 'Partially Paid', 'Fully Paid', 'Completed'].includes(b.status),
    );
    const totalBookingRevenue = invoices.reduce(
      (sum, inv) => sum + Number(inv.pricingSummary.grandTotal || 0),
      0,
    );
    const totalPaymentsReceived = payments
      .filter((p) => !p.isRefund)
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const outstandingPayments = invoices.reduce(
      (sum, inv) => sum + Number(inv.outstandingBalance || 0),
      0,
    );
    const totalSafariBookings = bookings.reduce(
      (sum, b) => sum + (b.safariEntries?.length || 0),
      0,
    );
    const totalResortBookings = bookings.reduce(
      (sum, b) => sum + (b.accommodationEntries?.length || 0),
      0,
    );
    const upcomingTours = confirmedBookings
      .filter((b) => b.tourStartDate >= today)
      .sort((a, b) => a.tourStartDate.localeCompare(b.tourStartDate));

    const upcomingSafariDates: Array<{
      date: string;
      zone: string;
      shift: string;
      gypsies: number;
      customerName: string;
      bookingCode: string;
    }> = [];
    confirmedBookings.forEach((b) => {
      (b.safariEntries || []).forEach((s) => {
        if (s.safariDate >= today) {
          upcomingSafariDates.push({
            date: s.safariDate,
            zone: s.zoneName,
            shift: s.shift,
            gypsies: s.gypsyCount,
            customerName: b.customerName,
            bookingCode: b.bookingCode,
          });
        }
      });
    });
    upcomingSafariDates.sort((a, b) => a.date.localeCompare(b.date));

    const conversionRate =
      quotations.length > 0 ? Math.round((acceptedQuotes / quotations.length) * 100) : 0;

    return {
      pendingQuotes,
      acceptedQuotes,
      confirmedCount: confirmedBookings.length,
      totalBookingRevenue,
      totalPaymentsReceived,
      outstandingPayments,
      totalSafariBookings,
      totalResortBookings,
      upcomingTours,
      upcomingSafariDates,
      conversionRate,
    };
  }, [quotations, bookings, invoices, payments, today]);

  const monthlySeries = useMemo(() => {
    const map = new Map<string, { month: string; revenue: number; bookings: number }>();
    const monthName = (ym: string) => {
      const [y, m] = ym.split('-').map(Number);
      if (!y || !m) return ym;
      return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC',
      });
    };

    invoices.forEach((inv) => {
      const ym = (inv.invoiceDate || today).slice(0, 7);
      const cur = map.get(ym) || { month: monthName(ym), revenue: 0, bookings: 0 };
      cur.revenue += Number(inv.pricingSummary.grandTotal || 0);
      map.set(ym, cur);
    });

    bookings.forEach((b) => {
      const ym = (b.tourStartDate || today).slice(0, 7);
      const cur = map.get(ym) || { month: monthName(ym), revenue: 0, bookings: 0 };
      cur.bookings += 1;
      map.set(ym, cur);
    });

    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([, val]) => val);
  }, [invoices, bookings, today]);

  const zoneStats = useMemo(() => {
    const counts = new Map<string, number>();
    bookings.forEach((b) => {
      (b.safariEntries || []).forEach((s) => {
        const key = s.zoneName || 'Unassigned';
        counts.set(key, (counts.get(key) || 0) + (s.gypsyCount || 1));
      });
    });
    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .slice(0, 5);
  }, [bookings]);

  const resortStats = useMemo(() => {
    const counts = new Map<string, number>();
    bookings.forEach((b) => {
      (b.accommodationEntries || []).forEach((a) => {
        const key = a.resortName || 'Resort';
        counts.set(key, (counts.get(key) || 0) + (a.nights || 1));
      });
    });
    return Array.from(counts.entries())
      .map(([resort, nights]) => ({ resort, nights }))
      .slice(0, 5);
  }, [bookings]);

  const PIE_COLORS = ['#1B4332', '#2D6A4F', '#7C5836', '#B08968', '#52796F'];

  return (
    <div className="space-y-6">
      {/* Hero Banner Split */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#7C5836] uppercase tracking-wider mb-1">
                Tadoba Andhari Tiger Reserve · Operations Hub
              </p>
              <h1 className="text-2xl font-semibold text-slate-900 tracking-tight text-balance">
                Safari Quotations, Bookings &amp; Revenue Overview
              </h1>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('create-quotation')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326] transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                New Quotation
              </button>
              <button
                type="button"
                onClick={() => onNavigate('customers')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Add Customer
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6 mt-6 border-t border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Total Revenue</div>
              <div className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                {formatINR(metrics.totalBookingRevenue)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Payments Received</div>
              <div className="text-xl font-semibold text-[#16A34A] tabular-nums mt-0.5">
                {formatINR(metrics.totalPaymentsReceived)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Outstanding</div>
              <div className="text-xl font-semibold text-[#D97706] tabular-nums mt-0.5">
                {formatINR(metrics.outstandingPayments)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Conversion Rate</div>
              <div className="text-xl font-semibold text-[#1B4332] tabular-nums mt-0.5">
                {metrics.conversionRate}%
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 relative rounded-xl overflow-hidden border border-slate-200 min-h-[190px]">
          <SafeImage
            src="/src/assets/images/tadoba_tiger_portrait_1797350591166.jpg"
            alt="TADOBA ONE STEP SOLUTION - Bengal tiger near waterhole in Tadoba"
            className="w-full h-full lg:h-full object-cover"
            fallbackTitle="TADOBA ONE STEP SOLUTION"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-black/45 flex flex-col justify-between p-5 text-white">
            <div className="text-[11px] font-bold tracking-wider uppercase text-white/95 drop-shadow">
              TADOBA ONE STEP SOLUTION
            </div>
            <div>
              <div className="text-xs text-[#D8B48A] font-medium">Upcoming Departures</div>
              <div className="text-2xl font-semibold tabular-nums">
                {metrics.upcomingTours.length} Confirmed Tour{metrics.upcomingTours.length === 1 ? '' : 's'}
              </div>
              <div className="text-xs text-slate-200 mt-0.5">
                {metrics.upcomingSafariDates.length} upcoming safari drive(s) scheduled
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Customers', value: customers.length, route: 'customers' as AppRoute },
          { label: 'Total Quotations', value: quotations.length, sub: `${metrics.pendingQuotes} pending · ${metrics.acceptedQuotes} accepted`, route: 'quotations' as AppRoute },
          { label: 'Confirmed Bookings', value: metrics.confirmedCount, sub: `${bookings.length} total register`, route: 'bookings' as AppRoute },
          { label: 'Total Invoices', value: invoices.length, sub: `${payments.length} receipts logged`, route: 'invoices' as AppRoute },
          { label: 'Safari & Resort Units', value: metrics.totalSafariBookings + metrics.totalResortBookings, sub: `${metrics.totalSafariBookings} safaris · ${metrics.totalResortBookings} stays`, route: 'bookings' as AppRoute },
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => onNavigate(kpi.route)}
            className="text-left bg-white border border-slate-200 rounded-xl p-4 hover:border-[#1B4332]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{kpi.label}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-semibold text-slate-900 tabular-nums mt-1.5">
              {kpi.value}
            </div>
            {kpi.sub && <div className="text-xs text-slate-500 mt-1 truncate">{kpi.sub}</div>}
          </button>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Monthly Revenue &amp; Bookings</h2>
              <p className="text-xs text-slate-500">Billed invoice totals across recent months</p>
            </div>
          </div>
          <div className="h-64">
            {monthlySeries.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip
                    formatter={(val: unknown, name: unknown) =>
                      name === 'revenue' ? [formatINR(Number(val)), 'Revenue'] : [String(val), 'Bookings']
                    }
                  />
                  <Bar dataKey="revenue" fill="#1B4332" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                Create quotations and convert invoices to populate monthly revenue charts.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Safari Zone &amp; Resort Breakdown</h2>
              <p className="text-xs text-slate-500">Gypsies booked by Tadoba gate</p>
            </div>
            <Compass className="w-4 h-4 text-[#7C5836]" />
          </div>
          <div className="h-44">
            {zoneStats.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={zoneStats}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={38}
                    outerRadius={64}
                    paddingAngle={3}
                  >
                    {zoneStats.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                No safari bookings recorded yet.
              </div>
            )}
          </div>
          {resortStats.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              <div className="text-xs font-medium text-slate-700">Top Resorts (Booked Nights)</div>
              {resortStats.map((r) => (
                <div key={r.resort} className="flex items-center justify-between text-xs text-slate-600">
                  <span className="truncate">{r.resort}</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {r.nights} nights
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Upcoming Tours, Safari Dates & Recent Activity */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Upcoming Tours &amp; Safari Dates</h2>
            <button
              type="button"
              onClick={() => onNavigate('bookings')}
              className="text-xs font-medium text-[#1B4332] hover:underline"
            >
              View Booking Register
            </button>
          </div>
          {metrics.upcomingTours.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3 font-medium">Booking</th>
                    <th className="py-2 px-3 font-medium">Guest</th>
                    <th className="py-2 px-3 font-medium">Tour Dates</th>
                    <th className="py-2 px-3 font-medium">Safaris</th>
                    <th className="py-2 pl-3 font-medium text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {metrics.upcomingTours.slice(0, 6).map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3 font-mono font-medium text-slate-900">{b.bookingCode}</td>
                      <td className="py-2.5 px-3 text-slate-700">{b.customerName}</td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums">
                        {formatReadableDate(b.tourStartDate)} – {formatReadableDate(b.tourEndDate)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {b.safariEntries.length} Safari(s)
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatINR(b.balanceAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500">
              <Calendar className="w-5 h-5 mx-auto mb-2 text-slate-400" />
              No upcoming confirmed tours yet.
            </div>
          )}

          {metrics.upcomingSafariDates.length > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100">
              <div className="text-xs font-semibold text-slate-700 mb-2">Next Safari Drives</div>
              <div className="space-y-1.5">
                {metrics.upcomingSafariDates.slice(0, 4).map((s, idx) => (
                  <div
                    key={`${s.bookingCode}-${idx}`}
                    className="flex items-center justify-between text-xs text-slate-600 py-1"
                  >
                    <span>
                      <span className="font-mono text-slate-900">{formatReadableDate(s.date)}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="font-medium text-slate-800">{s.zone}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span>{s.shift}</span>
                    </span>
                    <span className="text-slate-500">
                      {s.customerName} ({s.gypsies} Gypsy)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Recent Activity</h2>
          {activityLogs.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {activityLogs.slice(0, 8).map((act) => (
                <div key={act.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-800 truncate">{act.summary}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {act.actorName} <span aria-hidden="true">·</span>{' '}
                      <span className="font-mono">{act.entityNumber}</span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                    {formatTimestamp(act.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500">
              Activity updates appear automatically as you add customers, quotations, and payments.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
