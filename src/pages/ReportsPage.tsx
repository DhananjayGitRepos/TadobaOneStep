import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { formatINR } from '../lib/formatters.ts';
import { downloadPdfReliably, ensurePdfAssetsReady, generateTableReportPdf } from '../lib/pdfGenerator.ts';
import type {
  AppUser,
  Booking,
  CompanySettings,
  Customer,
  FinancialLedger,
  Invoice,
  Payment,
  Quotation,
} from '../types/domain.ts';

interface ReportsPageProps {
  customers: Customer[];
  quotations: Quotation[];
  invoices: Invoice[];
  bookings: Booking[];
  payments: Payment[];
  ledgers: FinancialLedger[];
  company: CompanySettings;
  actor: AppUser;
}

type ReportKey =
  | 'customer'
  | 'quotation'
  | 'invoice'
  | 'booking'
  | 'safari'
  | 'resort'
  | 'payment'
  | 'outstanding'
  | 'monthly_revenue'
  | 'monthly_profit'
  | 'customer_business';

export function ReportsPage({
  customers,
  quotations,
  invoices,
  bookings,
  payments,
  ledgers,
  company,
  actor,
}: ReportsPageProps) {
  const isAdmin = actor.role === 'admin';
  const [reportKey, setReportKey] = useState<ReportKey>('booking');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const inRange = (d?: string) => {
    if (!d) return true;
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  const reportData = useMemo((): {
    title: string;
    headers: string[];
    rows: string[][];
  } => {
    switch (reportKey) {
      case 'customer':
        return {
          title: 'Customer Report',
          headers: ['Code', 'Name', 'Mobile', 'Email', 'City', 'State', 'Registered'],
          rows: customers
            .filter((c) => inRange(c.registrationDate))
            .map((c) => [c.customerCode, c.name, c.mobile, c.email || '—', c.city || '—', c.state || '—', c.registrationDate]),
        };
      case 'quotation':
        return {
          title: 'Quotation Report',
          headers: ['Quotation No.', 'Date', 'Customer', 'Tour Start', 'Status', 'Grand Total'],
          rows: quotations
            .filter((q) => inRange(q.quotationDate))
            .map((q) => [
              q.quotationNumber,
              q.quotationDate,
              q.customerSnapshot.name,
              q.tourDetails.startDate,
              q.status,
              formatINR(q.pricingSummary.grandTotal),
            ]),
        };
      case 'invoice':
        return {
          title: 'Invoice Report',
          headers: ['Invoice No.', 'Date', 'Customer', 'Grand Total', 'Paid', 'Balance', 'Status'],
          rows: invoices
            .filter((i) => inRange(i.invoiceDate))
            .map((i) => [
              i.invoiceNumber,
              i.invoiceDate,
              i.customerSnapshot.name,
              formatINR(i.pricingSummary.grandTotal),
              formatINR(i.totalPaid),
              formatINR(i.outstandingBalance),
              i.paymentStatus,
            ]),
        };
      case 'booking':
        return {
          title: 'Booking Report',
          headers: ['Booking ID', 'Customer', 'Start Date', 'End Date', 'Guests', 'Status', 'Total', 'Balance'],
          rows: bookings
            .filter((b) => inRange(b.tourStartDate))
            .map((b) => [
              b.bookingCode,
              b.customerName,
              b.tourStartDate,
              b.tourEndDate,
              String(b.totalGuests),
              b.status,
              formatINR(b.totalAmount),
              formatINR(b.balanceAmount),
            ]),
        };
      case 'safari': {
        const rows: string[][] = [];
        bookings.forEach((b) => {
          b.safariEntries.forEach((s) => {
            if (inRange(s.safariDate)) {
              rows.push([
                b.bookingCode,
                b.customerName,
                s.safariDate,
                s.zoneName,
                s.shift,
                String(s.gypsyCount),
                String(s.personsCount),
              ]);
            }
          });
        });
        return {
          title: 'Safari Booking Report',
          headers: ['Booking ID', 'Guest', 'Safari Date', 'Safari Zone', 'Shift', 'Gypsies', 'Guests'],
          rows,
        };
      }
      case 'resort': {
        const rows: string[][] = [];
        bookings.forEach((b) => {
          b.accommodationEntries.forEach((a) => {
            if (inRange(a.checkInDate)) {
              rows.push([
                b.bookingCode,
                b.customerName,
                a.resortName,
                a.roomCategory,
                a.checkInDate,
                a.checkOutDate,
                String(a.nights),
                a.mealPlan,
              ]);
            }
          });
        });
        return {
          title: 'Resort Booking Report',
          headers: ['Booking ID', 'Guest', 'Resort', 'Category', 'Check-In', 'Check-Out', 'Nights', 'Meal'],
          rows,
        };
      }
      case 'payment':
        return {
          title: 'Payment Report',
          headers: ['Receipt No.', 'Date', 'Invoice', 'Customer', 'Mode', 'Ref', 'Amount'],
          rows: payments
            .filter((p) => inRange(p.paymentDate))
            .map((p) => [
              p.receiptNumber,
              p.paymentDate,
              p.invoiceNumber,
              p.customerName,
              p.mode,
              p.transactionRef || '—',
              p.isRefund ? `-${formatINR(p.amount)}` : formatINR(p.amount),
            ]),
        };
      case 'outstanding':
        return {
          title: 'Outstanding Balance Report',
          headers: ['Invoice No.', 'Customer', 'Mobile', 'Grand Total', 'Paid', 'Outstanding', 'Status'],
          rows: invoices
            .filter((i) => i.outstandingBalance > 0 && inRange(i.invoiceDate))
            .map((i) => [
              i.invoiceNumber,
              i.customerSnapshot.name,
              i.customerSnapshot.mobile,
              formatINR(i.pricingSummary.grandTotal),
              formatINR(i.totalPaid),
              formatINR(i.outstandingBalance),
              i.paymentStatus,
            ]),
        };
      case 'monthly_revenue': {
        const map = new Map<string, { total: number; paid: number; count: number }>();
        invoices
          .filter((i) => inRange(i.invoiceDate))
          .forEach((i) => {
            const ym = (i.invoiceDate || '').slice(0, 7);
            const cur = map.get(ym) || { total: 0, paid: 0, count: 0 };
            cur.total += i.pricingSummary.grandTotal;
            cur.paid += i.totalPaid;
            cur.count += 1;
            map.set(ym, cur);
          });
        return {
          title: 'Monthly Revenue Report',
          headers: ['Month', 'Invoices', 'Billed Revenue', 'Collected', 'Pending'],
          rows: Array.from(map.entries())
            .sort(([a], [b]) => b.localeCompare(a))
            .map(([ym, v]) => [
              ym,
              String(v.count),
              formatINR(v.total),
              formatINR(v.paid),
              formatINR(Math.max(0, v.total - v.paid)),
            ]),
        };
      }
      case 'monthly_profit': {
        const map = new Map<string, { selling: number; cost: number; profit: number }>();
        ledgers
          .filter((l) => inRange(l.tourStartDate))
          .forEach((l) => {
            const ym = (l.tourStartDate || 'Unscheduled').slice(0, 7);
            const cur = map.get(ym) || { selling: 0, cost: 0, profit: 0 };
            cur.selling += l.totalSellingPrice;
            cur.cost += l.totalInternalCost;
            cur.profit += l.netProfit;
            map.set(ym, cur);
          });
        return {
          title: 'Monthly Profit Report',
          headers: ['Month', 'Selling Total', 'Internal Cost', 'Net Profit', 'Margin %'],
          rows: Array.from(map.entries()).map(([ym, v]) => [
            ym,
            formatINR(v.selling),
            formatINR(v.cost),
            formatINR(v.profit),
            v.selling > 0 ? `${((v.profit / v.selling) * 100).toFixed(1)}%` : '0%',
          ]),
        };
      }
      case 'customer_business': {
        const map = new Map<string, { name: string; quotes: number; billed: number; paid: number }>();
        customers.forEach((c) => {
          map.set(c.id, { name: c.name, quotes: 0, billed: 0, paid: 0 });
        });
        quotations.forEach((q) => {
          const cur = map.get(q.customerId);
          if (cur) cur.quotes += 1;
        });
        invoices.forEach((i) => {
          const cur = map.get(i.customerId);
          if (cur) {
            cur.billed += i.pricingSummary.grandTotal;
            cur.paid += i.totalPaid;
          }
        });
        return {
          title: 'Customer-Wise Business Report',
          headers: ['Customer', 'Quotations', 'Total Billed', 'Total Paid', 'Outstanding'],
          rows: Array.from(map.values()).map((v) => [
            v.name,
            String(v.quotes),
            formatINR(v.billed),
            formatINR(v.paid),
            formatINR(Math.max(0, v.billed - v.paid)),
          ]),
        };
      }
    }
  }, [reportKey, customers, quotations, invoices, bookings, payments, ledgers, fromDate, toDate]);

  const exportExcel = () => {
    const ws = XLSX.utils.aoa_to_sheet([reportData.headers, ...reportData.rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    XLSX.writeFile(wb, `${reportData.title.replace(/\s+/g, '_')}.xlsx`);
  };

  const exportCsv = () => {
    const csvLines = [reportData.headers, ...reportData.rows].map((row) =>
      row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','),
    );
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${reportData.title.replace(/\s+/g, '_')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const exportPdf = async () => {
    await ensurePdfAssetsReady();
    const pdf = generateTableReportPdf(
      reportData.title,
      `Date Filter: ${fromDate || 'All'} to ${toDate || 'All'}`,
      reportData.headers,
      reportData.rows,
      company,
    );
    void downloadPdfReliably(pdf, `${reportData.title.replace(/\s+/g, '_')}.pdf`);
  };

  const options: Array<{ id: ReportKey; label: string; adminOnly?: boolean }> = [
    { id: 'customer', label: 'Customer Report' },
    { id: 'quotation', label: 'Quotation Report' },
    { id: 'invoice', label: 'Invoice Report' },
    { id: 'booking', label: 'Booking Report' },
    { id: 'safari', label: 'Safari Booking Report' },
    { id: 'resort', label: 'Resort Booking Report' },
    { id: 'payment', label: 'Payment Report' },
    { id: 'outstanding', label: 'Outstanding Balance Report' },
    { id: 'monthly_revenue', label: 'Monthly Revenue Report' },
    { id: 'monthly_profit', label: 'Monthly Profit Report', adminOnly: true },
    { id: 'customer_business', label: 'Customer-Wise Business Report' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Reports &amp; Exports</h1>
          <p className="text-xs text-slate-500">
            Filter operational and financial reports by date range and export to Excel, CSV, or PDF.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={exportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <label className="font-medium text-slate-700">Report Type:</label>
          <select
            value={reportKey}
            onChange={(e) => setReportKey(e.target.value as ReportKey)}
            className="px-3 py-2 border border-slate-300 rounded-lg font-medium"
          >
            {options
              .filter((o) => !o.adminOnly || isAdmin)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-slate-500">From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
          />
          <span className="text-slate-500">To</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">{reportData.title}</h2>
          <span className="text-xs text-slate-500 tabular-nums">{reportData.rows.length} rows</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                {reportData.headers.map((h) => (
                  <th key={h} className="py-2.5 px-4 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {reportData.rows.map((r, idx) => (
                <tr key={idx} className="hover:bg-slate-50">
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="py-2.5 px-4 text-slate-700 tabular-nums">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
              {reportData.rows.length === 0 && (
                <tr>
                  <td colSpan={reportData.headers.length} className="py-10 text-center text-slate-500">
                    No records match the selected date range.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
