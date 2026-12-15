import { useMemo, useState } from 'react';
import { Eye, Pencil, Plus, Search, X } from 'lucide-react';
import { saveCustomer } from '../lib/firestoreService.ts';
import { formatINR, formatReadableDate, todayIso } from '../lib/formatters.ts';
import type { AppUser, Booking, Customer, Invoice, Payment, Quotation } from '../types/domain.ts';

interface CustomersPageProps {
  customers: Customer[];
  quotations: Quotation[];
  invoices: Invoice[];
  bookings: Booking[];
  payments: Payment[];
  actor: AppUser;
  onRefresh: () => Promise<void>;
}

const EMPTY_FORM = {
  id: '',
  customerCode: '',
  name: '',
  mobile: '',
  whatsapp: '',
  email: '',
  address: '',
  city: '',
  state: 'Maharashtra',
  country: 'India',
  gstNumber: '',
  remarks: '',
  registrationDate: todayIso(),
};

export function CustomersPage({
  customers,
  quotations,
  invoices,
  bookings,
  payments,
  actor,
  onRefresh,
}: CustomersPageProps) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.customerCode.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q),
    );
  }, [customers, search]);

  const openNew = () => {
    setForm({ ...EMPTY_FORM, registrationDate: todayIso() });
    setErrorMsg('');
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setForm({
      id: c.id,
      customerCode: c.customerCode,
      name: c.name,
      mobile: c.mobile,
      whatsapp: c.whatsapp,
      email: c.email,
      address: c.address,
      city: c.city,
      state: c.state,
      country: c.country,
      gstNumber: c.gstNumber,
      remarks: c.remarks,
      registrationDate: c.registrationDate,
    });
    setErrorMsg('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.mobile.trim()) {
      setErrorMsg('Customer name and mobile number are required.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await saveCustomer(form, actor);
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  };

  const customerHistory = useMemo(() => {
    if (!selectedCustomer) return null;
    const cid = selectedCustomer.id;
    return {
      quotations: quotations.filter((q) => q.customerId === cid),
      invoices: invoices.filter((i) => i.customerId === cid),
      bookings: bookings.filter((b) => b.customerId === cid),
      payments: payments.filter((p) => p.customerId === cid),
    };
  }, [selectedCustomer, quotations, invoices, bookings, payments]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Customer Directory</h1>
          <p className="text-xs text-slate-500">
            Manage guest contacts, GST numbers, and view full quotation, booking, and payment histories.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326] transition-colors whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Customer
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, mobile, email, city, or ID..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#1B4332]"
            />
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            Showing {filtered.length} of {customers.length} customers
          </div>
        </div>

        {filtered.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Customer ID</th>
                  <th className="py-2.5 px-4 font-medium">Customer Name</th>
                  <th className="py-2.5 px-4 font-medium">Mobile / WhatsApp</th>
                  <th className="py-2.5 px-4 font-medium">Email</th>
                  <th className="py-2.5 px-4 font-medium">City / State</th>
                  <th className="py-2.5 px-4 font-medium">Registered</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-slate-700">{c.customerCode}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{c.name}</td>
                    <td className="py-3 px-4 font-mono text-slate-700 tabular-nums">
                      {c.mobile}
                      {c.whatsapp && c.whatsapp !== c.mobile ? ` · WA ${c.whatsapp}` : ''}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{c.email || '—'}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {[c.city, c.state].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-500 tabular-nums">
                      {formatReadableDate(c.registrationDate)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedCustomer(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1B4332] hover:bg-[#F2F7F5] rounded-md mr-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Details
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-12 text-center">
            <p className="text-sm text-slate-600 mb-3">No matching customers found.</p>
            <button
              type="button"
              onClick={openNew}
              className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
            >
              Add First Customer
            </button>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {form.id ? `Edit Customer (${form.customerCode})` : 'Register New Customer'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {errorMsg}
                </div>
              )}
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Customer Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mobile Number *
                  </label>
                  <input
                    required
                    type="text"
                    value={form.mobile}
                    onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    WhatsApp Number
                  </label>
                  <input
                    type="text"
                    value={form.whatsapp}
                    onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                    placeholder="Defaults to mobile number"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Full Address
                  </label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                  <input
                    type="text"
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
                  <input
                    type="text"
                    value={form.country}
                    onChange={(e) => setForm({ ...form, country: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    GST Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={form.gstNumber}
                    onChange={(e) => setForm({ ...form, gstNumber: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Registration Date
                  </label>
                  <input
                    type="date"
                    value={form.registrationDate}
                    onChange={(e) => setForm({ ...form, registrationDate: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Customer Remarks
                  </label>
                  <textarea
                    rows={2}
                    value={form.remarks}
                    onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer 360 Details Drawer */}
      {selectedCustomer && customerHistory && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto border-l border-slate-200 p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs font-mono text-[#7C5836]">{selectedCustomer.customerCode}</div>
                <h2 className="text-lg font-semibold text-slate-900">{selectedCustomer.name}</h2>
                <div className="text-xs text-slate-500 mt-1">
                  {selectedCustomer.mobile} <span aria-hidden="true">·</span>{' '}
                  {selectedCustomer.email || 'No email'} <span aria-hidden="true">·</span>{' '}
                  {[selectedCustomer.city, selectedCustomer.state].filter(Boolean).join(', ')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-slate-200">
                <div className="text-slate-500">Quotations</div>
                <div className="text-lg font-semibold text-slate-900 tabular-nums">
                  {customerHistory.quotations.length}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200">
                <div className="text-slate-500">Bookings</div>
                <div className="text-lg font-semibold text-slate-900 tabular-nums">
                  {customerHistory.bookings.length}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200">
                <div className="text-slate-500">Invoices</div>
                <div className="text-lg font-semibold text-slate-900 tabular-nums">
                  {customerHistory.invoices.length}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200">
                <div className="text-slate-500">Total Paid</div>
                <div className="text-lg font-semibold text-[#16A34A] tabular-nums">
                  {formatINR(
                    customerHistory.payments
                      .filter((p) => !p.isRefund)
                      .reduce((s, p) => s + p.amount, 0),
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wider mb-2">
                  Quotation History
                </h3>
                {customerHistory.quotations.length > 0 ? (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                    {customerHistory.quotations.map((q) => (
                      <div key={q.id} className="p-3 flex items-center justify-between">
                        <div>
                          <span className="font-mono font-medium text-slate-900">{q.quotationNumber}</span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-slate-600">{q.status}</span>
                        </div>
                        <div className="font-mono tabular-nums font-medium text-slate-900">
                          {formatINR(q.pricingSummary.grandTotal)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No quotations created yet.</p>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wider mb-2">
                  Booking History
                </h3>
                {customerHistory.bookings.length > 0 ? (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                    {customerHistory.bookings.map((b) => (
                      <div key={b.id} className="p-3 flex items-center justify-between">
                        <div>
                          <span className="font-mono font-medium text-slate-900">{b.bookingCode}</span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-slate-600">
                            {formatReadableDate(b.tourStartDate)} ({b.status})
                          </span>
                        </div>
                        <div className="font-mono tabular-nums font-medium text-slate-900">
                          {formatINR(b.totalAmount)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No bookings recorded yet.</p>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wider mb-2">
                  Invoices &amp; Payments
                </h3>
                {customerHistory.invoices.length > 0 ? (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                    {customerHistory.invoices.map((inv) => (
                      <div key={inv.id} className="p-3 flex items-center justify-between">
                        <div>
                          <span className="font-mono font-medium text-slate-900">{inv.invoiceNumber}</span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-slate-600">{inv.paymentStatus}</span>
                        </div>
                        <div className="font-mono tabular-nums text-slate-900">
                          Paid {formatINR(inv.totalPaid)} / Bal {formatINR(inv.outstandingBalance)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No invoices generated yet.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
