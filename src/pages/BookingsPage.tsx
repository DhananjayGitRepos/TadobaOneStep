import { useMemo, useState } from 'react';
import { History, MessageCircle, Pencil, Plus, Search, X } from 'lucide-react';
import { saveBooking, updateBookingStatusOnly } from '../lib/firestoreService.ts';
import {
  addDaysIso,
  buildWhatsAppUrl,
  formatINR,
  formatReadableDate,
  formatTimestamp,
  generateSafeId,
  todayIso,
} from '../lib/formatters.ts';
import type {
  AppUser,
  Booking,
  BookingHistory,
  BookingStatus,
  CompanySettings,
  Customer,
  Quotation,
  SafariShift,
} from '../types/domain.ts';

interface BookingsPageProps {
  bookings: Booking[];
  bookingHistory: BookingHistory[];
  customers: Customer[];
  quotations: Quotation[];
  company: CompanySettings;
  actor: AppUser;
  onRefresh: () => Promise<void>;
}

const BOOKING_STATUSES: BookingStatus[] = [
  'New Enquiry',
  'Quotation Sent',
  'Confirmation Pending',
  'Confirmed',
  'Partially Paid',
  'Fully Paid',
  'Completed',
  'Cancelled',
];

export function BookingsPage({
  bookings,
  bookingHistory,
  customers,
  quotations,
  company,
  actor,
  onRefresh,
}: BookingsPageProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [editBooking, setEditBooking] = useState<Booking | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [historyBooking, setHistoryBooking] = useState<Booking | null>(null);
  const [saving, setSaving] = useState(false);

  const [newForm, setNewForm] = useState({
    customerId: '',
    quotationId: '',
    tourStartDate: addDaysIso(todayIso(), 10),
    tourEndDate: addDaysIso(todayIso(), 12),
    adults: 2,
    children: 0,
    safariDate: addDaysIso(todayIso(), 11),
    safariZone: 'Moharli Gate (Core)',
    safariShift: 'Morning' as SafariShift,
    gypsyCount: 1,
    resortName: 'Tadoba Tiger Valley Resort',
    roomCategory: 'Deluxe Room' as const,
    roomsCount: 1,
    totalAmount: 24000,
    advanceAmount: 12000,
    status: 'Confirmed' as BookingStatus,
    remarks: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        b.bookingCode.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        (b.invoiceNumber || '').toLowerCase().includes(q) ||
        b.tourStartDate.includes(q) ||
        b.safariEntries.some((s) => s.zoneName.toLowerCase().includes(q) || s.safariDate.includes(q)) ||
        b.accommodationEntries.some((a) => a.resortName.toLowerCase().includes(q))
      );
    });
  }, [bookings, search, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cust = customers.find((c) => c.id === newForm.customerId);
    if (!cust) return;
    setSaving(true);
    try {
      await saveBooking(
        {
          customerId: cust.id,
          customerName: cust.name,
          customerEmail: cust.email,
          customerMobile: cust.mobile,
          customerWhatsapp: cust.whatsapp || cust.mobile,
          quotationId: newForm.quotationId,
          quotationNumber:
            quotations.find((q) => q.id === newForm.quotationId)?.quotationNumber || '',
          invoiceId: '',
          invoiceNumber: '',
          tourStartDate: newForm.tourStartDate,
          tourEndDate: newForm.tourEndDate,
          adults: newForm.adults,
          children: newForm.children,
          totalGuests: newForm.adults + newForm.children,
          safariEntries: [
            {
              id: generateSafeId('bs'),
              safariDate: newForm.safariDate,
              shift: newForm.safariShift,
              zoneName: newForm.safariZone,
              gypsyCount: newForm.gypsyCount,
              personsCount: newForm.adults + newForm.children,
              gypsyRate: 0,
              permitCharges: 0,
              guideCharges: 0,
              additionalCharges: 0,
              defaultUnitPrice: 0,
              appliedUnitPrice: 0,
              rateSource: 'custom',
              isCustomRate: false,
              totalAmount: 0,
            },
          ],
          accommodationEntries: [
            {
              id: generateSafeId('ba'),
              resortName: newForm.resortName,
              resortLocation: '',
              roomCategory: newForm.roomCategory,
              unitType: 'Room',
              checkInDate: newForm.tourStartDate,
              checkOutDate: newForm.tourEndDate,
              nights: 2,
              roomsCount: newForm.roomsCount,
              villasCount: 0,
              guestsPerRoom: 2,
              mealPlan: 'AP',
              defaultRatePerNight: 0,
              ratePerNight: 0,
              extraAdultCount: 0,
              extraAdultCharge: 0,
              extraChildCount: 0,
              extraChildCharge: 0,
              extraBedCount: 0,
              extraBedCharge: 0,
              additionalMealCharges: 0,
              rateSource: 'custom',
              isCustomRate: false,
              totalAmount: 0,
            },
          ],
          totalAmount: newForm.totalAmount,
          advanceAmount: newForm.advanceAmount,
          balanceAmount: Math.max(0, newForm.totalAmount - newForm.advanceAmount),
          status: newForm.status,
          remarks: newForm.remarks,
        },
        company,
        actor,
      );
      await onRefresh();
      setCreateOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editBooking) return;
    setSaving(true);
    try {
      const original = bookings.find((b) => b.id === editBooking.id);
      await saveBooking(
        {
          ...editBooking,
          balanceAmount: Math.max(0, editBooking.totalAmount - editBooking.advanceAmount),
          previousStatus: original?.status,
        },
        company,
        actor,
      );
      await onRefresh();
      setEditBooking(null);
    } finally {
      setSaving(false);
    }
  };

  const openWhatsAppConfirmation = (b: Booking) => {
    const safaris = b.safariEntries
      .map((s) => `- ${formatReadableDate(s.safariDate)} | ${s.zoneName} (${s.shift})`)
      .join('\n');
    const resorts = b.accommodationEntries
      .map((a) => `- ${a.resortName} (${a.roomCategory})`)
      .join('\n');
    const msg = `Hello ${b.customerName},\n\nGreetings from ${company.agencyName}!\n\nYour Tadoba Wildlife Safari Booking (${b.bookingCode}) is ${b.status}.\nTour Dates: ${formatReadableDate(b.tourStartDate)} to ${formatReadableDate(b.tourEndDate)}\nGuests: ${b.totalGuests}\n\n${safaris ? `Safaris:\n${safaris}\n\n` : ''}${resorts ? `Resort:\n${resorts}\n\n` : ''}Balance Amount: ${formatINR(b.balanceAmount)}\n\nWarm Regards,\n${company.agencyName}`;
    const url = buildWhatsAppUrl(b.customerWhatsapp || b.customerMobile, msg);
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const selectedHistory = useMemo(() => {
    if (!historyBooking) return [];
    return bookingHistory.filter((h) => h.bookingId === historyBooking.id);
  }, [historyBooking, bookingHistory]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Booking Register</h1>
          <p className="text-xs text-slate-500">
            Confirmed bookings automatically schedule 3-day pre-tour welcome emails and track status transitions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
        >
          <Plus className="w-3.5 h-3.5" />
          New Booking Entry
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
              placeholder="Search booking ID, customer, zone, resort, or safari date..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Booking Statuses</option>
            {BOOKING_STATUSES.map((s) => (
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
                  <th className="py-2.5 px-4 font-medium">Booking ID</th>
                  <th className="py-2.5 px-4 font-medium">Customer</th>
                  <th className="py-2.5 px-4 font-medium">Tour Dates &amp; Guests</th>
                  <th className="py-2.5 px-4 font-medium">Safari &amp; Resort Summary</th>
                  <th className="py-2.5 px-4 font-medium text-right">Total / Bal</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900">{b.bookingCode}</div>
                      {b.invoiceNumber && (
                        <div className="text-[11px] font-mono text-slate-500">{b.invoiceNumber}</div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{b.customerName}</div>
                      <div className="text-[11px] text-slate-500">
                        {b.customerEmail || 'Missing email'} · {b.customerMobile}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums">
                      <div>
                        {formatReadableDate(b.tourStartDate)} – {formatReadableDate(b.tourEndDate)}
                      </div>
                      <div className="text-[11px] text-slate-500">{b.totalGuests} Guests</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      <div>
                        {b.safariEntries.length > 0
                          ? `${b.safariEntries.length} Safari (${b.safariEntries.map((s) => s.zoneName).join(', ')})`
                          : 'No safaris'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {b.accommodationEntries.length > 0
                          ? b.accommodationEntries.map((a) => `${a.resortName} (${a.roomCategory})`).join(', ')
                          : 'No resort stay'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <div className="font-semibold text-slate-900">{formatINR(b.totalAmount)}</div>
                      <div className="text-[11px] text-[#D97706]">Bal {formatINR(b.balanceAmount)}</div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={b.status}
                        onChange={(e) => {
                          void updateBookingStatusOnly(
                            b,
                            e.target.value as BookingStatus,
                            `Status changed to ${e.target.value}`,
                            company,
                            actor,
                          ).then(onRefresh);
                        }}
                        className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                      >
                        {BOOKING_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openWhatsAppConfirmation(b)}
                          title="Send Booking Confirmation on WhatsApp"
                          className="p-1.5 text-[#16A34A] hover:bg-green-50 rounded"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditBooking(b)}
                          title="Edit Booking & Tour Dates"
                          className="p-1.5 text-slate-700 hover:bg-slate-100 rounded"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryBooking(b)}
                          title="Status Audit History"
                          className="p-1.5 text-slate-700 hover:bg-slate-100 rounded"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-12 text-center text-xs text-slate-500">
            No bookings match your search criteria.
          </div>
        )}
      </div>

      {/* Create Booking Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Register New Tour Booking</h3>
              <button type="button" onClick={() => setCreateOpen(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Customer *</label>
                  <select
                    required
                    value={newForm.customerId}
                    onChange={(e) => setNewForm({ ...newForm, customerId: e.target.value })}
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
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tour Start Date</label>
                  <input
                    type="date"
                    value={newForm.tourStartDate}
                    onChange={(e) => setNewForm({ ...newForm, tourStartDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tour End Date</label>
                  <input
                    type="date"
                    value={newForm.tourEndDate}
                    onChange={(e) => setNewForm({ ...newForm, tourEndDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Adults</label>
                  <input
                    type="number"
                    min={1}
                    value={newForm.adults}
                    onChange={(e) => setNewForm({ ...newForm, adults: Number(e.target.value || 1) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Children</label>
                  <input
                    type="number"
                    min={0}
                    value={newForm.children}
                    onChange={(e) => setNewForm({ ...newForm, children: Number(e.target.value || 0) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Safari Zone</label>
                  <input
                    type="text"
                    value={newForm.safariZone}
                    onChange={(e) => setNewForm({ ...newForm, safariZone: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Safari Date &amp; Shift</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="date"
                      value={newForm.safariDate}
                      onChange={(e) => setNewForm({ ...newForm, safariDate: e.target.value })}
                      className="px-2 py-2 border border-slate-300 rounded-lg"
                    />
                    <select
                      value={newForm.safariShift}
                      onChange={(e) => setNewForm({ ...newForm, safariShift: e.target.value as SafariShift })}
                      className="px-2 py-2 border border-slate-300 rounded-lg"
                    >
                      <option value="Morning">Morning</option>
                      <option value="Evening">Evening</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Resort Name</label>
                  <input
                    type="text"
                    value={newForm.resortName}
                    onChange={(e) => setNewForm({ ...newForm, resortName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Booking Status</label>
                  <select
                    value={newForm.status}
                    onChange={(e) => setNewForm({ ...newForm, status: e.target.value as BookingStatus })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    {BOOKING_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Total Amount (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={newForm.totalAmount}
                    onChange={(e) => setNewForm({ ...newForm, totalAmount: Number(e.target.value || 0) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Advance Paid (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={newForm.advanceAmount}
                    onChange={(e) => setNewForm({ ...newForm, advanceAmount: Number(e.target.value || 0) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreateOpen(false)} className="px-3.5 py-2 border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-[#1B4332] text-white rounded-lg">
                  {saving ? 'Saving...' : 'Create Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Booking Modal */}
      {editBooking && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Edit Booking · {editBooking.bookingCode}</h3>
              <button type="button" onClick={() => setEditBooking(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tour Start Date</label>
                  <input
                    type="date"
                    value={editBooking.tourStartDate}
                    onChange={(e) => setEditBooking({ ...editBooking, tourStartDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tour End Date</label>
                  <input
                    type="date"
                    value={editBooking.tourEndDate}
                    onChange={(e) => setEditBooking({ ...editBooking, tourEndDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Guest Email (for Reminders)</label>
                  <input
                    type="email"
                    value={editBooking.customerEmail}
                    onChange={(e) => setEditBooking({ ...editBooking, customerEmail: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Booking Status</label>
                  <select
                    value={editBooking.status}
                    onChange={(e) => setEditBooking({ ...editBooking, status: e.target.value as BookingStatus })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    {BOOKING_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Total Amount (₹)</label>
                  <input
                    type="number"
                    value={editBooking.totalAmount}
                    onChange={(e) => setEditBooking({ ...editBooking, totalAmount: Number(e.target.value || 0) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Advance Paid (₹)</label>
                  <input
                    type="number"
                    value={editBooking.advanceAmount}
                    onChange={(e) => setEditBooking({ ...editBooking, advanceAmount: Number(e.target.value || 0) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Remarks</label>
                  <textarea
                    rows={2}
                    value={editBooking.remarks}
                    onChange={(e) => setEditBooking({ ...editBooking, remarks: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditBooking(null)} className="px-3.5 py-2 border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-[#1B4332] text-white rounded-lg">
                  {saving ? 'Updating...' : 'Save Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* History Drawer */}
      {historyBooking && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end">
          <div className="bg-white w-full max-w-md h-full overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Booking History · {historyBooking.bookingCode}</h3>
                <p className="text-xs text-slate-500">{historyBooking.customerName}</p>
              </div>
              <button type="button" onClick={() => setHistoryBooking(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {selectedHistory.map((h) => (
                <div key={h.id} className="py-3">
                  <div className="font-medium text-slate-900">
                    {h.previousStatus} → {h.newStatus}
                  </div>
                  <div className="text-slate-600 mt-0.5">{h.note}</div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {h.changedByName} · {formatTimestamp(h.changedAt)}
                  </div>
                </div>
              ))}
              {selectedHistory.length === 0 && (
                <div className="py-6 text-slate-500 text-center">No status transitions recorded.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
