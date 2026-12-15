import { useMemo, useState } from 'react';
import { Pencil, Plus, Sparkles, X } from 'lucide-react';
import {
  saveResortRate,
  saveSafariRate,
  saveServiceRate,
  seedTadobaStarterRates,
} from '../lib/firestoreService.ts';
import { formatINR, formatTimestamp } from '../lib/formatters.ts';
import type {
  AppUser,
  MealPlan,
  RateHistory,
  ResortRate,
  ResortRateType,
  RoomCategory,
  SafariRate,
  SafariShift,
  ServiceRate,
} from '../types/domain.ts';

interface RateMasterPageProps {
  safariRates: SafariRate[];
  resortRates: ResortRate[];
  serviceRates: ServiceRate[];
  internalCosts: Record<string, number>;
  rateHistory: RateHistory[];
  actor: AppUser;
  onRefresh: () => Promise<void>;
}

const ROOM_CATEGORIES: RoomCategory[] = [
  'Standard Room',
  'Deluxe Room',
  'Premium Room',
  'Cottage',
  'Villa',
];
const MEAL_PLANS: MealPlan[] = ['EP', 'CP', 'MAP', 'AP'];
const RATE_TYPES: ResortRateType[] = ['Weekday', 'Weekend', 'Seasonal'];

export function RateMasterPage({
  safariRates,
  resortRates,
  serviceRates,
  internalCosts,
  rateHistory,
  actor,
  onRefresh,
}: RateMasterPageProps) {
  const isAdmin = actor.role === 'admin';
  const [tab, setTab] = useState<'safari' | 'resort' | 'service' | 'history'>('safari');
  const [seeding, setSeeding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Modals
  const [safariModal, setSafariModal] = useState<{
    open: boolean;
    data: Omit<SafariRate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      internalCost: number;
      prevPrice?: number;
    };
  } | null>(null);

  const [resortModal, setResortModal] = useState<{
    open: boolean;
    data: Omit<ResortRate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      internalCost: number;
      prevPrice?: number;
    };
  } | null>(null);

  const [serviceModal, setServiceModal] = useState<{
    open: boolean;
    data: Omit<ServiceRate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      internalCost: number;
      prevPrice?: number;
    };
  } | null>(null);

  const isEmptyMaster = useMemo(
    () => safariRates.length === 0 && resortRates.length === 0 && serviceRates.length === 0,
    [safariRates.length, resortRates.length, serviceRates.length],
  );

  const handleSeed = async () => {
    setSeeding(true);
    setErrorMsg('');
    try {
      await seedTadobaStarterRates(actor);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load starter rates.');
    } finally {
      setSeeding(false);
    }
  };

  const openNewSafari = () =>
    setSafariModal({
      open: true,
      data: {
        zoneName: 'Moharli Gate (Core)',
        shift: 'Morning',
        gypsyRate: 3500,
        permitCharges: 3200,
        guideCharges: 800,
        additionalCharges: 500,
        sellingPrice: 8000,
        internalCost: 6200,
        validFrom: '2026-01-01',
        validUntil: '2027-06-30',
        seasonCategory: 'Peak Season',
        remarks: '',
        active: true,
      },
    });

  const openEditSafari = (r: SafariRate) =>
    setSafariModal({
      open: true,
      data: {
        ...r,
        internalCost: internalCosts[r.id] || 0,
        prevPrice: r.sellingPrice,
      },
    });

  const openNewResort = () =>
    setResortModal({
      open: true,
      data: {
        resortName: '',
        resortLocation: 'Moharli Gate',
        roomCategory: 'Deluxe Room',
        mealPlan: 'AP',
        rateType: 'Weekday',
        ratePerNight: 7500,
        sellingPrice: 7500,
        extraAdultCharge: 2200,
        extraChildCharge: 1400,
        extraBedCharge: 1200,
        internalCost: 5800,
        validFrom: '2026-01-01',
        validUntil: '2027-06-30',
        seasonCategory: 'Regular',
        remarks: '',
        active: true,
      },
    });

  const openEditResort = (r: ResortRate) =>
    setResortModal({
      open: true,
      data: {
        ...r,
        internalCost: internalCosts[r.id] || 0,
        prevPrice: r.sellingPrice,
      },
    });

  const openNewService = () =>
    setServiceModal({
      open: true,
      data: {
        serviceName: '',
        category: 'Transportation',
        description: '',
        defaultQuantity: 1,
        sellingPrice: 3500,
        internalCost: 2500,
        active: true,
        remarks: '',
      },
    });

  const openEditService = (r: ServiceRate) =>
    setServiceModal({
      open: true,
      data: {
        ...r,
        internalCost: internalCosts[r.id] || 0,
        prevPrice: r.sellingPrice,
      },
    });

  const submitSafari = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!safariModal) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const { internalCost, prevPrice, ...rateFields } = safariModal.data;
      await saveSafariRate(rateFields, internalCost, prevPrice, actor);
      await onRefresh();
      setSafariModal(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save safari rate.');
    } finally {
      setSaving(false);
    }
  };

  const submitResort = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resortModal) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const { internalCost, prevPrice, ...rateFields } = resortModal.data;
      await saveResortRate(
        { ...rateFields, sellingPrice: Number(rateFields.ratePerNight || rateFields.sellingPrice) },
        internalCost,
        prevPrice,
        actor,
      );
      await onRefresh();
      setResortModal(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save resort rate.');
    } finally {
      setSaving(false);
    }
  };

  const submitService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceModal) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const { internalCost, prevPrice, ...rateFields } = serviceModal.data;
      await saveServiceRate(rateFields, internalCost, prevPrice, actor);
      await onRefresh();
      setServiceModal(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save service rate.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Centralized Rate Master</h1>
          <p className="text-xs text-slate-500">
            Standard selling rates are automatically fetched in quotations while preserving historical prices.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && isEmptyMaster && (
            <button
              type="button"
              onClick={() => void handleSeed()}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#7C5836] text-[#7C5836] rounded-lg hover:bg-[#F4EDE4] transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {seeding ? 'Loading...' : 'Load Tadoba Starter Rates'}
            </button>
          )}
          {isAdmin && tab === 'safari' && (
            <button
              type="button"
              onClick={openNewSafari}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Safari Rate
            </button>
          )}
          {isAdmin && tab === 'resort' && (
            <button
              type="button"
              onClick={openNewResort}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Resort Rate
            </button>
          )}
          {isAdmin && tab === 'service' && (
            <button
              type="button"
              onClick={openNewService}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Service Rate
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {errorMsg}
        </div>
      )}

      {/* Segmented Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        {[
          { id: 'safari', label: `Jungle Safari (${safariRates.length})` },
          { id: 'resort', label: `Resort & Villas (${resortRates.length})` },
          { id: 'service', label: `Additional Services (${serviceRates.length})` },
          ...(isAdmin ? [{ id: 'history', label: `Rate History (${rateHistory.length})` }] : []),
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === item.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Safari Table */}
      {tab === 'safari' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Safari Zone</th>
                  <th className="py-2.5 px-4 font-medium">Shift</th>
                  <th className="py-2.5 px-4 font-medium text-right">Gypsy</th>
                  <th className="py-2.5 px-4 font-medium text-right">Permit</th>
                  <th className="py-2.5 px-4 font-medium text-right">Guide</th>
                  <th className="py-2.5 px-4 font-medium text-right">Extra</th>
                  {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Internal Cost</th>}
                  <th className="py-2.5 px-4 font-medium text-right">Selling Price</th>
                  <th className="py-2.5 px-4 font-medium">Season / Validity</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Edit</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {safariRates.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{r.zoneName}</td>
                    <td className="py-3 px-4 text-slate-700">{r.shift}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(r.gypsyRate)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(r.permitCharges)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(r.guideCharges)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(r.additionalCharges)}</td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#7C5836]">
                        {formatINR(internalCosts[r.id] || 0)}
                      </td>
                    )}
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#1B4332]">
                      {formatINR(r.sellingPrice)}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {r.seasonCategory || 'Standard'} <span className="text-slate-300">·</span>{' '}
                      <span className="font-mono text-[11px]">{r.validFrom} – {r.validUntil}</span>
                    </td>
                    <td className="py-3 px-4">
                      <span className={r.active ? 'text-[#16A34A] font-medium' : 'text-slate-400'}>
                        {r.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openEditSafari(r)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-slate-700 hover:bg-slate-100 rounded"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {safariRates.length === 0 && (
                  <tr>
                    <td colSpan={isAdmin ? 11 : 9} className="py-10 text-center text-slate-500">
                      No safari zone rates configured yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Resort Table */}
      {tab === 'resort' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Resort &amp; Location</th>
                  <th className="py-2.5 px-4 font-medium">Room / Villa</th>
                  <th className="py-2.5 px-4 font-medium">Meal · Tier</th>
                  {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Internal Cost</th>}
                  <th className="py-2.5 px-4 font-medium text-right">Rate / Night</th>
                  <th className="py-2.5 px-4 font-medium text-right">Extra Adult / Child / Bed</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Edit</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {resortRates.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{r.resortName}</div>
                      <div className="text-[11px] text-slate-500">{r.resortLocation}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{r.roomCategory}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {r.mealPlan} <span className="text-slate-300">·</span> {r.rateType}
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#7C5836]">
                        {formatINR(internalCosts[r.id] || 0)}
                      </td>
                    )}
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#1B4332]">
                      {formatINR(r.ratePerNight)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatINR(r.extraAdultCharge)} / {formatINR(r.extraChildCharge)} / {formatINR(r.extraBedCharge)}
                    </td>
                    <td className="py-3 px-4">
                      <span className={r.active ? 'text-[#16A34A] font-medium' : 'text-slate-400'}>
                        {r.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openEditResort(r)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-slate-700 hover:bg-slate-100 rounded"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {resortRates.length === 0 && (
                  <tr>
                    <td colSpan={isAdmin ? 8 : 6} className="py-10 text-center text-slate-500">
                      No resort rates configured yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Services Table */}
      {tab === 'service' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Service Name</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium">Description</th>
                  {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Internal Cost</th>}
                  <th className="py-2.5 px-4 font-medium text-right">Selling Price</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Edit</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {serviceRates.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{r.serviceName}</td>
                    <td className="py-3 px-4 text-slate-600">{r.category}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs truncate">{r.description || '—'}</td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#7C5836]">
                        {formatINR(internalCosts[r.id] || 0)}
                      </td>
                    )}
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#1B4332]">
                      {formatINR(r.sellingPrice)}
                    </td>
                    <td className="py-3 px-4">
                      <span className={r.active ? 'text-[#16A34A] font-medium' : 'text-slate-400'}>
                        {r.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openEditService(r)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-slate-700 hover:bg-slate-100 rounded"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {serviceRates.length === 0 && (
                  <tr>
                    <td colSpan={isAdmin ? 7 : 5} className="py-10 text-center text-slate-500">
                      No additional services configured yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Rate History */}
      {tab === 'history' && isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Rate Item</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium text-right">Previous Price</th>
                  <th className="py-2.5 px-4 font-medium text-right">New Price</th>
                  <th className="py-2.5 px-4 font-medium">Updated By</th>
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {rateHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="py-3 px-4 font-medium text-slate-900">{h.itemLabel}</td>
                    <td className="py-3 px-4 text-slate-600 capitalize">{h.rateType}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                      {formatINR(h.previousSellingPrice)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#1B4332]">
                      {formatINR(h.newSellingPrice)}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{h.changedByName}</td>
                    <td className="py-3 px-4 text-slate-500">{formatTimestamp(h.changedAt)}</td>
                  </tr>
                ))}
                {rateHistory.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      No rate changes logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Safari Modal */}
      {safariModal?.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {safariModal.data.id ? 'Edit Safari Rate' : 'Add Safari Zone Rate'}
              </h3>
              <button type="button" onClick={() => setSafariModal(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitSafari} className="p-6 space-y-4 text-xs">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Safari Zone Name *</label>
                  <input
                    required
                    type="text"
                    value={safariModal.data.zoneName}
                    onChange={(e) =>
                      setSafariModal({ ...safariModal, data: { ...safariModal.data, zoneName: e.target.value } })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Safari Shift</label>
                  <select
                    value={safariModal.data.shift}
                    onChange={(e) =>
                      setSafariModal({
                        ...safariModal,
                        data: { ...safariModal.data, shift: e.target.value as SafariShift },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="Morning">Morning</option>
                    <option value="Evening">Evening</option>
                  </select>
                </div>
                {(
                  [
                    ['gypsyRate', 'Gypsy Rate (₹)'],
                    ['permitCharges', 'Safari Permit Charges (₹)'],
                    ['guideCharges', 'Guide Charges (₹)'],
                    ['additionalCharges', 'Additional Charges (₹)'],
                    ['internalCost', 'Internal Cost (₹, Admin-Only)'],
                    ['sellingPrice', 'Customer Selling Price (₹)'],
                  ] as const
                ).map(([field, label]) => (
                  <div key={field}>
                    <label className="block font-medium text-slate-700 mb-1">{label}</label>
                    <input
                      type="number"
                      min={0}
                      value={safariModal.data[field]}
                      onChange={(e) => {
                        const val = Number(e.target.value || 0);
                        const next = { ...safariModal.data, [field]: val };
                        if (
                          field === 'gypsyRate' ||
                          field === 'permitCharges' ||
                          field === 'guideCharges' ||
                          field === 'additionalCharges'
                        ) {
                          next.sellingPrice =
                            next.gypsyRate +
                            next.permitCharges +
                            next.guideCharges +
                            next.additionalCharges;
                        }
                        setSafariModal({ ...safariModal, data: next });
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums"
                    />
                  </div>
                ))}
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Valid From</label>
                  <input
                    type="date"
                    value={safariModal.data.validFrom}
                    onChange={(e) =>
                      setSafariModal({ ...safariModal, data: { ...safariModal.data, validFrom: e.target.value } })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Valid Until</label>
                  <input
                    type="date"
                    value={safariModal.data.validUntil}
                    onChange={(e) =>
                      setSafariModal({ ...safariModal, data: { ...safariModal.data, validUntil: e.target.value } })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Season Category</label>
                  <input
                    type="text"
                    value={safariModal.data.seasonCategory}
                    onChange={(e) =>
                      setSafariModal({
                        ...safariModal,
                        data: { ...safariModal.data, seasonCategory: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex items-center pt-5">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={safariModal.data.active}
                      onChange={(e) =>
                        setSafariModal({ ...safariModal, data: { ...safariModal.data, active: e.target.checked } })
                      }
                    />
                    <span className="font-medium text-slate-700">Rate Active</span>
                  </label>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Remarks</label>
                  <input
                    type="text"
                    value={safariModal.data.remarks}
                    onChange={(e) =>
                      setSafariModal({ ...safariModal, data: { ...safariModal.data, remarks: e.target.value } })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setSafariModal(null)} className="px-4 py-2 border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
                >
                  {saving ? 'Saving...' : 'Save Safari Rate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Resort Modal */}
      {resortModal?.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {resortModal.data.id ? 'Edit Resort Rate' : 'Add Resort / Villa Rate'}
              </h3>
              <button type="button" onClick={() => setResortModal(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitResort} className="p-6 space-y-4 text-xs">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Resort Name *</label>
                  <input
                    required
                    type="text"
                    value={resortModal.data.resortName}
                    onChange={(e) =>
                      setResortModal({ ...resortModal, data: { ...resortModal.data, resortName: e.target.value } })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Resort Location / Gate</label>
                  <input
                    type="text"
                    value={resortModal.data.resortLocation}
                    onChange={(e) =>
                      setResortModal({
                        ...resortModal,
                        data: { ...resortModal.data, resortLocation: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Room / Villa Category</label>
                  <select
                    value={resortModal.data.roomCategory}
                    onChange={(e) =>
                      setResortModal({
                        ...resortModal,
                        data: { ...resortModal.data, roomCategory: e.target.value as RoomCategory },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    {ROOM_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Meal Plan</label>
                  <select
                    value={resortModal.data.mealPlan}
                    onChange={(e) =>
                      setResortModal({
                        ...resortModal,
                        data: { ...resortModal.data, mealPlan: e.target.value as MealPlan },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    {MEAL_PLANS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Rate Tier</label>
                  <select
                    value={resortModal.data.rateType}
                    onChange={(e) =>
                      setResortModal({
                        ...resortModal,
                        data: { ...resortModal.data, rateType: e.target.value as ResortRateType },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    {RATE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Selling Rate / Night (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={resortModal.data.ratePerNight}
                    onChange={(e) => {
                      const val = Number(e.target.value || 0);
                      setResortModal({
                        ...resortModal,
                        data: { ...resortModal.data, ratePerNight: val, sellingPrice: val },
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Internal Cost / Night (₹, Admin)</label>
                  <input
                    type="number"
                    min={0}
                    value={resortModal.data.internalCost}
                    onChange={(e) =>
                      setResortModal({
                        ...resortModal,
                        data: { ...resortModal.data, internalCost: Number(e.target.value || 0) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Extra Adult Charge / Night (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={resortModal.data.extraAdultCharge}
                    onChange={(e) =>
                      setResortModal({
                        ...resortModal,
                        data: { ...resortModal.data, extraAdultCharge: Number(e.target.value || 0) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Extra Child Charge / Night (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={resortModal.data.extraChildCharge}
                    onChange={(e) =>
                      setResortModal({
                        ...resortModal,
                        data: { ...resortModal.data, extraChildCharge: Number(e.target.value || 0) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Extra Bed Charge / Night (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={resortModal.data.extraBedCharge}
                    onChange={(e) =>
                      setResortModal({
                        ...resortModal,
                        data: { ...resortModal.data, extraBedCharge: Number(e.target.value || 0) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Valid From</label>
                  <input
                    type="date"
                    value={resortModal.data.validFrom}
                    onChange={(e) =>
                      setResortModal({ ...resortModal, data: { ...resortModal.data, validFrom: e.target.value } })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Valid Until</label>
                  <input
                    type="date"
                    value={resortModal.data.validUntil}
                    onChange={(e) =>
                      setResortModal({ ...resortModal, data: { ...resortModal.data, validUntil: e.target.value } })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex items-center pt-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resortModal.data.active}
                      onChange={(e) =>
                        setResortModal({ ...resortModal, data: { ...resortModal.data, active: e.target.checked } })
                      }
                    />
                    <span className="font-medium text-slate-700">Rate Active</span>
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setResortModal(null)} className="px-4 py-2 border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-[#1B4332] text-white rounded-lg">
                  {saving ? 'Saving...' : 'Save Resort Rate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Service Modal */}
      {serviceModal?.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {serviceModal.data.id ? 'Edit Additional Service Rate' : 'Add Service Rate'}
              </h3>
              <button type="button" onClick={() => setServiceModal(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitService} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Service Name *</label>
                <input
                  required
                  type="text"
                  value={serviceModal.data.serviceName}
                  onChange={(e) =>
                    setServiceModal({ ...serviceModal, data: { ...serviceModal.data, serviceName: e.target.value } })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={serviceModal.data.category}
                    onChange={(e) =>
                      setServiceModal({ ...serviceModal, data: { ...serviceModal.data, category: e.target.value } })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="Transportation">Transportation</option>
                    <option value="Pickup and Drop">Pickup and Drop</option>
                    <option value="Local Sightseeing">Local Sightseeing</option>
                    <option value="Food Packages">Food Packages</option>
                    <option value="Special Arrangements">Special Arrangements</option>
                    <option value="Other Services">Other Services</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Default Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={serviceModal.data.defaultQuantity}
                    onChange={(e) =>
                      setServiceModal({
                        ...serviceModal,
                        data: { ...serviceModal.data, defaultQuantity: Number(e.target.value || 1) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Internal Cost (₹, Admin)</label>
                  <input
                    type="number"
                    min={0}
                    value={serviceModal.data.internalCost}
                    onChange={(e) =>
                      setServiceModal({
                        ...serviceModal,
                        data: { ...serviceModal.data, internalCost: Number(e.target.value || 0) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Selling Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={serviceModal.data.sellingPrice}
                    onChange={(e) =>
                      setServiceModal({
                        ...serviceModal,
                        data: { ...serviceModal.data, sellingPrice: Number(e.target.value || 0) },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={serviceModal.data.description}
                  onChange={(e) =>
                    setServiceModal({ ...serviceModal, data: { ...serviceModal.data, description: e.target.value } })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={serviceModal.data.active}
                  onChange={(e) =>
                    setServiceModal({ ...serviceModal, data: { ...serviceModal.data, active: e.target.checked } })
                  }
                />
                <span className="font-medium text-slate-700">Service Active</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setServiceModal(null)} className="px-4 py-2 border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-[#1B4332] text-white rounded-lg">
                  {saving ? 'Saving...' : 'Save Service Rate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
