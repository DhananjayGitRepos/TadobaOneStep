import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarCheck2,
  Copy,
  FileText,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { PdfPreviewModal } from '../components/PdfPreviewModal.tsx';
import {
  convertQuotationToInvoice,
  deleteQuotationDraft,
  saveBooking,
  updateQuotationStatus,
} from '../lib/firestoreService.ts';
import { formatINR, formatReadableDate, todayIso } from '../lib/formatters.ts';
import { arePdfAssetsReady, ensurePdfAssetsReady, generateQuotationPdf } from '../lib/pdfGenerator.ts';
import type {
  AppUser,
  CompanySettings,
  Quotation,
  QuotationStatus,
} from '../types/domain.ts';

interface QuotationsListProps {
  quotations: Quotation[];
  company: CompanySettings;
  actor: AppUser;
  onEditQuotation: (q: Quotation) => void;
  onCreateNew: () => void;
  onRefresh: () => Promise<void>;
  onGoToInvoices: () => void;
  onGoToBookings: () => void;
}

const STATUSES: QuotationStatus[] = [
  'Draft',
  'Sent',
  'Pending',
  'Accepted',
  'Rejected',
  'Expired',
  'Converted to Invoice',
];

export function QuotationsListPage({
  quotations,
  company,
  actor,
  onEditQuotation,
  onCreateNew,
  onRefresh,
  onGoToInvoices,
  onGoToBookings,
}: QuotationsListProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [previewQuote, setPreviewQuote] = useState<Quotation | null>(null);
  const [pdfAssetsReady, setPdfAssetsReady] = useState(arePdfAssetsReady);
  useEffect(() => {
    if (!pdfAssetsReady) {
      void ensurePdfAssetsReady().then(() => setPdfAssetsReady(true));
    }
  }, [pdfAssetsReady]);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return quotations.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.quotationNumber.toLowerCase().includes(q) ||
        item.customerSnapshot.name.toLowerCase().includes(q) ||
        item.customerSnapshot.mobile.toLowerCase().includes(q) ||
        item.tourDetails.startDate.includes(q)
      );
    });
  }, [quotations, search, statusFilter]);

  const handleDuplicate = (q: Quotation) => {
    const cloned: Quotation = {
      ...q,
      id: '',
      quotationNumber: '',
      status: 'Draft',
      quotationDate: todayIso(),
      convertedInvoiceId: '',
      convertedInvoiceNumber: '',
    };
    onEditQuotation(cloned);
  };

  const handleConvert = async (q: Quotation) => {
    setBusyId(q.id);
    setNotice('');
    try {
      const inv = await convertQuotationToInvoice(q, actor);
      await onRefresh();
      setNotice(`Converted ${q.quotationNumber} into Invoice ${inv.invoiceNumber}.`);
    } finally {
      setBusyId('');
    }
  };

  const handleConfirmBooking = async (q: Quotation) => {
    setBusyId(q.id);
    setNotice('');
    try {
      const booking = await saveBooking(
        {
          customerId: q.customerId,
          customerName: q.customerSnapshot.name,
          customerEmail: q.customerSnapshot.email || '',
          customerMobile: q.customerSnapshot.mobile || '',
          customerWhatsapp: q.customerSnapshot.whatsapp || q.customerSnapshot.mobile || '',
          quotationId: q.id,
          quotationNumber: q.quotationNumber,
          invoiceId: q.convertedInvoiceId || '',
          invoiceNumber: q.convertedInvoiceNumber || '',
          tourStartDate: q.tourDetails.startDate,
          tourEndDate: q.tourDetails.endDate,
          adults: q.tourDetails.adults,
          children: q.tourDetails.children,
          totalGuests: q.tourDetails.totalPersons,
          safariEntries: q.safariItems,
          accommodationEntries: q.accommodationItems,
          totalAmount: q.pricingSummary.grandTotal,
          advanceAmount: q.pricingSummary.advancePayment,
          balanceAmount: q.pricingSummary.balanceAmount,
          status: 'Confirmed',
          remarks: q.tourDetails.remarks || `Confirmed from ${q.quotationNumber}`,
        },
        company,
        actor,
      );
      if (q.status !== 'Converted to Invoice' && q.status !== 'Accepted') {
        await updateQuotationStatus(q.id, q.quotationNumber, 'Accepted', actor);
      }
      await onRefresh();
      setNotice(`Confirmed Booking ${booking.bookingCode} & scheduled 3-day welcome reminder.`);
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (q: Quotation) => {
    setBusyId(q.id);
    try {
      await deleteQuotationDraft(q.id, q.quotationNumber, actor);
      await onRefresh();
    } finally {
      setBusyId('');
    }
  };

  const previewPdfDoc = useMemo(() => {
    if (!previewQuote) return null;
    void pdfAssetsReady;
    return generateQuotationPdf(previewQuote, company);
  }, [previewQuote, company, pdfAssetsReady]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">All Quotations</h1>
          <p className="text-xs text-slate-500">
            Track quotation approvals, generate branded A4 PDFs, share via WhatsApp, and convert to invoices.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326] whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New Quotation
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-lg border border-[#1B4332]/30 bg-[#F2F7F5] text-xs text-[#1B4332] flex flex-wrap items-center justify-between gap-2">
          <span>{notice}</span>
          <div className="flex gap-3 font-semibold underline">
            <button type="button" onClick={onGoToInvoices}>
              Go to Invoices
            </button>
            <button type="button" onClick={onGoToBookings}>
              Go to Bookings
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search quotation no., customer name, mobile, or date..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Statuses</option>
            {STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        {filtered.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Quotation No.</th>
                  <th className="py-2.5 px-4 font-medium">Customer</th>
                  <th className="py-2.5 px-4 font-medium">Tour Dates</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Grand Total</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((q) => {
                  const locked = q.status === 'Converted to Invoice';
                  return (
                    <tr key={q.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900">{q.quotationNumber}</div>
                        <div className="text-[11px] text-slate-500">{formatReadableDate(q.quotationDate)}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{q.customerSnapshot.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{q.customerSnapshot.mobile}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 tabular-nums">
                        {formatReadableDate(q.tourDetails.startDate)} – {formatReadableDate(q.tourDetails.endDate)}
                        <div className="text-[11px] text-slate-500">
                          {q.safariItems.length} Safari(s) · {q.accommodationItems.length} Stay(s)
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          disabled={locked || busyId === q.id}
                          value={q.status}
                          onChange={(e) => {
                            void updateQuotationStatus(
                              q.id,
                              q.quotationNumber,
                              e.target.value as QuotationStatus,
                              actor,
                            ).then(onRefresh);
                          }}
                          className="px-2 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-100"
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        {q.convertedInvoiceNumber && (
                          <div className="text-[11px] font-mono text-[#1B4332] mt-0.5">
                            → {q.convertedInvoiceNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatINR(q.pricingSummary.grandTotal)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewQuote(q)}
                            title="Preview / Download / WhatsApp PDF"
                            className="p-1.5 text-[#1B4332] hover:bg-[#F2F7F5] rounded"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          {(!locked || actor.role === 'admin') && (
                            <button
                              type="button"
                              onClick={() => onEditQuotation(q)}
                              title="Edit Quotation"
                              className="p-1.5 text-slate-700 hover:bg-slate-100 rounded"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDuplicate(q)}
                            title="Duplicate Quotation"
                            className="p-1.5 text-slate-700 hover:bg-slate-100 rounded"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {!locked && (
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              onClick={() => void handleConvert(q)}
                              title="Convert to Invoice"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#1B4332] text-white rounded hover:bg-[#143326]"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              Invoice
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === q.id}
                            onClick={() => void handleConfirmBooking(q)}
                            title="Create Confirmed Booking"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-[#7C5836] text-[#7C5836] rounded hover:bg-[#F4EDE4]"
                          >
                            <CalendarCheck2 className="w-3 h-3" />
                            Book
                          </button>
                          {(q.status === 'Draft' || actor.role === 'admin') && !locked && (
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              onClick={() => void handleDelete(q)}
                              title="Delete Draft"
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-12 text-center text-xs text-slate-500">
            No quotations match the current filter.
          </div>
        )}
      </div>

      <PdfPreviewModal
        open={Boolean(previewQuote)}
        onClose={() => setPreviewQuote(null)}
        title={`Quotation · ${previewQuote?.quotationNumber || ''}`}
        filename={`${previewQuote?.quotationNumber || 'Quotation'}.pdf`}
        pdfDoc={previewPdfDoc}
        whatsappNumber={previewQuote?.customerSnapshot.whatsapp || previewQuote?.customerSnapshot.mobile}
        whatsappMessage={`Hello ${previewQuote?.customerSnapshot.name || ''},\n\nGreetings from ${company.agencyName}!\n\nPlease find attached your Tadoba Wildlife Safari Tour Quotation (${previewQuote?.quotationNumber || ''}).\n\nFor any queries or booking confirmation, please contact us.\n\nThank you!`}
        customerEmail={previewQuote?.customerSnapshot.email}
        emailSubject={`Tadoba Wildlife Safari Quotation ${previewQuote?.quotationNumber || ''} — ${company.agencyName}`}
      />
    </div>
  );
}
