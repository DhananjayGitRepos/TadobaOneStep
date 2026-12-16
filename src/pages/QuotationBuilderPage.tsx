import { useEffect, useMemo, useState } from 'react';
import { FileCheck2, Lock, Plus, RotateCcw, Save, Trash2, UserPlus, X } from 'lucide-react';
import { PdfPreviewModal } from '../components/PdfPreviewModal.tsx';
import { saveCustomer, saveQuotation } from '../lib/firestoreService.ts';
import {
  addDaysIso,
  calculateNightsBetween,
  formatINR,
  generateSafeId,
  isWeekendDate,
  todayIso,
} from '../lib/formatters.ts';
import { arePdfAssetsReady, ensurePdfAssetsReady, generateQuotationPdf } from '../lib/pdfGenerator.ts';
import type {
  AdditionalServiceItem,
  AppUser,
  CompanySettings,
  Customer,
  CustomerSnapshot,
  ExtraPersonDetails,
  MealPlan,
  PricingSummary,
  Quotation,
  QuotationAccommodationItem,
  QuotationSafariItem,
  QuotationStatus,
  ResortRate,
  RoomCategory,
  SafariRate,
  SafariShift,
  ServiceRate,
  TourDetails,
} from '../types/domain.ts';

interface QuotationBuilderProps {
  customers: Customer[];
  safariRates: SafariRate[];
  resortRates: ResortRate[];
  serviceRates: ServiceRate[];
  internalCosts: Record<string, number>;
  company: CompanySettings;
  actor: AppUser;
  editingQuotation: Quotation | null;
  onClearEditing: () => void;
  onSaved: () => Promise<void>;
  onGoToQuotations: () => void;
}

