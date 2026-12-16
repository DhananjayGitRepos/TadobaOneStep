import { useEffect, useMemo, useState } from 'react';
import { CreditCard, FileText, Plus, Search, X } from 'lucide-react';
import { PdfPreviewModal } from '../components/PdfPreviewModal.tsx';
import { createDirectInvoice, recordInvoicePayment } from '../lib/firestoreService.ts';
import { addDaysIso, calculateNightsBetween, formatINR, formatReadableDate, todayIso } from '../lib/formatters.ts';
import { arePdfAssetsReady, ensurePdfAssetsReady, generateInvoicePdf } from '../lib/pdfGenerator.ts';
import type {
  AppUser,
  CompanySettings,
  Customer,
  Invoice,
  PaymentMode,
  PaymentStatus,
} from '../types/domain.ts';

interface InvoicesPageProps {
  invoices: Invoice[];
  customers: Customer[];
  company: CompanySettings;
  actor: AppUser;
  openDirectModalInitial?: boolean;
  onClearDirectModalInitial?: () => void;
  onRefresh: () => Promise<void>;
}

export function InvoicesPage({
  invoices,
  customers,
  company,
  actor,
  openDirectModalInitial,
  onClearDirectModalInitial,
  onRefresh,
}: InvoicesPageProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [previewInv, setPreviewInv] = useState<Invoice | null>(null);
  const [pdfAssetsReady, setPdfAssetsReady] = useState(arePdfAssetsReady);
  useEffect(() => {
    if (!pdfAssetsReady) {
      void ensurePdfAssetsReady().then(() => setPdfAssetsReady(true));
    }
  }, [pdfAssetsReady]);
  const [payModalInv, setPayModalInv] = useState<Invoice | null>(null);
  const [payForm, setPayForm] = useState({
    amount: 0,
    paymentDate: todayIso(),
    mode: 'UPI' as PaymentMode,
    transactionRef: '',
    remarks: '',
  });
  const [directModal, setDirectModal] = useState(Boolean(openDirectModalInitial));
  const [directForm, setDirectForm] = useState({
    customerId: '',
    startDate: addDaysIso(todayIso(), 7),
    endDate: addDaysIso(todayIso(), 9),
    adults: 2,
    children: 0,
    serviceName: 'Tadoba Wildlife Safari Package',
    amount: 25000,
    advance: 0,
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.paymentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        (inv.quotationNumber || '').toLowerCase().includes(q) ||
        inv.customerSnapshot.name.toLowerCase().includes(q) ||
        inv.customerSnapshot.mobile.toLowerCase().includes(q)
      );
    });
  }, [invoices, search, statusFilter]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalInv || payForm.amount <= 0) return;
    setSaving(true);
    try {
      await recordInvoicePayment(
        {
          invoice: payModalInv,
          amount: payForm.amount,
          paymentDate: payForm.paymentDate,
          mode: payForm.mode,
          transactionRef: payForm.transactionRef,
          remarks: payForm.remarks,
          isRefund: false,
        },
        actor,
      );
      await onRefresh();
      setPayModalInv(null);
    } finally {
      setSaving(false);
    }
  };

  const handleDirectCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cust = customers.find((c) => c.id === directForm.customerId);
    if (!cust) return;
    setSaving(true);
    try {
      const nights = Math.max(1, calculateNightsBetween(directForm.startDate, directForm.endDate));
      const days = nights + 1;
      const subtotal = Number(directForm.amount || 0);
      const taxAmount = company.defaultTaxEnabled
        ? Math.round((subtotal * (company.defaultTaxRate || 0)) / 100)
        : 0;
      const grandTotal = subtotal + taxAmount;
      await createDirectInvoice(
        {
          invoiceDate: todayIso(),
          dueDate: directForm.startDate,
          customerId: cust.id,
          customerSnapshot: {
            customerCode: cust.customerCode,
            name: cust.name,
            mobile: cust.mobile,
            whatsapp: cust.whatsapp,
            email: cust.email,
            address: cust.address,
            city: cust.city,
            state: cust.state,
            country: cust.country,
            gstNumber: cust.gstNumber,
          },
          tourDetails: {
            startDate: directForm.startDate,
            endDate: directForm.endDate,
            days,
            nights,
            adults: directForm.adults,
            children: directForm.children,
            totalPersons: directForm.adults + directForm.children,
            specialRequirements: '',
            remarks: directForm.notes,
          },
          safariItems: [],
          accommodationItems: [],
          extraPersonDetails: {
            extraAdults: 0,
            extraChildren: 0,
            extraAdultRate: 0,
            extraChildRate: 0,
            extraBedCount: 0,
            extraBedRate: 0,
            additionalMealCharges: 0,
            totalAmount: 0,
          },
          additionalServices: [
            {
              id: 'direct_pkg',
              serviceName: directForm.serviceName,
              description: 'Custom wildlife tour billing',
              quantity: 1,
              defaultRate: subtotal,
              rate: subtotal,
              rateSource: 'custom',
              isCustomRate: true,
              totalAmount: subtotal,
            },
          ],
          pricingSummary: {
            safariTotal: 0,
            accommodationTotal: 0,
            extraPersonTotal: 0,
            additionalServicesTotal: subtotal,
            subtotal,
            discountType: 'fixed',
            discountValue: 0,
            discountAmount: 0,
            taxableAmount: subtotal,
            taxEnabled: company.defaultTaxEnabled,
            taxLabel: company.defaultTaxLabel || 'GST',
            taxRate: company.defaultTaxRate || 0,
            taxAmount,
            grandTotal,
            advancePayment: Number(directForm.advance || 0),
            balanceAmount: Math.max(0, grandTotal - Number(directForm.advance || 0)),
            hasCustomRates: true,
          },
          notes: directForm.notes,
        },
        actor,
      );
      await onRefresh();
      setDirectModal(false);
      onClearDirectModalInitial?.();
    } finally {
      setSaving(false);
    }
  };

  const previewPdfDoc = useMemo(() => {
    if (!previewInv) return null;
    void pdfAssetsReady;
    return generateInvoicePdf(previewInv, company);
  }, [previewInv, company, pdfAssetsReady]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Invoices &amp; Billing</h1>
          <p className="text-xs text-slate-500">
            Invoices carry forward exact approved quotation rates and track live payment balances.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDirectModal(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
        >
          <Plus className="w-3.5 h-3.5" />
          Create Direct Invoice
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice no., quotation ref, customer..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Payment Statuses</option>
            {(['Unpaid', 'Partially Paid', 'Fully Paid', 'Refunded'] as PaymentStatus[]).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {filtered.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Invoice No.</th>
                  <th className="py-2.5 px-4 font-medium">Customer</th>
                  <th className="py-2.5 px-4 font-medium">Tour Dates</th>
                  <th className="py-2.5 px-4 font-medium text-right">Grand Total</th>
                  <th className="py-2.5 px-4 font-medium text-right">Paid</th>
                  <th className="py-2.5 px-4 font-medium text-right">Balance</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</div>
                      <div className="text-[11px] text-slate-500">
                        {formatReadableDate(inv.invoiceDate)}
                        {inv.quotationNumber ? ` · Ref ${inv.quotationNumber}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{inv.customerSnapshot.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{inv.customerSnapshot.mobile}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums">
                      {formatReadableDate(inv.tourDetails.startDate)} – {formatReadableDate(inv.tourDetails.endDate)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatINR(inv.pricingSummary.grandTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#16A34A]">
                      {formatINR(inv.totalPaid)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#D97706]">
                      {formatINR(inv.outstandingBalance)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-medium ${
                          inv.paymentStatus === 'Fully Paid'
                            ? 'text-[#16A34A]'
                            : inv.paymentStatus === 'Partially Paid'
                              ? 'text-[#D97706]'
                              : inv.paymentStatus === 'Refunded'
                                ? 'text-slate-500'
                                : 'text-[#DC2626]'
                        }`}
                      >
                        {inv.paymentStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewInv(inv)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1B4332] hover:bg-[#F2F7F5] rounded"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          PDF
                        </button>
                        {inv.outstandingBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayForm({
                                amount: inv.outstandingBalance,
                                paymentDate: todayIso(),
                                mode: 'UPI',
                                transactionRef: '',
                                remarks: '',
                              });
                              setPayModalInv(inv);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1B4332] text-white rounded hover:bg-[#143326]"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Pay
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-12 text-center text-xs text-slate-500">
            No invoices found. Convert an approved quotation or create a direct invoice.
          </div>
        )}
      </div>

      {/* Record Payment Modal */}
      {payModalInv && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Record Payment · {payModalInv.invoiceNumber}
              </h3>
              <button type="button" onClick={() => setPayModalInv(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-[#FAFBF9] border border-slate-200 flex justify-between">
                <span className="text-slate-600">Outstanding Balance</span>
                <span className="font-mono font-semibold text-slate-900">
                  {formatINR(payModalInv.outstandingBalance)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Amount (₹) *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={payForm.amount}
                    onChange={(e) => setPayForm({ ...payForm, amount: Number(e.target.value || 0) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Payment Date *</label>
                  <input
                    required
                    type="date"
                    value={payForm.paymentDate}
                    onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mode</label>
                  <select
                    value={payForm.mode}
                    onChange={(e) => setPayForm({ ...payForm, mode: e.target.value as PaymentMode })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cash">Cash</option>
                    <option value="Credit/Debit Card">Credit/Debit Card</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Transaction Ref</label>
                  <input
                    type="text"
                    value={payForm.transactionRef}
                    onChange={(e) => setPayForm({ ...payForm, transactionRef: e.target.value })}
                    placeholder="UTR / Ref ID"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Remarks</label>
                <input
                  type="text"
                  value={payForm.remarks}
                  onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPayModalInv(null)} className="px-3.5 py-2 border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-[#1B4332] text-white rounded-lg">
                  {saving ? 'Recording...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Direct Invoice Modal */}
      {directModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Create Direct Invoice</h3>
              <button
                type="button"
                onClick={() => {
                  setDirectModal(false);
                  onClearDirectModalInitial?.();
                }}
              >
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleDirectCreate} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Customer *</label>
                <select
                  required
                  value={directForm.customerId}
                  onChange={(e) => setDirectForm({ ...directForm, customerId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="">-- Select Customer --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.mobile})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tour Start</label>
                  <input
                    type="date"
                    value={directForm.startDate}
                    onChange={(e) => setDirectForm({ ...directForm, startDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tour End</label>
                  <input
                    type="date"
                    value={directForm.endDate}
                    onChange={(e) => setDirectForm({ ...directForm, endDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Package / Service Description *</label>
                <input
                  required
                  type="text"
                  value={directForm.serviceName}
                  onChange={(e) => setDirectForm({ ...directForm, serviceName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Package Amount (₹) *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={directForm.amount}
                    onChange={(e) => setDirectForm({ ...directForm, amount: Number(e.target.value || 0) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Advance Received (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={directForm.advance}
                    onChange={(e) => setDirectForm({ ...directForm, advance: Number(e.target.value || 0) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={directForm.notes}
                  onChange={(e) => setDirectForm({ ...directForm, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setDirectModal(false);
                    onClearDirectModalInitial?.();
                  }}
                  className="px-3.5 py-2 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-[#1B4332] text-white rounded-lg">
                  {saving ? 'Generating...' : 'Generate Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PdfPreviewModal
        open={Boolean(previewInv)}
        onClose={() => setPreviewInv(null)}
        title={`Invoice · ${previewInv?.invoiceNumber || ''}`}
        filename={`${previewInv?.invoiceNumber || 'Invoice'}.pdf`}
        pdfDoc={previewPdfDoc}
        whatsappNumber={previewInv?.customerSnapshot.whatsapp || previewInv?.customerSnapshot.mobile}
        whatsappMessage={`Hello ${previewInv?.customerSnapshot.name || ''},\n\nGreetings from ${company.agencyName}!\n\nPlease find attached your Tadoba Wildlife Safari Tour Invoice (${previewInv?.invoiceNumber || ''}).\nTotal Amount: ${formatINR(previewInv?.pricingSummary.grandTotal)}\nBalance Due: ${formatINR(previewInv?.outstandingBalance)}\n\nThank you!`}
        customerEmail={previewInv?.customerSnapshot.email}
        emailSubject={`Invoice ${previewInv?.invoiceNumber || ''} — ${company.agencyName}`}
      />
    </div>
  );
}
