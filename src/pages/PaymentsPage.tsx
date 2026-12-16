import { useEffect, useMemo, useState } from 'react';
import { FileText, Plus, Search, X } from 'lucide-react';
import { PdfPreviewModal } from '../components/PdfPreviewModal.tsx';
import { recordInvoicePayment } from '../lib/firestoreService.ts';
import { formatINR, formatReadableDate, todayIso } from '../lib/formatters.ts';
import { arePdfAssetsReady, ensurePdfAssetsReady, generatePaymentReceiptPdf } from '../lib/pdfGenerator.ts';
import type { AppUser, CompanySettings, Invoice, Payment, PaymentMode } from '../types/domain.ts';

interface PaymentsPageProps {
  payments: Payment[];
  invoices: Invoice[];
  company: CompanySettings;
  actor: AppUser;
  onRefresh: () => Promise<void>;
}

export function PaymentsPage({
  payments,
  invoices,
  company,
  actor,
  onRefresh,
}: PaymentsPageProps) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState(0);
  const [paymentDate, setPaymentDate] = useState(todayIso());
  const [mode, setMode] = useState<PaymentMode>('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [remarks, setRemarks] = useState('');
  const [isRefund, setIsRefund] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewPayment, setPreviewPayment] = useState<Payment | null>(null);
  const [pdfAssetsReady, setPdfAssetsReady] = useState(() => arePdfAssetsReady());

  useEffect(() => {
    if (!pdfAssetsReady) {
      void ensurePdfAssetsReady().then(() => setPdfAssetsReady(true));
    }
  }, [pdfAssetsReady]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter(
      (p) =>
        p.receiptNumber.toLowerCase().includes(q) ||
        p.invoiceNumber.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q) ||
        (p.transactionRef || '').toLowerCase().includes(q),
    );
  }, [payments, search]);

  const totals = useMemo(() => {
    const received = payments.filter((p) => !p.isRefund).reduce((s, p) => s + p.amount, 0);
    const refunded = payments.filter((p) => p.isRefund).reduce((s, p) => s + p.amount, 0);
    const outstanding = invoices.reduce((s, inv) => s + Number(inv.outstandingBalance || 0), 0);
    return { received, refunded, outstanding };
  }, [payments, invoices]);

  const selectedInvoice = useMemo(
    () => invoices.find((i) => i.id === invoiceId),
    [invoices, invoiceId],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice || amount <= 0) return;
    setSaving(true);
    try {
      await recordInvoicePayment(
        {
          invoice: selectedInvoice,
          paymentDate,
          amount,
          mode,
          transactionRef,
          remarks,
          isRefund,
        },
        actor,
      );
      await onRefresh();
      setModalOpen(false);
      setTransactionRef('');
      setRemarks('');
    } finally {
      setSaving(false);
    }
  };

  const previewPdfDoc = useMemo(() => {
    if (!previewPayment) return null;
    void pdfAssetsReady;
    const inv = invoices.find((i) => i.id === previewPayment.invoiceId);
    return generatePaymentReceiptPdf(previewPayment, inv, company);
  }, [previewPayment, invoices, company, pdfAssetsReady]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Payment Management</h1>
          <p className="text-xs text-slate-500">
            Record multiple payments or refunds against invoices and issue instant PDF payment receipts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            const firstOpen = invoices.find((i) => i.outstandingBalance > 0) || invoices[0];
            setInvoiceId(firstOpen?.id || '');
            setAmount(firstOpen?.outstandingBalance || 0);
            setIsRefund(false);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
        >
          <Plus className="w-3.5 h-3.5" />
          Record Payment
        </button>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Collected</div>
          <div className="text-xl font-semibold text-[#16A34A] font-mono tabular-nums mt-1">
            {formatINR(totals.received)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Refunds</div>
          <div className="text-xl font-semibold text-slate-700 font-mono tabular-nums mt-1">
            {formatINR(totals.refunded)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Outstanding Receivables</div>
          <div className="text-xl font-semibold text-[#D97706] font-mono tabular-nums mt-1">
            {formatINR(totals.outstanding)}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search receipt no., invoice no., customer, or transaction ref..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        {filtered.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Receipt No.</th>
                  <th className="py-2.5 px-4 font-medium">Invoice</th>
                  <th className="py-2.5 px-4 font-medium">Customer</th>
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-4 font-medium">Mode / Ref</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium text-right">Receipt PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">{p.receiptNumber}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">{p.invoiceNumber}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{p.customerName}</td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums">{formatReadableDate(p.paymentDate)}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {p.mode}
                      {p.transactionRef ? ` · ${p.transactionRef}` : ''}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        p.isRefund ? 'text-[#DC2626]' : 'text-[#16A34A]'
                      }`}
                    >
                      {p.isRefund ? `- ${formatINR(p.amount)}` : formatINR(p.amount)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setPreviewPayment(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1B4332] hover:bg-[#F2F7F5] rounded"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Receipt
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-12 text-center text-xs text-slate-500">
            No payment transactions logged yet.
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Record Invoice Payment</h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Invoice *</label>
                <select
                  required
                  value={invoiceId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setInvoiceId(id);
                    const inv = invoices.find((i) => i.id === id);
                    if (inv) setAmount(inv.outstandingBalance);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="">-- Select Invoice --</option>
                  {invoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — {inv.customerSnapshot.name} (Bal: {formatINR(inv.outstandingBalance)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Amount (₹) *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value || 0))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Payment Date *</label>
                  <input
                    required
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mode</label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as PaymentMode)}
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
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRefund}
                  onChange={(e) => setIsRefund(e.target.checked)}
                />
                <span>Mark as Refund Transaction</span>
              </label>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Remarks</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-3.5 py-2 border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-[#1B4332] text-white rounded-lg">
                  {saving ? 'Saving...' : 'Record Transaction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PdfPreviewModal
        open={Boolean(previewPayment)}
        onClose={() => setPreviewPayment(null)}
        title={`Payment Receipt · ${previewPayment?.receiptNumber || ''}`}
        filename={`${previewPayment?.receiptNumber || 'Receipt'}.pdf`}
        pdfDoc={previewPdfDoc}
        whatsappNumber={
          invoices.find((i) => i.id === previewPayment?.invoiceId)?.customerSnapshot.whatsapp || ''
        }
        whatsappMessage={`Hello ${previewPayment?.customerName || ''},\n\nGreetings from ${company.agencyName}!\n\nThank you for your payment of ${formatINR(previewPayment?.amount)} against Invoice ${previewPayment?.invoiceNumber || ''}. Please find your official Payment Receipt (${previewPayment?.receiptNumber || ''}) attached.\n\nWarm Regards,\n${company.agencyName}`}
        customerEmail={
          invoices.find((i) => i.id === previewPayment?.invoiceId)?.customerSnapshot.email || ''
        }
        emailSubject={`Payment Receipt ${previewPayment?.receiptNumber || ''} — ${company.agencyName}`}
      />
    </div>
  );
}