export function QuotationBuilderPage({
  customers,
  safariRates,
  resortRates,
  serviceRates,
  internalCosts,
  company,
  actor,
  editingQuotation,
  onClearEditing,
  onSaved,
  onGoToQuotations,
}: QuotationBuilderProps) {
  const canOverridePrices = actor.role === 'admin' || actor.canEditSellingPrice;
  const isAdmin = actor.role === 'admin';

  const activeSafaris = useMemo(() => safariRates.filter((s) => s.active), [safariRates]);
  const activeResorts = useMemo(() => resortRates.filter((r) => r.active), [resortRates]);
  const activeServices = useMemo(() => serviceRates.filter((s) => s.active), [serviceRates]);

  const [pdfAssetsReady, setPdfAssetsReady] = useState(arePdfAssetsReady);
  useEffect(() => {
    if (!pdfAssetsReady) {
      void ensurePdfAssetsReady().then(() => setPdfAssetsReady(true));
    }
  }, [pdfAssetsReady]);

  const [quotationId, setQuotationId] = useState<string | undefined>(undefined);
  const [quotationNumber, setQuotationNumber] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<QuotationStatus>('Draft');
  const [quotationDate, setQuotationDate] = useState(todayIso());
  const [validUntil, setValidUntil] = useState(addDaysIso(todayIso(), 7));

  const [customerId, setCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerSnapshot, setCustomerSnapshot] = useState<CustomerSnapshot>({
    customerCode: '',
    name: '',
    mobile: '',
    whatsapp: '',
    email: '',
    address: '',
    city: '',
    state: '',
    country: 'India',
    gstNumber: '',
  });

  const [quickCustModal, setQuickCustModal] = useState(false);
  const [quickCust, setQuickCust] = useState({ name: '', mobile: '', whatsapp: '', email: '', city: '', address: '' });

  const defaultStart = addDaysIso(todayIso(), 14);
  const defaultEnd = addDaysIso(defaultStart, 2);

  const [tourDetails, setTourDetails] = useState<TourDetails>({
    startDate: defaultStart,
    endDate: defaultEnd,
    days: 3,
    nights: 2,
    adults: 2,
    children: 0,
    totalPersons: 2,
    specialRequirements: '',
    remarks: '',
  });

  const [safariItems, setSafariItems] = useState<QuotationSafariItem[]>([]);
  const [accommodationItems, setAccommodationItems] = useState<QuotationAccommodationItem[]>([]);
  const [extraPerson, setExtraPerson] = useState<ExtraPersonDetails>({
    extraAdults: 0,
    extraChildren: 0,
    extraAdultRate: 0,
    extraChildRate: 0,
    extraBedCount: 0,
    extraBedRate: 0,
    additionalMealCharges: 0,
    totalAmount: 0,
  });
  const [additionalServices, setAdditionalServices] = useState<AdditionalServiceItem[]>([]);

  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('fixed');
  const [discountValue, setDiscountValue] = useState(0);
  const [taxEnabled, setTaxEnabled] = useState(company.defaultTaxEnabled);
  const [taxLabel, setTaxLabel] = useState(company.defaultTaxLabel || 'GST');
  const [taxRate, setTaxRate] = useState(company.defaultTaxRate || 5);
  const [advancePayment, setAdvancePayment] = useState(0);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewQuotation, setPreviewQuotation] = useState<Quotation | null>(null);

  // Load editing quotation when provided
  useEffect(() => {
    if (!editingQuotation) return;
    setQuotationId(editingQuotation.id || undefined);
    setQuotationNumber(editingQuotation.quotationNumber || undefined);
    setStatus(editingQuotation.status);
    setQuotationDate(editingQuotation.quotationDate);
    setValidUntil(editingQuotation.validUntil);
    setCustomerId(editingQuotation.customerId);
    setCustomerSnapshot(editingQuotation.customerSnapshot);
    setTourDetails(editingQuotation.tourDetails);
    setSafariItems(editingQuotation.safariItems);
    setAccommodationItems(editingQuotation.accommodationItems);
    setExtraPerson(editingQuotation.extraPersonDetails);
    setAdditionalServices(editingQuotation.additionalServices);
    setDiscountType(editingQuotation.pricingSummary.discountType);
    setDiscountValue(editingQuotation.pricingSummary.discountValue);
    setTaxEnabled(editingQuotation.pricingSummary.taxEnabled);
    setTaxLabel(editingQuotation.pricingSummary.taxLabel);
    setTaxRate(editingQuotation.pricingSummary.taxRate);
    setAdvancePayment(editingQuotation.pricingSummary.advancePayment);
  }, [editingQuotation]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        c.customerCode.toLowerCase().includes(q),
    );
  }, [customers, customerSearch]);

  const handleSelectCustomer = (cid: string) => {
    setCustomerId(cid);
    const found = customers.find((c) => c.id === cid);
    if (found) {
      setCustomerSnapshot({
        customerCode: found.customerCode || '',
        name: found.name || '',
        mobile: found.mobile || '',
        whatsapp: found.whatsapp || '',
        email: found.email || '',
        address: found.address || '',
        city: found.city || '',
        state: found.state || '',
        country: found.country || 'India',
        gstNumber: found.gstNumber || '',
      });
    }
  };

  const handleCreateQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCust.name.trim() || !quickCust.mobile.trim()) return;
    const created = await saveCustomer(
      {
        name: quickCust.name,
        mobile: quickCust.mobile,
        whatsapp: quickCust.whatsapp || quickCust.mobile,
        email: quickCust.email,
        address: quickCust.address,
        city: quickCust.city,
        state: 'Maharashtra',
        country: 'India',
        gstNumber: '',
        remarks: '',
        registrationDate: todayIso(),
      },
      actor,
    );
    await onSaved();
    handleSelectCustomer(created.id);
    setQuickCustModal(false);
    setQuickCust({ name: '', mobile: '', whatsapp: '', email: '', city: '', address: '' });
  };

  const handleTourDatesChange = (startDate: string, endDate: string) => {
    const nights = Math.max(0, calculateNightsBetween(startDate, endDate));
    const days = nights > 0 ? nights + 1 : 1;
    setTourDetails((prev) => ({ ...prev, startDate, endDate, nights, days }));
  };

  // Helper: fetch matching safari rate by Zone + Shift + Date
  const findSafariMasterRate = (zone: string, shift: SafariShift, date: string): SafariRate | undefined => {
    return (
      activeSafaris.find(
        (r) =>
          r.zoneName === zone &&
          r.shift === shift &&
          (!r.validFrom || !date || date >= r.validFrom) &&
          (!r.validUntil || !date || date <= r.validUntil),
      ) || activeSafaris.find((r) => r.zoneName === zone && r.shift === shift)
    );
  };

  const addSafariEntry = () => {
    const first = activeSafaris[0];
    const date = tourDetails.startDate || todayIso();
    const gypsyRate = first?.gypsyRate ?? 3500;
    const permitCharges = first?.permitCharges ?? 3200;
    const guideCharges = first?.guideCharges ?? 800;
    const additionalCharges = first?.additionalCharges ?? 500;
    const unitPrice = first?.sellingPrice ?? gypsyRate + permitCharges + guideCharges + additionalCharges;

    setSafariItems((prev) => [
      ...prev,
      {
        id: generateSafeId('si'),
        rateId: first?.id || '',
        safariDate: date,
        shift: first?.shift || 'Morning',
        zoneName: first?.zoneName || 'Moharli Gate (Core)',
        gypsyCount: 1,
        personsCount: tourDetails.totalPersons || 2,
        gypsyRate,
        permitCharges,
        guideCharges,
        additionalCharges,
        defaultUnitPrice: unitPrice,
        appliedUnitPrice: unitPrice,
        rateSource: first ? 'rate_master' : 'custom',
        isCustomRate: false,
        internalUnitCost: first ? internalCosts[first.id] || 0 : 0,
        totalAmount: unitPrice,
      },
    ]);
  };

  const updateSafariItem = (idx: number, patch: Partial<QuotationSafariItem>, autoFetchRate = false) => {
    setSafariItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const updated = { ...item, ...patch };
        if (autoFetchRate) {
          const matched = findSafariMasterRate(updated.zoneName, updated.shift, updated.safariDate);
          if (matched) {
            updated.rateId = matched.id;
            updated.gypsyRate = matched.gypsyRate;
            updated.permitCharges = matched.permitCharges;
            updated.guideCharges = matched.guideCharges;
            updated.additionalCharges = matched.additionalCharges;
            updated.defaultUnitPrice = matched.sellingPrice;
            updated.appliedUnitPrice = matched.sellingPrice;
            updated.rateSource = 'rate_master';
            updated.isCustomRate = false;
            updated.internalUnitCost = internalCosts[matched.id] || 0;
          }
        }
        updated.totalAmount = Number(updated.appliedUnitPrice || 0) * Math.max(1, Number(updated.gypsyCount || 1));
        return updated;
      }),
    );
  };

  // Resort auto-fetch
  const findResortMasterRate = (
    resortName: string,
    roomCategory: RoomCategory,
    mealPlan: MealPlan,
    checkInDate: string,
  ): ResortRate | undefined => {
    const normalized = resortName.trim().toLowerCase();
    if (!normalized) return undefined;
    const tier = isWeekendDate(checkInDate) ? 'Weekend' : 'Weekday';
    return (
      activeResorts.find(
        (r) =>
          r.resortName.trim().toLowerCase() === normalized &&
          r.roomCategory === roomCategory &&
          r.mealPlan === mealPlan &&
          r.rateType === tier,
      ) ||
      activeResorts.find(
        (r) =>
          r.resortName.trim().toLowerCase() === normalized &&
          r.roomCategory === roomCategory &&
          r.mealPlan === mealPlan,
      ) ||
      activeResorts.find(
        (r) => r.resortName.trim().toLowerCase() === normalized && r.roomCategory === roomCategory,
      ) ||
      activeResorts.find((r) => r.resortName.trim().toLowerCase() === normalized)
    );
  };

  const addAccommodationEntry = () => {
    const first = activeResorts[0];
    const checkIn = tourDetails.startDate || todayIso();
    const checkOut = tourDetails.endDate || addDaysIso(checkIn, 2);
    const nights = Math.max(1, calculateNightsBetween(checkIn, checkOut));
    const ratePerNight = first?.ratePerNight ?? 0;
    const isVilla = first?.roomCategory === 'Villa';

    setAccommodationItems((prev) => [
      ...prev,
      {
        id: generateSafeId('acc'),
        rateId: first?.id || '',
        resortName: first?.resortName || '',
        resortLocation: first?.resortLocation || 'Moharli Gate',
        roomCategory: first?.roomCategory || 'Deluxe Room',
        unitType: isVilla ? 'Villa' : 'Room',
        checkInDate: checkIn,
        checkOutDate: checkOut,
        nights,
        roomsCount: isVilla ? 0 : 1,
        villasCount: isVilla ? 1 : 0,
        guestsPerRoom: 2,
        mealPlan: first?.mealPlan || 'AP',
        defaultRatePerNight: ratePerNight,
        ratePerNight,
        extraAdultCount: 0,
        extraAdultCharge: first?.extraAdultCharge ?? 0,
        extraChildCount: 0,
        extraChildCharge: first?.extraChildCharge ?? 0,
        extraBedCount: 0,
        extraBedCharge: first?.extraBedCharge ?? 0,
        additionalMealCharges: 0,
        rateSource: first ? 'rate_master' : 'custom',
        isCustomRate: false,
        internalUnitCost: first ? internalCosts[first.id] || 0 : 0,
        totalAmount: ratePerNight * nights,
      },
    ]);
  };

  const updateAccommodationItem = (
    idx: number,
    patch: Partial<QuotationAccommodationItem>,
    autoFetchRate = false,
  ) => {
    setAccommodationItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const updated = { ...item, ...patch };
        if (patch.checkInDate !== undefined || patch.checkOutDate !== undefined) {
          updated.nights = Math.max(1, calculateNightsBetween(updated.checkInDate, updated.checkOutDate));
        }
        if (autoFetchRate) {
          const matched = findResortMasterRate(
            updated.resortName,
            updated.roomCategory,
            updated.mealPlan,
            updated.checkInDate,
          );
          if (matched) {
            updated.rateId = matched.id;
            updated.resortLocation = matched.resortLocation;
            updated.defaultRatePerNight = matched.ratePerNight;
            updated.ratePerNight = matched.ratePerNight;
            updated.extraAdultCharge = matched.extraAdultCharge;
            updated.extraChildCharge = matched.extraChildCharge;
            updated.extraBedCharge = matched.extraBedCharge;
            updated.rateSource = 'rate_master';
            updated.isCustomRate = false;
            updated.internalUnitCost = internalCosts[matched.id] || 0;
          }
        }
        const units = Math.max(1, (updated.roomsCount || 0) + (updated.villasCount || 0));
        const baseStay = updated.ratePerNight * updated.nights * units;
        const extras =
          (updated.extraAdultCount * updated.extraAdultCharge +
            updated.extraChildCount * updated.extraChildCharge +
            updated.extraBedCount * updated.extraBedCharge) *
            updated.nights +
          (updated.additionalMealCharges || 0);
        updated.totalAmount = baseStay + extras;
        return updated;
      }),
    );
  };

  const addServiceEntry = () => {
    const first = activeServices[0];
    const qty = first?.defaultQuantity || 1;
    const rate = first?.sellingPrice || 0;
    setAdditionalServices((prev) => [
      ...prev,
      {
        id: generateSafeId('srv'),
        rateId: first?.id || '',
        serviceName: first?.serviceName || 'Custom Service',
        description: first?.description || '',
        quantity: qty,
        defaultRate: rate,
        rate,
        rateSource: first ? 'rate_master' : 'custom',
        isCustomRate: false,
        internalUnitCost: first ? internalCosts[first.id] || 0 : 0,
        totalAmount: qty * rate,
      },
    ]);
  };

  const updateServiceItem = (idx: number, patch: Partial<AdditionalServiceItem>, rateMasterId?: string) => {
    setAdditionalServices((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const updated = { ...item, ...patch };
        if (rateMasterId) {
          const matched = activeServices.find((s) => s.id === rateMasterId);
          if (matched) {
            updated.rateId = matched.id;
            updated.serviceName = matched.serviceName;
            updated.description = matched.description;
            updated.quantity = matched.defaultQuantity || 1;
            updated.defaultRate = matched.sellingPrice;
            updated.rate = matched.sellingPrice;
            updated.rateSource = 'rate_master';
            updated.isCustomRate = false;
            updated.internalUnitCost = internalCosts[matched.id] || 0;
          }
        }
        updated.totalAmount = Number(updated.quantity || 1) * Number(updated.rate || 0);
        return updated;
      }),
    );
  };

  // Extra Person Total
  const computedExtraPersonTotal = useMemo(() => {
    return (
      extraPerson.extraAdults * extraPerson.extraAdultRate +
      extraPerson.extraChildren * extraPerson.extraChildRate +
      extraPerson.extraBedCount * extraPerson.extraBedRate +
      extraPerson.additionalMealCharges
    );
  }, [extraPerson]);

  // Pricing Summary
  const pricingSummary: PricingSummary = useMemo(() => {
    const safariTotal = safariItems.reduce((s, item) => s + Number(item.totalAmount || 0), 0);
    const accommodationTotal = accommodationItems.reduce((s, item) => s + Number(item.totalAmount || 0), 0);
    const extraPersonTotal = computedExtraPersonTotal;
    const additionalServicesTotal = additionalServices.reduce((s, item) => s + Number(item.totalAmount || 0), 0);
    const subtotal = safariTotal + accommodationTotal + extraPersonTotal + additionalServicesTotal;
    const discountAmount =
      discountType === 'percent'
        ? Math.round((subtotal * Math.min(100, Math.max(0, discountValue))) / 100)
        : Math.min(subtotal, Math.max(0, discountValue));
    const taxableAmount = Math.max(0, subtotal - discountAmount);
    const taxAmount = taxEnabled ? Math.round((taxableAmount * Math.max(0, taxRate)) / 100) : 0;
    const grandTotal = taxableAmount + taxAmount;
    const balanceAmount = Math.max(0, grandTotal - Math.max(0, advancePayment));
    const hasCustomRates =
      safariItems.some((s) => s.isCustomRate) ||
      accommodationItems.some((a) => a.isCustomRate) ||
      additionalServices.some((sv) => sv.isCustomRate);

    return {
      safariTotal,
      accommodationTotal,
      extraPersonTotal,
      additionalServicesTotal,
      subtotal,
      discountType,
      discountValue,
      discountAmount,
      taxableAmount,
      taxEnabled,
      taxLabel,
      taxRate,
      taxAmount,
      grandTotal,
      advancePayment,
      balanceAmount,
      hasCustomRates,
    };
  }, [
    safariItems,
    accommodationItems,
    computedExtraPersonTotal,
    additionalServices,
    discountType,
    discountValue,
    taxEnabled,
    taxLabel,
    taxRate,
    advancePayment,
  ]);

  // Admin-only internal profitability calculation
  const internalProfitPreview = useMemo(() => {
    if (!isAdmin) return null;
    const safariCost = safariItems.reduce((sum, s) => {
      const unitCost = s.internalUnitCost ?? (s.rateId ? internalCosts[s.rateId] || 0 : 0);
      return sum + unitCost * Math.max(1, s.gypsyCount || 1);
    }, 0);
    const resortCost = accommodationItems.reduce((sum, a) => {
      const unitCost = a.internalUnitCost ?? (a.rateId ? internalCosts[a.rateId] || 0 : 0);
      const units = Math.max(1, (a.roomsCount || 0) + (a.villasCount || 0));
      return sum + unitCost * Math.max(1, a.nights || 1) * units;
    }, 0);
    const serviceCost = additionalServices.reduce((sum, sv) => {
      const unitCost = sv.internalUnitCost ?? (sv.rateId ? internalCosts[sv.rateId] || 0 : 0);
      return sum + unitCost * Math.max(1, sv.quantity || 1);
    }, 0);
    const totalCost = safariCost + resortCost + serviceCost;
    const selling = pricingSummary.taxableAmount;
    const netProfit = selling - totalCost;
    const margin = selling > 0 ? Number(((netProfit / selling) * 100).toFixed(1)) : 0;
    return { safariCost, resortCost, serviceCost, totalCost, netProfit, margin };
  }, [isAdmin, safariItems, accommodationItems, additionalServices, internalCosts, pricingSummary.taxableAmount]);

  const buildQuotationPayload = (overrideStatus?: QuotationStatus) => ({
    id: quotationId,
    quotationNumber,
    status: overrideStatus || status,
    quotationDate,
    validUntil,
    customerId,
    customerSnapshot,
    tourDetails,
    safariItems,
    accommodationItems,
    extraPersonDetails: { ...extraPerson, totalAmount: computedExtraPersonTotal },
    additionalServices,
    pricingSummary,
  });

  const handleSave = async (overrideStatus?: QuotationStatus) => {
    if (!customerId || !customerSnapshot.name) {
      setFeedback({ type: 'err', text: 'Please select or add a customer before saving.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveQuotation(
        buildQuotationPayload(overrideStatus),
        internalProfitPreview
          ? {
              safariInternalCost: internalProfitPreview.safariCost,
              resortInternalCost: internalProfitPreview.resortCost,
              serviceInternalCost: internalProfitPreview.serviceCost,
            }
          : null,
        actor,
      );
      setQuotationId(saved.id);
      setQuotationNumber(saved.quotationNumber);
      setStatus(saved.status);
      await onSaved();
      setFeedback({ type: 'ok', text: `Saved ${saved.quotationNumber} (${saved.status})` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save quotation.' });
    } finally {
      setSaving(false);
    }
  };

  const resetBuilder = () => {
    onClearEditing();
    setQuotationId(undefined);
    setQuotationNumber(undefined);
    setStatus('Draft');
    setSafariItems([]);
    setAccommodationItems([]);
    setAdditionalServices([]);
    setDiscountValue(0);
    setAdvancePayment(0);
    setFeedback(null);
  };

  const distinctZones = useMemo(() => {
    const zones = Array.from(new Set(activeSafaris.map((s) => s.zoneName)));
    return zones.length > 0 ? zones : ['Moharli Gate (Core)', 'Kolara Gate (Core)', 'Navegaon Gate (Core)', 'Agarzari Gate (Buffer)'];
  }, [activeSafaris]);

  const previewPdfDoc = useMemo(() => {
    if (!previewQuotation) return null;
    void pdfAssetsReady;
    return generateQuotationPdf(previewQuotation, company);
  }, [previewQuotation, company, pdfAssetsReady]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {quotationNumber ? `Edit Quotation · ${quotationNumber}` : 'Create Safari Quotation'}
          </h1>
          <p className="text-xs text-slate-500">
            Auto-fetches Rate Master pricing with per-item custom rate overrides isolated to this quotation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={resetBuilder}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New Blank
          </button>
          <button
            type="button"
            onClick={() =>
              setPreviewQuotation({
                ...buildQuotationPayload(),
                id: quotationId || 'preview',
                quotationNumber: quotationNumber || 'PREVIEW-DRAFT',
                createdByUid: actor.uid,
                createdByName: actor.displayName,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            Preview A4 PDF
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave('Draft')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#1B4332] text-[#1B4332] rounded-lg hover:bg-[#F2F7F5]"
          >
            <Save className="w-3.5 h-3.5" />
            Save Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave('Sent')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
          >
            {saving ? 'Saving...' : 'Save & Finalize Quotation'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-[#F2F7F5] border-[#1B4332]/30 text-[#1B4332]'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.text}</span>
          {feedback.type === 'ok' && (
            <button type="button" onClick={onGoToQuotations} className="font-semibold underline">
              Open All Quotations
            </button>
          )}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left Form Sections A-F */}
        <div className="lg:col-span-8 space-y-6">
          {/* A. Customer Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">A. Customer Details</h2>
              <button
                type="button"
                onClick={() => setQuickCustModal(true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4332] hover:underline"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Quick Add New Customer
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-4 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Select Existing Customer *</label>
                <div className="grid sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Filter customer list by name/mobile..."
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    className="px-3 py-2 border border-slate-300 rounded-lg"
                  />
                  <select
                    value={customerId}
                    onChange={(e) => handleSelectCustomer(e.target.value)}
                    className="px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">-- Choose Customer --</option>
                    {filteredCustomers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.mobile}) — {c.customerCode}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Customer Name</label>
                <input
                  type="text"
                  value={customerSnapshot.name}
                  onChange={(e) => setCustomerSnapshot({ ...customerSnapshot, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Mobile / WhatsApp</label>
                <input
                  type="text"
                  value={customerSnapshot.mobile}
                  onChange={(e) =>
                    setCustomerSnapshot({
                      ...customerSnapshot,
                      mobile: e.target.value,
                      whatsapp: customerSnapshot.whatsapp || e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  value={customerSnapshot.email}
                  onChange={(e) => setCustomerSnapshot({ ...customerSnapshot, email: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Address / City</label>
                <input
                  type="text"
                  value={customerSnapshot.address}
                  onChange={(e) => setCustomerSnapshot({ ...customerSnapshot, address: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </section>

          {/* B. Tour Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3">
              B. Tour &amp; Guest Details
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tour Start Date</label>
                <input
                  type="date"
                  value={tourDetails.startDate}
                  onChange={(e) => handleTourDatesChange(e.target.value, tourDetails.endDate)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tour End Date</label>
                <input
                  type="date"
                  value={tourDetails.endDate}
                  onChange={(e) => handleTourDatesChange(tourDetails.startDate, e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Days</label>
                <input
                  type="number"
                  min={1}
                  value={tourDetails.days}
                  onChange={(e) => setTourDetails({ ...tourDetails, days: Number(e.target.value || 1) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nights</label>
                <input
                  type="number"
                  min={0}
                  value={tourDetails.nights}
                  onChange={(e) => setTourDetails({ ...tourDetails, nights: Number(e.target.value || 0) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Adults</label>
                <input
                  type="number"
                  min={1}
                  value={tourDetails.adults}
                  onChange={(e) => {
                    const adults = Number(e.target.value || 0);
                    setTourDetails({ ...tourDetails, adults, totalPersons: adults + tourDetails.children });
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Children</label>
                <input
                  type="number"
                  min={0}
                  value={tourDetails.children}
                  onChange={(e) => {
                    const children = Number(e.target.value || 0);
                    setTourDetails({ ...tourDetails, children, totalPersons: tourDetails.adults + children });
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Total Persons</label>
                <input
                  type="number"
                  min={1}
                  value={tourDetails.totalPersons}
                  onChange={(e) => setTourDetails({ ...tourDetails, totalPersons: Number(e.target.value || 1) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Quote Valid Until</label>
                <input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Special Requirements</label>
                <input
                  type="text"
                  value={tourDetails.specialRequirements}
                  onChange={(e) => setTourDetails({ ...tourDetails, specialRequirements: e.target.value })}
                  placeholder="Jain food, senior citizen room, photographer Gypsy..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Tour Remarks</label>
                <input
                  type="text"
                  value={tourDetails.remarks}
                  onChange={(e) => setTourDetails({ ...tourDetails, remarks: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </section>

          {/* C. Jungle Safari / Gypsy Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">C. Jungle Safari / Gypsy Schedule</h2>
                <p className="text-[11px] text-slate-500">
                  Selecting zone, shift, or date automatically fetches saved Rate Master charges.
                </p>
              </div>
              <button
                type="button"
                onClick={addSafariEntry}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Safari
              </button>
            </div>

            {safariItems.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                No safari drives added yet. Click &ldquo;Add Safari&rdquo; to schedule morning or evening Gypsy drives.
              </div>
            ) : (
              <div className="space-y-4">
                {safariItems.map((s, idx) => (
                  <div key={s.id} className="p-4 border border-slate-200 rounded-lg bg-[#FAFBF9] space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">Safari #{idx + 1}</span>
                      <div className="flex items-center gap-2">
                        {s.isCustomRate ? (
                          <span className="text-[11px] font-medium text-[#7C5836]">
                            Custom Rate Applied (Master {formatINR(s.defaultUnitPrice)})
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#1B4332]">Using Rate Master</span>
                        )}
                        {s.isCustomRate && canOverridePrices && (
                          <button
                            type="button"
                            onClick={() => updateSafariItem(idx, {}, true)}
                            className="text-[11px] underline text-[#1B4332]"
                          >
                            Use Default Rate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSafariItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-red-600 hover:text-red-800 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">Safari Date</label>
                        <input
                          type="date"
                          value={s.safariDate}
                          onChange={(e) => updateSafariItem(idx, { safariDate: e.target.value }, !s.isCustomRate)}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] text-slate-600 mb-1">Safari Zone</label>
                        <select
                          value={s.zoneName}
                          onChange={(e) => updateSafariItem(idx, { zoneName: e.target.value }, true)}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                        >
                          {distinctZones.map((z) => (
                            <option key={z} value={z}>
                              {z}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">Shift</label>
                        <select
                          value={s.shift}
                          onChange={(e) =>
                            updateSafariItem(idx, { shift: e.target.value as SafariShift }, true)
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                        >
                          <option value="Morning">Morning</option>
                          <option value="Evening">Evening</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">Gypsies / Persons</label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            min={1}
                            value={s.gypsyCount}
                            onChange={(e) =>
                              updateSafariItem(idx, { gypsyCount: Number(e.target.value || 1) })
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono"
                            title="Number of Gypsies"
                          />
                          <input
                            type="number"
                            min={1}
                            value={s.personsCount}
                            onChange={(e) =>
                              updateSafariItem(idx, { personsCount: Number(e.target.value || 1) })
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono"
                            title="Number of Persons"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 pt-2 border-t border-slate-200/70">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Gypsy Rate</label>
                        <input
                          type="number"
                          disabled={!canOverridePrices}
                          value={s.gypsyRate}
                          onChange={(e) => {
                            const gypsyRate = Number(e.target.value || 0);
                            const unit = gypsyRate + s.permitCharges + s.guideCharges + s.additionalCharges;
                            updateSafariItem(idx, {
                              gypsyRate,
                              appliedUnitPrice: unit,
                              isCustomRate: unit !== s.defaultUnitPrice,
                              rateSource: unit !== s.defaultUnitPrice ? 'custom' : 'rate_master',
                            });
                          }}
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Permit</label>
                        <input
                          type="number"
                          disabled={!canOverridePrices}
                          value={s.permitCharges}
                          onChange={(e) => {
                            const permitCharges = Number(e.target.value || 0);
                            const unit = s.gypsyRate + permitCharges + s.guideCharges + s.additionalCharges;
                            updateSafariItem(idx, {
                              permitCharges,
                              appliedUnitPrice: unit,
                              isCustomRate: unit !== s.defaultUnitPrice,
                              rateSource: unit !== s.defaultUnitPrice ? 'custom' : 'rate_master',
                            });
                          }}
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Guide</label>
                        <input
                          type="number"
                          disabled={!canOverridePrices}
                          value={s.guideCharges}
                          onChange={(e) => {
                            const guideCharges = Number(e.target.value || 0);
                            const unit = s.gypsyRate + s.permitCharges + guideCharges + s.additionalCharges;
                            updateSafariItem(idx, {
                              guideCharges,
                              appliedUnitPrice: unit,
                              isCustomRate: unit !== s.defaultUnitPrice,
                              rateSource: unit !== s.defaultUnitPrice ? 'custom' : 'rate_master',
                            });
                          }}
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Addl. Charges</label>
                        <input
                          type="number"
                          disabled={!canOverridePrices}
                          value={s.additionalCharges}
                          onChange={(e) => {
                            const additionalCharges = Number(e.target.value || 0);
                            const unit = s.gypsyRate + s.permitCharges + s.guideCharges + additionalCharges;
                            updateSafariItem(idx, {
                              additionalCharges,
                              appliedUnitPrice: unit,
                              isCustomRate: unit !== s.defaultUnitPrice,
                              rateSource: unit !== s.defaultUnitPrice ? 'custom' : 'rate_master',
                            });
                          }}
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-700 font-medium mb-0.5">
                          Rate / Gypsy {!canOverridePrices && <Lock className="w-2.5 h-2.5 inline ml-0.5" />}
                        </label>
                        <input
                          type="number"
                          disabled={!canOverridePrices}
                          value={s.appliedUnitPrice}
                          onChange={(e) => {
                            const val = Number(e.target.value || 0);
                            updateSafariItem(idx, {
                              appliedUnitPrice: val,
                              isCustomRate: val !== s.defaultUnitPrice,
                              rateSource: val !== s.defaultUnitPrice ? 'custom' : 'rate_master',
                            });
                          }}
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono font-semibold text-[#1B4332] disabled:bg-slate-100"
                        />
                      </div>
                      <div className="flex flex-col justify-end text-right">
                        <span className="text-[11px] text-slate-500">Line Total</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 py-1">
                          {formatINR(s.totalAmount)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* D. Resort / Room / Villa Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">D. Resort, Room &amp; Villa Stay</h2>
                <p className="text-[11px] text-slate-500">
                  Add multiple properties or room categories with automatic Rate Master lookup.
                </p>
              </div>
              <button
                type="button"
                onClick={addAccommodationEntry}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Stay
              </button>
            </div>

            {accommodationItems.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                No resort rooms or villas added yet.
              </div>
            ) : (
              <div className="space-y-4">
                {accommodationItems.map((a, idx) => (
                  <div key={a.id} className="p-4 border border-slate-200 rounded-lg bg-[#FAFBF9] space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">Stay #{idx + 1}</span>
                      <div className="flex items-center gap-2">
                        {a.isCustomRate ? (
                          <span className="text-[11px] font-medium text-[#7C5836]">
                            Custom Rate Applied (Master {formatINR(a.defaultRatePerNight)}/night)
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#1B4332]">Using Rate Master</span>
                        )}
                        {a.isCustomRate && canOverridePrices && (
                          <button
                            type="button"
                            onClick={() => updateAccommodationItem(idx, {}, true)}
                            className="text-[11px] underline text-[#1B4332]"
                          >
                            Use Default Rate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setAccommodationItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-red-600 hover:text-red-800 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] text-slate-600 mb-1">Resort Name</label>
                        <input
                          type="text"
                          value={a.resortName}
                          placeholder="Enter any resort, hotel, or villa name"
                          onChange={(e) =>
                            updateAccommodationItem(idx, { resortName: e.target.value }, true)
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">Category</label>
                        <select
                          value={a.roomCategory}
                          onChange={(e) =>
                            updateAccommodationItem(
                              idx,
                              {
                                roomCategory: e.target.value as RoomCategory,
                                unitType: e.target.value === 'Villa' ? 'Villa' : 'Room',
                              },
                              true,
                            )
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                        >
                          {(['Standard Room', 'Deluxe Room', 'Premium Room', 'Cottage', 'Villa'] as RoomCategory[]).map(
                            (cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ),
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">Meal Plan</label>
                        <select
                          value={a.mealPlan}
                          onChange={(e) =>
                            updateAccommodationItem(idx, { mealPlan: e.target.value as MealPlan }, true)
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                        >
                          {(['EP', 'CP', 'MAP', 'AP'] as MealPlan[]).map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">Check-In</label>
                        <input
                          type="date"
                          value={a.checkInDate}
                          onChange={(e) =>
                            updateAccommodationItem(idx, { checkInDate: e.target.value }, !a.isCustomRate)
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">Check-Out</label>
                        <input
                          type="date"
                          value={a.checkOutDate}
                          onChange={(e) =>
                            updateAccommodationItem(idx, { checkOutDate: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">Rooms / Villas</label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            min={0}
                            value={a.roomsCount}
                            onChange={(e) =>
                              updateAccommodationItem(idx, { roomsCount: Number(e.target.value || 0) })
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono"
                            title="Rooms"
                          />
                          <input
                            type="number"
                            min={0}
                            value={a.villasCount}
                            onChange={(e) =>
                              updateAccommodationItem(idx, { villasCount: Number(e.target.value || 0) })
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono"
                            title="Villas"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-700 font-medium mb-1">
                          Rate / Night (₹)
                        </label>
                        <input
                          type="number"
                          disabled={!canOverridePrices}
                          value={a.ratePerNight}
                          onChange={(e) => {
                            const val = Number(e.target.value || 0);
                            updateAccommodationItem(idx, {
                              ratePerNight: val,
                              isCustomRate: val !== a.defaultRatePerNight,
                              rateSource: val !== a.defaultRatePerNight ? 'custom' : 'rate_master',
                            });
                          }}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono font-semibold text-[#1B4332] disabled:bg-slate-100"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
                      <span className="text-[11px] text-slate-500">
                        {a.nights} night(s) <span className="mx-1">·</span> {a.resortLocation}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        Stay Total: {formatINR(a.totalAmount)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* E. Extra Person Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3">
              E. Extra Person, Extra Bed &amp; Meal Charges
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Extra Adults</label>
                <input
                  type="number"
                  min={0}
                  value={extraPerson.extraAdults}
                  onChange={(e) => setExtraPerson({ ...extraPerson, extraAdults: Number(e.target.value || 0) })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Extra Adult Rate (₹)</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canOverridePrices}
                  value={extraPerson.extraAdultRate}
                  onChange={(e) => setExtraPerson({ ...extraPerson, extraAdultRate: Number(e.target.value || 0) })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Extra Children</label>
                <input
                  type="number"
                  min={0}
                  value={extraPerson.extraChildren}
                  onChange={(e) => setExtraPerson({ ...extraPerson, extraChildren: Number(e.target.value || 0) })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Extra Child Rate (₹)</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canOverridePrices}
                  value={extraPerson.extraChildRate}
                  onChange={(e) => setExtraPerson({ ...extraPerson, extraChildRate: Number(e.target.value || 0) })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Extra Beds</label>
                <input
                  type="number"
                  min={0}
                  value={extraPerson.extraBedCount}
                  onChange={(e) => setExtraPerson({ ...extraPerson, extraBedCount: Number(e.target.value || 0) })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Extra Bed Rate (₹)</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canOverridePrices}
                  value={extraPerson.extraBedRate}
                  onChange={(e) => setExtraPerson({ ...extraPerson, extraBedRate: Number(e.target.value || 0) })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Addl. Meal Charges (₹)</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canOverridePrices}
                  value={extraPerson.additionalMealCharges}
                  onChange={(e) =>
                    setExtraPerson({ ...extraPerson, additionalMealCharges: Number(e.target.value || 0) })
                  }
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono disabled:bg-slate-100"
                />
              </div>
              <div className="flex flex-col justify-end text-right">
                <span className="text-[11px] text-slate-500">Extra Person Total</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 py-1.5">
                  {formatINR(computedExtraPersonTotal)}
                </span>
              </div>
            </div>
          </section>

          {/* F. Additional Services */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                F. Additional Services &amp; Transfers
              </h2>
              <button
                type="button"
                onClick={addServiceEntry}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Service
              </button>
            </div>
            {additionalServices.length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-500">
                Optional: Add Nagpur/Chandrapur transfers, packed breakfasts, or special arrangements.
              </div>
            ) : (
              <div className="space-y-3">
                {additionalServices.map((srv, idx) => (
                  <div key={srv.id} className="p-3.5 border border-slate-200 rounded-lg bg-[#FAFBF9] grid sm:grid-cols-12 gap-2.5 items-end text-xs">
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] text-slate-600 mb-1">Preset / Service Name</label>
                      {activeServices.length > 0 && (
                        <select
                          value={srv.rateId || ''}
                          onChange={(e) => updateServiceItem(idx, {}, e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white mb-1"
                        >
                          <option value="">-- Custom Service --</option>
                          {activeServices.map((sr) => (
                            <option key={sr.id} value={sr.id}>
                              {sr.serviceName} ({formatINR(sr.sellingPrice)})
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        type="text"
                        value={srv.serviceName}
                        onChange={(e) => updateServiceItem(idx, { serviceName: e.target.value })}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] text-slate-600 mb-1">Description</label>
                      <input
                        type="text"
                        value={srv.description}
                        onChange={(e) => updateServiceItem(idx, { description: e.target.value })}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <label className="block text-[11px] text-slate-600 mb-1">Qty</label>
                      <input
                        type="number"
                        min={1}
                        value={srv.quantity}
                        onChange={(e) => updateServiceItem(idx, { quantity: Number(e.target.value || 1) })}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-1">Rate (₹)</label>
                      <input
                        type="number"
                        min={0}
                        disabled={!canOverridePrices}
                        value={srv.rate}
                        onChange={(e) => {
                          const val = Number(e.target.value || 0);
                          updateServiceItem(idx, {
                            rate: val,
                            isCustomRate: val !== srv.defaultRate,
                            rateSource: val !== srv.defaultRate ? 'custom' : 'rate_master',
                          });
                        }}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono disabled:bg-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-center justify-between gap-2 pb-1">
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatINR(srv.totalAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAdditionalServices((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-red-600 hover:text-red-800 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Live Calculation Sidebar */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">Live Cost Breakdown</h2>
              {pricingSummary.hasCustomRates && (
                <span className="text-[11px] font-medium text-[#7C5836]">Custom Rates Active</span>
              )}
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Jungle Safari Charges</span>
                <span className="font-mono tabular-nums text-slate-900">{formatINR(pricingSummary.safariTotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Resort / Villa Accommodation</span>
                <span className="font-mono tabular-nums text-slate-900">{formatINR(pricingSummary.accommodationTotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Extra Person &amp; Meal Charges</span>
                <span className="font-mono tabular-nums text-slate-900">{formatINR(pricingSummary.extraPersonTotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Additional Services</span>
                <span className="font-mono tabular-nums text-slate-900">{formatINR(pricingSummary.additionalServicesTotal)}</span>
              </div>
              <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-100">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(pricingSummary.subtotal)}</span>
              </div>
            </div>

            {/* Discount */}
            <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
              <label className="block font-medium text-slate-700">Discount</label>
              <div className="grid grid-cols-3 gap-2">
                <select
                  disabled={!canOverridePrices}
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed')}
                  className="px-2 py-1.5 border border-slate-300 rounded-lg disabled:bg-slate-100"
                >
                  <option value="fixed">₹ Fixed</option>
                  <option value="percent">% Percent</option>
                </select>
                <input
                  type="number"
                  min={0}
                  disabled={!canOverridePrices}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(Number(e.target.value || 0))}
                  className="col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono disabled:bg-slate-100"
                />
              </div>
              {pricingSummary.discountAmount > 0 && (
                <div className="flex justify-between text-[#7C5836]">
                  <span>Discount Applied</span>
                  <span className="font-mono tabular-nums">- {formatINR(pricingSummary.discountAmount)}</span>
                </div>
              )}
            </div>

            {/* Configurable Tax */}
            <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={taxEnabled}
                  onChange={(e) => setTaxEnabled(e.target.checked)}
                />
                Apply Tax (Configurable)
              </label>
              {taxEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={taxLabel}
                    onChange={(e) => setTaxLabel(e.target.value)}
                    placeholder="Tax Label (GST)"
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={taxRate}
                    onChange={(e) => setTaxRate(Number(e.target.value || 0))}
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              )}
              {taxEnabled && (
                <div className="flex justify-between text-slate-600">
                  <span>
                    {taxLabel} ({taxRate}%)
                  </span>
                  <span className="font-mono tabular-nums">{formatINR(pricingSummary.taxAmount)}</span>
                </div>
              )}
            </div>

            {/* Grand Total & Advance */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-slate-900">Grand Total</span>
                <span className="text-xl font-bold text-[#1B4332] font-mono tabular-nums">
                  {formatINR(pricingSummary.grandTotal)}
                </span>
              </div>
              <div className="text-xs">
                <label className="block font-medium text-slate-700 mb-1">Advance Amount (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={advancePayment}
                  onChange={(e) => setAdvancePayment(Number(e.target.value || 0))}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <span>Balance Payable</span>
                <span className="font-mono tabular-nums">{formatINR(pricingSummary.balanceAmount)}</span>
              </div>
            </div>
          </div>

          {/* Admin-Only Internal Margin Card */}
          {isAdmin && internalProfitPreview && (
            <div className="bg-[#FAF8F5] border border-[#E5DDD0] rounded-xl p-5 space-y-2.5 text-xs">
              <div className="font-semibold text-[#7C5836]">
                Internal Margin Analysis (Admin Only)
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Total Internal Cost</span>
                <span className="font-mono tabular-nums">{formatINR(internalProfitPreview.totalCost)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Taxable Selling Total</span>
                <span className="font-mono tabular-nums">{formatINR(pricingSummary.taxableAmount)}</span>
              </div>
              <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-[#E5DDD0]">
                <span>Estimated Net Profit</span>
                <span className="font-mono tabular-nums text-[#16A34A]">
                  {formatINR(internalProfitPreview.netProfit)} ({internalProfitPreview.margin}%)
                </span>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Quick Add Customer Modal */}
      {quickCustModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Quick Add Customer</h3>
              <button type="button" onClick={() => setQuickCustModal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateQuickCustomer} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  required
                  type="text"
                  value={quickCust.name}
                  onChange={(e) => setQuickCust({ ...quickCust, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mobile *</label>
                  <input
                    required
                    type="text"
                    value={quickCust.mobile}
                    onChange={(e) => setQuickCust({ ...quickCust, mobile: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">WhatsApp</label>
                  <input
                    type="text"
                    value={quickCust.whatsapp}
                    onChange={(e) => setQuickCust({ ...quickCust, whatsapp: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={quickCust.email}
                    onChange={(e) => setQuickCust({ ...quickCust, email: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={quickCust.city}
                    onChange={(e) => setQuickCust({ ...quickCust, city: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={quickCust.address}
                  onChange={(e) => setQuickCust({ ...quickCust, address: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setQuickCustModal(false)} className="px-3.5 py-2 border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-3.5 py-2 bg-[#1B4332] text-white rounded-lg">
                  Save &amp; Select
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PdfPreviewModal
        open={Boolean(previewQuotation)}
        onClose={() => setPreviewQuotation(null)}
        title={`Quotation Preview · ${previewQuotation?.quotationNumber || ''}`}
        filename={`${previewQuotation?.quotationNumber || 'Quotation'}.pdf`}
        pdfDoc={previewPdfDoc}
        whatsappNumber={customerSnapshot.whatsapp || customerSnapshot.mobile}
        whatsappMessage={`Hello ${customerSnapshot.name},\n\nGreetings from ${company.agencyName}!\n\nPlease find attached your Tadoba Wildlife Safari Tour Quotation (${previewQuotation?.quotationNumber || ''}).\n\nFor any queries or booking confirmation, please contact us.\n\nThank you!`}
        customerEmail={customerSnapshot.email}
        emailSubject={`Tadoba Wildlife Safari Quotation ${previewQuotation?.quotationNumber || ''} — ${company.agencyName}`}
      />
    </div>
  );
}
