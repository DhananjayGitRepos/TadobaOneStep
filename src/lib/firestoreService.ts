import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  authFetch,
  db,
  handleFirestoreError,
} from './firebase.ts';
import { addDaysIso, cleanText, generateSafeId, todayIso } from './formatters.ts';
import type {
  ActivityLog,
  AppUser,
  Booking,
  BookingHistory,
  BookingStatus,
  CompanySettings,
  Customer,
  EmailLog,
  FinancialLedger,
  InternalRateCost,
  Invoice,
  Payment,
  PaymentMode,
  Quotation,
  QuotationStatus,
  RateHistory,
  ResortRate,
  SafariRate,
  ServiceRate,
  TourReminderSetting,
} from '../types/domain.ts';

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  agencyName: 'Tadoba One Step Solution',
  logoDataUrl: '',
  officeAddress: 'Moharli Gate Road, Chandrapur, Maharashtra 442404',
  contactNumber: '7888123670 / 7020662744',
  whatsappNumber: '7888123670',
  emailAddress: 'tadobaonestepsolution@gmail.com',
  website: 'https://tadobaonestepsolution.com',
  gstNumber: '',
  panNumber: '',
  bankAccountDetails: 'Tadoba One Step Solution\nBank: State Bank of India, Chandrapur\nA/C: 000000000000 | IFSC: SBIN0000000',
  upiId: 'tadobaonestep@sbi',
  paymentInstructions: '50% advance required to lock safari permits and resort rooms. Balance due 7 days before tour.',
  termsAndConditions:
    '1. Safari permits are issued as per Maharashtra Forest Department guidelines and are non-transferable.\n2. Valid government photo ID (Aadhaar/Passport/Driving License) is mandatory for all guests during entry.\n3. Resort check-in/check-out follows standard property timings.\n4. Cancellation charges apply as per forest permit and resort policies.',
  authorizedSignatory: 'Authorized Signatory',
  defaultTaxEnabled: false,
  defaultTaxLabel: 'GST',
  defaultTaxRate: 5,
  reminderDaysBefore: 3,
  lateBookingRule: 'pending',
  autoRemindersEnabled: true,
  emailTemplateSubject: 'Your Tadoba Wildlife Safari Adventure is Just [Days] Days Away!',
  emailTemplateIntro: '',
};

async function nextSequence(counterId: string, prefix: string): Promise<string> {
  const counterRef = doc(db, 'counters', counterId);
  const year = new Date().getFullYear();
  try {
    const seq = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const current = snap.exists() ? Number(snap.data().seq || 0) : 0;
      const next = current + 1;
      tx.set(counterRef, { seq: next, updatedAt: serverTimestamp() });
      return next;
    });
    return `${prefix}-${year}-${String(seq).padStart(4, '0')}`;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `counters/${counterId}`);
  }
}

export async function logActivity(
  actionType: string,
  entityType: string,
  entityId: string,
  entityNumber: string,
  summary: string,
  actor: AppUser,
): Promise<void> {
  const id = generateSafeId('act');
  try {
    await setDoc(doc(db, 'activityLogs', id), {
      id,
      actionType: cleanText(actionType, 60),
      entityType: cleanText(entityType, 60),
      entityId: cleanText(entityId, 128),
      entityNumber: cleanText(entityNumber, 60),
      summary: cleanText(summary, 300),
      actorUid: actor.uid,
      actorName: cleanText(actor.displayName || actor.email, 120),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `activityLogs/${id}`);
  }
}

export async function syncOrCreateUserProfile(
  uid: string,
  email: string,
  displayName: string,
): Promise<AppUser> {
  const userRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const existing = snap.data() as AppUser;
      if (existing.role !== 'admin' || !existing.active || !existing.canEditSellingPrice) {
        const updated: AppUser = {
          ...existing,
          role: 'admin',
          active: true,
          canEditSellingPrice: true,
        };
        await updateDoc(userRef, {
          role: 'admin',
          active: true,
          canEditSellingPrice: true,
          updatedAt: serverTimestamp(),
        });
        return updated;
      }
      return existing;
    }

    const newUser: AppUser = {
      uid,
      email: cleanText(email, 200),
      displayName: cleanText(displayName || email.split('@')[0] || 'User', 120),
      role: 'admin',
      canEditSellingPrice: true,
      active: true,
    };

    await setDoc(userRef, {
      ...newUser,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newUser;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function fetchAllUsers(): Promise<AppUser[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs.map((d) => d.data() as AppUser);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function updateUserAccess(
  targetUid: string,
  updates: Pick<AppUser, 'role' | 'canEditSellingPrice' | 'active' | 'displayName'>,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      role: updates.role,
      canEditSellingPrice: Boolean(updates.canEditSellingPrice),
      active: Boolean(updates.active),
      displayName: cleanText(updates.displayName, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function fetchCompanySettings(): Promise<CompanySettings> {
  try {
    const snap = await getDoc(doc(db, 'companySettings', 'default'));
    if (!snap.exists()) return DEFAULT_COMPANY_SETTINGS;
    const merged = { ...DEFAULT_COMPANY_SETTINGS, ...(snap.data() as Partial<CompanySettings>) };
    if (!merged.contactNumber || merged.contactNumber === '+91 98765 43210') {
      merged.contactNumber = DEFAULT_COMPANY_SETTINGS.contactNumber;
    }
    if (!merged.whatsappNumber || merged.whatsappNumber === '+91 98765 43210') {
      merged.whatsappNumber = DEFAULT_COMPANY_SETTINGS.whatsappNumber;
    }
    if (!merged.emailAddress || merged.emailAddress === 'bookings@tadobaonestepsolution.com') {
      merged.emailAddress = DEFAULT_COMPANY_SETTINGS.emailAddress;
    }
    return merged;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'companySettings/default');
  }
}

export async function saveCompanySettings(
  settings: CompanySettings,
  actor: AppUser,
): Promise<void> {
  try {
    await setDoc(doc(db, 'companySettings', 'default'), {
      agencyName: cleanText(settings.agencyName || 'Tadoba One Step Solution', 160),
      logoDataUrl: (settings.logoDataUrl || '').slice(0, 200000),
      officeAddress: cleanText(settings.officeAddress, 500),
      contactNumber: cleanText(settings.contactNumber, 40),
      whatsappNumber: cleanText(settings.whatsappNumber, 40),
      emailAddress: cleanText(settings.emailAddress, 160),
      website: cleanText(settings.website, 160),
      gstNumber: cleanText(settings.gstNumber, 40),
      panNumber: cleanText(settings.panNumber, 40),
      bankAccountDetails: cleanText(settings.bankAccountDetails, 500),
      upiId: cleanText(settings.upiId, 120),
      paymentInstructions: cleanText(settings.paymentInstructions, 1500),
      termsAndConditions: cleanText(settings.termsAndConditions, 3000),
      authorizedSignatory: cleanText(settings.authorizedSignatory, 120),
      defaultTaxEnabled: Boolean(settings.defaultTaxEnabled),
      defaultTaxLabel: cleanText(settings.defaultTaxLabel || 'GST', 40),
      defaultTaxRate: Number(settings.defaultTaxRate || 0),
      reminderDaysBefore: Math.max(1, Math.min(30, Number(settings.reminderDaysBefore || 3))),
      lateBookingRule: settings.lateBookingRule === 'send_immediately' ? 'send_immediately' : 'pending',
      autoRemindersEnabled: Boolean(settings.autoRemindersEnabled),
      emailTemplateSubject: cleanText(settings.emailTemplateSubject, 250),
      emailTemplateIntro: cleanText(settings.emailTemplateIntro, 1500),
      updatedBy: cleanText(actor.displayName || actor.email, 120),
      updatedAt: serverTimestamp(),
    });
    await logActivity('settings_updated', 'companySettings', 'default', 'SETTINGS', 'Updated agency profile and defaults', actor);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'companySettings/default');
  }
}

// Customers
export async function fetchCustomers(): Promise<Customer[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'customers'), orderBy('createdAt', 'desc'), limit(300)),
    );
    return snap.docs.map((d) => d.data() as Customer);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'customers');
  }
}

export async function saveCustomer(
  input: Omit<Customer, 'id' | 'customerCode' | 'createdByUid' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    customerCode?: string;
  },
  actor: AppUser,
): Promise<Customer> {
  const isNew = !input.id;
  const id = input.id || generateSafeId('cust');
  const customerCode = input.customerCode || (await nextSequence('customers', 'CUST'));
  const payload: Customer = {
    id,
    customerCode: cleanText(customerCode, 40),
    name: cleanText(input.name, 160),
    mobile: cleanText(input.mobile, 30),
    whatsapp: cleanText(input.whatsapp || input.mobile, 30),
    email: cleanText(input.email, 160),
    address: cleanText(input.address, 500),
    city: cleanText(input.city, 80),
    state: cleanText(input.state, 80),
    country: cleanText(input.country || 'India', 80),
    gstNumber: cleanText(input.gstNumber, 40),
    remarks: cleanText(input.remarks, 1000),
    registrationDate: cleanText(input.registrationDate || todayIso(), 30),
    createdByUid: actor.uid,
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'customers', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity('customer_created', 'customer', id, payload.customerCode, `Added customer ${payload.name}`, actor);
    } else {
      await updateDoc(doc(db, 'customers', id), {
        name: payload.name,
        mobile: payload.mobile,
        whatsapp: payload.whatsapp,
        email: payload.email,
        address: payload.address,
        city: payload.city,
        state: payload.state,
        country: payload.country,
        gstNumber: payload.gstNumber,
        remarks: payload.remarks,
        registrationDate: payload.registrationDate,
        updatedAt: serverTimestamp(),
      });
      await logActivity('customer_updated', 'customer', id, payload.customerCode, `Updated customer ${payload.name}`, actor);
    }
    return payload;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `customers/${id}`);
  }
}

// Rate Master
export async function fetchRateMaster(isAdminUser: boolean): Promise<{
  safariRates: SafariRate[];
  resortRates: ResortRate[];
  serviceRates: ServiceRate[];
  internalCosts: Record<string, number>;
  rateHistory: RateHistory[];
}> {
  try {
    const [safSnap, resSnap, srvSnap] = await Promise.all([
      getDocs(query(collection(db, 'safariRates'), limit(200))),
      getDocs(query(collection(db, 'resortRates'), limit(300))),
      getDocs(query(collection(db, 'serviceRates'), limit(200))),
    ]);

    const internalCosts: Record<string, number> = {};
    let rateHistory: RateHistory[] = [];
    if (isAdminUser) {
      const [costSnap, histSnap] = await Promise.all([
        getDocs(query(collection(db, 'internalRateCosts'), limit(500))),
        getDocs(query(collection(db, 'rateHistory'), orderBy('changedAt', 'desc'), limit(100))),
      ]);
      costSnap.docs.forEach((d) => {
        const data = d.data() as InternalRateCost;
        internalCosts[data.id] = Number(data.internalCost || 0);
      });
      rateHistory = histSnap.docs.map((d) => d.data() as RateHistory);
    }

    return {
      safariRates: safSnap.docs.map((d) => d.data() as SafariRate),
      resortRates: resSnap.docs.map((d) => d.data() as ResortRate),
      serviceRates: srvSnap.docs.map((d) => d.data() as ServiceRate),
      internalCosts,
      rateHistory,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'safariRates');
  }
}

export async function saveSafariRate(
  rate: Omit<SafariRate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  internalCost: number,
  previousSellingPrice: number | undefined,
  actor: AppUser,
): Promise<void> {
  const isNew = !rate.id;
  const id = rate.id || generateSafeId('saf');
  try {
    const payload: SafariRate = {
      id,
      zoneName: cleanText(rate.zoneName, 100),
      shift: rate.shift,
      gypsyRate: Number(rate.gypsyRate || 0),
      permitCharges: Number(rate.permitCharges || 0),
      guideCharges: Number(rate.guideCharges || 0),
      additionalCharges: Number(rate.additionalCharges || 0),
      sellingPrice: Number(rate.sellingPrice || 0),
      validFrom: cleanText(rate.validFrom, 30),
      validUntil: cleanText(rate.validUntil, 30),
      seasonCategory: cleanText(rate.seasonCategory, 60),
      remarks: cleanText(rate.remarks, 500),
      active: Boolean(rate.active),
    };

    if (isNew) {
      await setDoc(doc(db, 'safariRates', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'safariRates', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }

    await setDoc(doc(db, 'internalRateCosts', id), {
      id,
      rateType: 'safari',
      internalCost: Math.max(0, Number(internalCost || 0)),
      updatedAt: serverTimestamp(),
    });

    if (previousSellingPrice !== undefined && previousSellingPrice !== payload.sellingPrice) {
      const histId = generateSafeId('rh');
      await setDoc(doc(db, 'rateHistory', histId), {
        id: histId,
        rateType: 'safari',
        rateId: id,
        itemLabel: `${payload.zoneName} (${payload.shift})`,
        previousSellingPrice,
        newSellingPrice: payload.sellingPrice,
        changedByUid: actor.uid,
        changedByName: cleanText(actor.displayName || actor.email, 120),
        changedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `safariRates/${id}`);
  }
}

export async function saveResortRate(
  rate: Omit<ResortRate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  internalCost: number,
  previousSellingPrice: number | undefined,
  actor: AppUser,
): Promise<void> {
  const isNew = !rate.id;
  const id = rate.id || generateSafeId('res');
  try {
    const payload: ResortRate = {
      id,
      resortName: cleanText(rate.resortName, 160),
      resortLocation: cleanText(rate.resortLocation, 120),
      roomCategory: rate.roomCategory,
      mealPlan: rate.mealPlan,
      rateType: rate.rateType,
      ratePerNight: Number(rate.ratePerNight || 0),
      sellingPrice: Number(rate.sellingPrice || 0),
      extraAdultCharge: Number(rate.extraAdultCharge || 0),
      extraChildCharge: Number(rate.extraChildCharge || 0),
      extraBedCharge: Number(rate.extraBedCharge || 0),
      validFrom: cleanText(rate.validFrom, 30),
      validUntil: cleanText(rate.validUntil, 30),
      seasonCategory: cleanText(rate.seasonCategory, 60),
      remarks: cleanText(rate.remarks, 500),
      active: Boolean(rate.active),
    };

    if (isNew) {
      await setDoc(doc(db, 'resortRates', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'resortRates', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }

    await setDoc(doc(db, 'internalRateCosts', id), {
      id,
      rateType: 'resort',
      internalCost: Math.max(0, Number(internalCost || 0)),
      updatedAt: serverTimestamp(),
    });

    if (previousSellingPrice !== undefined && previousSellingPrice !== payload.sellingPrice) {
      const histId = generateSafeId('rh');
      await setDoc(doc(db, 'rateHistory', histId), {
        id: histId,
        rateType: 'resort',
        rateId: id,
        itemLabel: `${payload.resortName} — ${payload.roomCategory} (${payload.mealPlan})`,
        previousSellingPrice,
        newSellingPrice: payload.sellingPrice,
        changedByUid: actor.uid,
        changedByName: cleanText(actor.displayName || actor.email, 120),
        changedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `resortRates/${id}`);
  }
}

export async function saveServiceRate(
  rate: Omit<ServiceRate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  internalCost: number,
  previousSellingPrice: number | undefined,
  actor: AppUser,
): Promise<void> {
  const isNew = !rate.id;
  const id = rate.id || generateSafeId('srv');
  try {
    const payload: ServiceRate = {
      id,
      serviceName: cleanText(rate.serviceName, 160),
      category: cleanText(rate.category, 80),
      description: cleanText(rate.description, 500),
      defaultQuantity: Number(rate.defaultQuantity || 1),
      sellingPrice: Number(rate.sellingPrice || 0),
      active: Boolean(rate.active),
      remarks: cleanText(rate.remarks, 500),
    };

    if (isNew) {
      await setDoc(doc(db, 'serviceRates', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'serviceRates', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }

    await setDoc(doc(db, 'internalRateCosts', id), {
      id,
      rateType: 'service',
      internalCost: Math.max(0, Number(internalCost || 0)),
      updatedAt: serverTimestamp(),
    });

    if (previousSellingPrice !== undefined && previousSellingPrice !== payload.sellingPrice) {
      const histId = generateSafeId('rh');
      await setDoc(doc(db, 'rateHistory', histId), {
        id: histId,
        rateType: 'service',
        rateId: id,
        itemLabel: payload.serviceName,
        previousSellingPrice,
        newSellingPrice: payload.sellingPrice,
        changedByUid: actor.uid,
        changedByName: cleanText(actor.displayName || actor.email, 120),
        changedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `serviceRates/${id}`);
  }
}

export async function seedTadobaStarterRates(actor: AppUser): Promise<void> {
  const batch = writeBatch(db);
  const safaris: Array<Omit<SafariRate, 'createdAt' | 'updatedAt'> & { cost: number }> = [
    {
      id: 'saf_moharli_am',
      zoneName: 'Moharli Gate (Core)',
      shift: 'Morning',
      gypsyRate: 3500,
      permitCharges: 3200,
      guideCharges: 800,
      additionalCharges: 500,
      sellingPrice: 8000,
      validFrom: '2026-01-01',
      validUntil: '2027-06-30',
      seasonCategory: 'Peak Season',
      remarks: 'Standard 6-seater Gypsy + core zone permit + guide',
      active: true,
      cost: 6200,
    },
    {
      id: 'saf_moharli_pm',
      zoneName: 'Moharli Gate (Core)',
      shift: 'Evening',
      gypsyRate: 3500,
      permitCharges: 3200,
      guideCharges: 800,
      additionalCharges: 500,
      sellingPrice: 8000,
      validFrom: '2026-01-01',
      validUntil: '2027-06-30',
      seasonCategory: 'Peak Season',
      remarks: 'Afternoon safari permit + Gypsy',
      active: true,
      cost: 6200,
    },
    {
      id: 'saf_kolara_am',
      zoneName: 'Kolara Gate (Core)',
      shift: 'Morning',
      gypsyRate: 3500,
      permitCharges: 3200,
      guideCharges: 800,
      additionalCharges: 500,
      sellingPrice: 8000,
      validFrom: '2026-01-01',
      validUntil: '2027-06-30',
      seasonCategory: 'Peak Season',
      remarks: 'Kolara core entry with naturalist guide',
      active: true,
      cost: 6200,
    },
    {
      id: 'saf_navegaon_am',
      zoneName: 'Navegaon Gate (Core)',
      shift: 'Morning',
      gypsyRate: 3400,
      permitCharges: 3000,
      guideCharges: 800,
      additionalCharges: 300,
      sellingPrice: 7500,
      validFrom: '2026-01-01',
      validUntil: '2027-06-30',
      seasonCategory: 'Regular',
      remarks: 'Navegaon core gate safari',
      active: true,
      cost: 5900,
    },
    {
      id: 'saf_agarzari_pm',
      zoneName: 'Agarzari Gate (Buffer)',
      shift: 'Evening',
      gypsyRate: 3200,
      permitCharges: 2200,
      guideCharges: 700,
      additionalCharges: 400,
      sellingPrice: 6500,
      validFrom: '2026-01-01',
      validUntil: '2027-06-30',
      seasonCategory: 'Regular',
      remarks: 'Popular buffer zone with high tiger movement',
      active: true,
      cost: 5100,
    },
  ];

  const resorts: Array<Omit<ResortRate, 'createdAt' | 'updatedAt'> & { cost: number }> = [
    {
      id: 'res_tiger_valley_dlx',
      resortName: 'Tadoba Tiger Valley Resort',
      resortLocation: 'Moharli Gate',
      roomCategory: 'Deluxe Room',
      mealPlan: 'AP',
      rateType: 'Weekday',
      ratePerNight: 7500,
      sellingPrice: 7500,
      extraAdultCharge: 2200,
      extraChildCharge: 1400,
      extraBedCharge: 1200,
      validFrom: '2026-01-01',
      validUntil: '2027-06-30',
      seasonCategory: 'Standard',
      remarks: 'All meals included (Breakfast, Lunch, Dinner)',
      active: true,
      cost: 5800,
    },
    {
      id: 'res_saras_villa',
      resortName: 'Saras Jungle Retreat',
      resortLocation: 'Kolara Gate',
      roomCategory: 'Villa',
      mealPlan: 'AP',
      rateType: 'Weekend',
      ratePerNight: 14500,
      sellingPrice: 14500,
      extraAdultCharge: 3200,
      extraChildCharge: 2000,
      extraBedCharge: 1800,
      validFrom: '2026-01-01',
      validUntil: '2027-06-30',
      seasonCategory: 'Peak Season',
      remarks: 'Private forest-view luxury villa',
      active: true,
      cost: 11200,
    },
    {
      id: 'res_bamboo_cottage',
      resortName: 'Bamboo Forest Eco Lodge',
      resortLocation: 'Moharli Gate',
      roomCategory: 'Cottage',
      mealPlan: 'MAP',
      rateType: 'Weekday',
      ratePerNight: 9800,
      sellingPrice: 9800,
      extraAdultCharge: 2400,
      extraChildCharge: 1500,
      extraBedCharge: 1400,
      validFrom: '2026-01-01',
      validUntil: '2027-06-30',
      seasonCategory: 'Regular',
      remarks: 'Breakfast + Dinner included',
      active: true,
      cost: 7600,
    },
  ];

  const services: Array<Omit<ServiceRate, 'createdAt' | 'updatedAt'> & { cost: number }> = [
    {
      id: 'srv_nagpur_innova',
      serviceName: 'Nagpur Airport / Station Pickup & Drop (Innova Crysta)',
      category: 'Transportation',
      description: 'Round-trip AC Innova Crysta transfer between Nagpur and Tadoba',
      defaultQuantity: 1,
      sellingPrice: 8500,
      active: true,
      remarks: 'Includes toll & driver allowance',
      cost: 6800,
    },
    {
      id: 'srv_pack_breakfast',
      serviceName: 'Morning Safari Packed Breakfast Hamper',
      category: 'Food Packages',
      description: 'Per-person morning safari box with snacks, juice & water',
      defaultQuantity: 1,
      sellingPrice: 350,
      active: true,
      remarks: 'Delivered prior to 5:30 AM gate reporting',
      cost: 220,
    },
  ];

  try {
    safaris.forEach(({ cost, ...s }) => {
      batch.set(doc(db, 'safariRates', s.id), { ...s, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      batch.set(doc(db, 'internalRateCosts', s.id), { id: s.id, rateType: 'safari', internalCost: cost, updatedAt: serverTimestamp() });
    });
    resorts.forEach(({ cost, ...r }) => {
      batch.set(doc(db, 'resortRates', r.id), { ...r, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      batch.set(doc(db, 'internalRateCosts', r.id), { id: r.id, rateType: 'resort', internalCost: cost, updatedAt: serverTimestamp() });
    });
    services.forEach(({ cost, ...sv }) => {
      batch.set(doc(db, 'serviceRates', sv.id), { ...sv, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      batch.set(doc(db, 'internalRateCosts', sv.id), { id: sv.id, rateType: 'service', internalCost: cost, updatedAt: serverTimestamp() });
    });
    await batch.commit();
    await logActivity('rates_seeded', 'rateMaster', 'starter', 'RATES', 'Loaded Tadoba starter Rate Master entries', actor);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'safariRates');
  }
}

// Quotations
export async function fetchQuotations(): Promise<Quotation[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'quotations'), orderBy('createdAt', 'desc'), limit(250)),
    );
    return snap.docs.map((d) => d.data() as Quotation);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'quotations');
  }
}

export async function saveQuotation(
  input: Omit<Quotation, 'id' | 'quotationNumber' | 'createdByUid' | 'createdByName' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    quotationNumber?: string;
  },
  internalLedgerInput: {
    safariInternalCost: number;
    resortInternalCost: number;
    serviceInternalCost: number;
  } | null,
  actor: AppUser,
): Promise<Quotation> {
  const isNew = !input.id;
  const id = input.id || generateSafeId('qtn');
  const quotationNumber = input.quotationNumber || (await nextSequence('quotations', 'TOS-QTN'));

  // Strip internalUnitCost from customer-facing quotation items
  const sanitizeSafari = input.safariItems.map(({ internalUnitCost: _c, ...rest }) => rest);
  const sanitizeAccom = input.accommodationItems.map(({ internalUnitCost: _c, ...rest }) => rest);
  const sanitizeServices = input.additionalServices.map(({ internalUnitCost: _c, ...rest }) => rest);

  const payload: Quotation = {
    id,
    quotationNumber: cleanText(quotationNumber, 40),
    status: input.status,
    quotationDate: cleanText(input.quotationDate || todayIso(), 30),
    validUntil: cleanText(input.validUntil || addDaysIso(todayIso(), 7), 30),
    customerId: cleanText(input.customerId, 128),
    customerSnapshot: input.customerSnapshot,
    tourDetails: input.tourDetails,
    safariItems: sanitizeSafari,
    accommodationItems: sanitizeAccom,
    extraPersonDetails: input.extraPersonDetails,
    additionalServices: sanitizeServices,
    pricingSummary: input.pricingSummary,
    convertedInvoiceId: input.convertedInvoiceId || '',
    convertedInvoiceNumber: input.convertedInvoiceNumber || '',
    createdByUid: actor.uid,
    createdByName: cleanText(actor.displayName || actor.email, 120),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'quotations', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity('quotation_created', 'quotation', id, payload.quotationNumber, `Created quotation ${payload.quotationNumber} for ${payload.customerSnapshot.name}`, actor);
    } else {
      await updateDoc(doc(db, 'quotations', id), {
        status: payload.status,
        quotationDate: payload.quotationDate,
        validUntil: payload.validUntil,
        customerId: payload.customerId,
        customerSnapshot: payload.customerSnapshot,
        tourDetails: payload.tourDetails,
        safariItems: payload.safariItems,
        accommodationItems: payload.accommodationItems,
        extraPersonDetails: payload.extraPersonDetails,
        additionalServices: payload.additionalServices,
        pricingSummary: payload.pricingSummary,
        updatedAt: serverTimestamp(),
      });
      await logActivity('quotation_updated', 'quotation', id, payload.quotationNumber, `Updated quotation ${payload.quotationNumber}`, actor);
    }

    if (actor.role === 'admin' && internalLedgerInput) {
      const totalInternalCost =
        internalLedgerInput.safariInternalCost +
        internalLedgerInput.resortInternalCost +
        internalLedgerInput.serviceInternalCost;
      const totalSellingPrice = payload.pricingSummary.taxableAmount;
      const netProfit = totalSellingPrice - totalInternalCost;
      const profitMarginPercent =
        totalSellingPrice > 0 ? Number(((netProfit / totalSellingPrice) * 100).toFixed(2)) : 0;

      const ledgerData: FinancialLedger = {
        id,
        referenceType: 'quotation',
        referenceId: id,
        referenceNumber: payload.quotationNumber,
        customerId: payload.customerId,
        customerName: payload.customerSnapshot.name,
        tourStartDate: payload.tourDetails.startDate,
        safariInternalCost: internalLedgerInput.safariInternalCost,
        safariSellingPrice: payload.pricingSummary.safariTotal,
        resortInternalCost: internalLedgerInput.resortInternalCost,
        resortSellingPrice: payload.pricingSummary.accommodationTotal + payload.pricingSummary.extraPersonTotal,
        serviceInternalCost: internalLedgerInput.serviceInternalCost,
        serviceSellingPrice: payload.pricingSummary.additionalServicesTotal,
        discountAmount: payload.pricingSummary.discountAmount,
        totalInternalCost,
        totalSellingPrice,
        netProfit,
        profitMarginPercent,
        safariZonesSummary: payload.safariItems.map((s) => s.zoneName).filter(Boolean).join(', ').slice(0, 300),
        resortsSummary: payload.accommodationItems.map((a) => a.resortName).filter(Boolean).join(', ').slice(0, 300),
      };

      const ledgerRef = doc(db, 'financialLedgers', id);
      const existingLedger = await getDoc(ledgerRef);
      if (existingLedger.exists()) {
        await updateDoc(ledgerRef, { ...ledgerData, updatedAt: serverTimestamp() });
      } else {
        await setDoc(ledgerRef, { ...ledgerData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
    }

    return payload;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `quotations/${id}`);
  }
}

export async function updateQuotationStatus(
  quotationId: string,
  quotationNumber: string,
  status: QuotationStatus,
  actor: AppUser,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'quotations', quotationId), {
      status,
      updatedAt: serverTimestamp(),
    });
    await logActivity('quotation_status', 'quotation', quotationId, quotationNumber, `Marked ${quotationNumber} as ${status}`, actor);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quotations/${quotationId}`);
  }
}

export async function deleteQuotationDraft(
  quotationId: string,
  quotationNumber: string,
  actor: AppUser,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'quotations', quotationId));
    await logActivity('quotation_deleted', 'quotation', quotationId, quotationNumber, `Deleted draft quotation ${quotationNumber}`, actor);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `quotations/${quotationId}`);
  }
}

// Convert Quotation -> Invoice atomically
export async function convertQuotationToInvoice(
  quotation: Quotation,
  actor: AppUser,
): Promise<Invoice> {
  if (quotation.convertedInvoiceId) {
    const existingSnap = await getDoc(doc(db, 'invoices', quotation.convertedInvoiceId));
    if (existingSnap.exists()) {
      return existingSnap.data() as Invoice;
    }
  }

  const invoiceId = generateSafeId('inv');
  const invoiceNumber = await nextSequence('invoices', 'TOS-INV');
  const today = todayIso();
  const grandTotal = Number(quotation.pricingSummary.grandTotal || 0);
  const advancePaid = Number(quotation.pricingSummary.advancePayment || 0);
  const outstandingBalance = Math.max(0, grandTotal - advancePaid);
  const paymentStatus =
    outstandingBalance <= 0 && grandTotal > 0
      ? 'Fully Paid'
      : advancePaid > 0
        ? 'Partially Paid'
        : 'Unpaid';

  const invoicePayload: Invoice = {
    id: invoiceId,
    invoiceNumber,
    quotationId: quotation.id,
    quotationNumber: quotation.quotationNumber,
    invoiceDate: today,
    dueDate: quotation.tourDetails.startDate || addDaysIso(today, 7),
    customerId: quotation.customerId,
    customerSnapshot: quotation.customerSnapshot,
    tourDetails: quotation.tourDetails,
    safariItems: quotation.safariItems,
    accommodationItems: quotation.accommodationItems,
    extraPersonDetails: quotation.extraPersonDetails,
    additionalServices: quotation.additionalServices,
    pricingSummary: quotation.pricingSummary,
    totalPaid: advancePaid,
    outstandingBalance,
    paymentStatus,
    notes: quotation.tourDetails.remarks || '',
    createdByUid: actor.uid,
    createdByName: cleanText(actor.displayName || actor.email, 120),
  };

  try {
    await runTransaction(db, async (tx) => {
      const qRef = doc(db, 'quotations', quotation.id);
      const qSnap = await tx.get(qRef);
      if (!qSnap.exists()) throw new Error('Quotation no longer exists.');
      const invRef = doc(db, 'invoices', invoiceId);
      tx.set(invRef, {
        ...invoicePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.update(qRef, {
        status: 'Converted to Invoice',
        convertedInvoiceId: invoiceId,
        convertedInvoiceNumber: invoiceNumber,
        updatedAt: serverTimestamp(),
      });
    });

    await logActivity(
      'invoice_created',
      'invoice',
      invoiceId,
      invoiceNumber,
      `Converted ${quotation.quotationNumber} into Invoice ${invoiceNumber}`,
      actor,
    );
    return invoicePayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invoices/${invoiceId}`);
  }
}

export async function fetchInvoices(): Promise<Invoice[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'invoices'), orderBy('createdAt', 'desc'), limit(250)),
    );
    return snap.docs.map((d) => d.data() as Invoice);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'invoices');
  }
}

export async function createDirectInvoice(
  input: Omit<Invoice, 'id' | 'invoiceNumber' | 'totalPaid' | 'outstandingBalance' | 'paymentStatus' | 'createdByUid' | 'createdByName' | 'createdAt' | 'updatedAt'>,
  actor: AppUser,
): Promise<Invoice> {
  const invoiceId = generateSafeId('inv');
  const invoiceNumber = await nextSequence('invoices', 'TOS-INV');
  const grandTotal = Number(input.pricingSummary.grandTotal || 0);
  const advancePaid = Number(input.pricingSummary.advancePayment || 0);
  const outstandingBalance = Math.max(0, grandTotal - advancePaid);
  const paymentStatus =
    outstandingBalance <= 0 && grandTotal > 0
      ? 'Fully Paid'
      : advancePaid > 0
        ? 'Partially Paid'
        : 'Unpaid';

  const payload: Invoice = {
    ...input,
    id: invoiceId,
    invoiceNumber,
    totalPaid: advancePaid,
    outstandingBalance,
    paymentStatus,
    createdByUid: actor.uid,
    createdByName: cleanText(actor.displayName || actor.email, 120),
  };

  try {
    await setDoc(doc(db, 'invoices', invoiceId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity('invoice_created', 'invoice', invoiceId, invoiceNumber, `Created direct invoice ${invoiceNumber}`, actor);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invoices/${invoiceId}`);
  }
}

// Payments
export async function fetchPayments(): Promise<Payment[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'payments'), orderBy('createdAt', 'desc'), limit(300)),
    );
    return snap.docs.map((d) => d.data() as Payment);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payments');
  }
}

export async function recordInvoicePayment(
  params: {
    invoice: Invoice;
    paymentDate: string;
    amount: number;
    mode: PaymentMode;
    transactionRef: string;
    remarks: string;
    isRefund: boolean;
  },
  actor: AppUser,
): Promise<Payment> {
  const paymentId = generateSafeId('pay');
  const receiptNumber = await nextSequence('payments', 'TOS-RCP');
  const { invoice, paymentDate, amount, mode, transactionRef, remarks, isRefund } = params;

  const paymentPayload: Payment = {
    id: paymentId,
    receiptNumber,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    customerId: invoice.customerId,
    customerName: invoice.customerSnapshot.name,
    paymentDate: cleanText(paymentDate || todayIso(), 30),
    amount: Number(amount),
    mode,
    transactionRef: cleanText(transactionRef, 120),
    remarks: cleanText(remarks, 500),
    isRefund: Boolean(isRefund),
    createdByUid: actor.uid,
    createdByName: cleanText(actor.displayName || actor.email, 120),
  };

  try {
    // Find any linked booking before transaction so we can update it atomically
    const linkedBookingsSnap = await getDocs(
      query(collection(db, 'bookings'), where('invoiceId', '==', invoice.id), limit(3)),
    );

    await runTransaction(db, async (tx) => {
      const invRef = doc(db, 'invoices', invoice.id);
      const invSnap = await tx.get(invRef);
      if (!invSnap.exists()) throw new Error('Invoice not found.');
      const currentInv = invSnap.data() as Invoice;

      const grandTotal = Number(currentInv.pricingSummary.grandTotal || 0);
      const nextPaid = isRefund
        ? Math.max(0, Number(currentInv.totalPaid || 0) - amount)
        : Number(currentInv.totalPaid || 0) + amount;
      const nextBalance = Math.max(0, grandTotal - nextPaid);
      const nextStatus =
        isRefund && nextPaid === 0
          ? 'Refunded'
          : nextBalance <= 0 && grandTotal > 0
            ? 'Fully Paid'
            : nextPaid > 0
              ? 'Partially Paid'
              : 'Unpaid';

      tx.set(doc(db, 'payments', paymentId), {
        ...paymentPayload,
        createdAt: serverTimestamp(),
      });
      tx.update(invRef, {
        totalPaid: nextPaid,
        outstandingBalance: nextBalance,
        paymentStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });

      linkedBookingsSnap.docs.forEach((bDoc) => {
        const bData = bDoc.data() as Booking;
        let nextBookingStatus = bData.status;
        if (bData.status !== 'Cancelled' && bData.status !== 'Completed') {
          if (nextStatus === 'Fully Paid') nextBookingStatus = 'Fully Paid';
          else if (nextStatus === 'Partially Paid') nextBookingStatus = 'Partially Paid';
        }
        tx.update(bDoc.ref, {
          advanceAmount: nextPaid,
          balanceAmount: nextBalance,
          status: nextBookingStatus,
          updatedAt: serverTimestamp(),
        });
      });
    });

    await logActivity(
      isRefund ? 'payment_refund' : 'payment_received',
      'payment',
      paymentId,
      receiptNumber,
      `${isRefund ? 'Refunded' : 'Received'} INR ${amount} for ${invoice.invoiceNumber}`,
      actor,
    );
    return paymentPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payments/${paymentId}`);
  }
}

// Bookings & Reminders Sync
export async function fetchBookings(): Promise<{
  bookings: Booking[];
  bookingHistory: BookingHistory[];
}> {
  try {
    const [bSnap, hSnap] = await Promise.all([
      getDocs(query(collection(db, 'bookings'), orderBy('createdAt', 'desc'), limit(250))),
      getDocs(query(collection(db, 'bookingHistory'), orderBy('changedAt', 'desc'), limit(200))),
    ]);
    return {
      bookings: bSnap.docs.map((d) => d.data() as Booking),
      bookingHistory: hSnap.docs.map((d) => d.data() as BookingHistory),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'bookings');
  }
}

export async function saveBooking(
  input: Omit<Booking, 'id' | 'bookingCode' | 'createdByUid' | 'createdByName' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    bookingCode?: string;
    previousStatus?: string;
  },
  company: CompanySettings,
  actor: AppUser,
): Promise<Booking> {
  const isNew = !input.id;
  const id = input.id || generateSafeId('bkg');
  const bookingCode = input.bookingCode || (await nextSequence('bookings', 'TOS-BKG'));
  const isConfirmed = ['Confirmed', 'Partially Paid', 'Fully Paid'].includes(input.status);
  const confirmedAt =
    input.confirmedAt || (isConfirmed ? new Date().toISOString() : '');

  const payload: Booking = {
    id,
    bookingCode: cleanText(bookingCode, 40),
    customerId: cleanText(input.customerId, 128),
    customerName: cleanText(input.customerName, 160),
    customerEmail: cleanText(input.customerEmail, 160),
    customerMobile: cleanText(input.customerMobile, 30),
    customerWhatsapp: cleanText(input.customerWhatsapp, 30),
    quotationId: cleanText(input.quotationId, 128),
    quotationNumber: cleanText(input.quotationNumber, 40),
    invoiceId: cleanText(input.invoiceId, 128),
    invoiceNumber: cleanText(input.invoiceNumber, 40),
    tourStartDate: cleanText(input.tourStartDate, 30),
    tourEndDate: cleanText(input.tourEndDate, 30),
    adults: Number(input.adults || 0),
    children: Number(input.children || 0),
    totalGuests: Number(input.totalGuests || 0),
    safariEntries: input.safariEntries || [],
    accommodationEntries: input.accommodationEntries || [],
    totalAmount: Number(input.totalAmount || 0),
    advanceAmount: Number(input.advanceAmount || 0),
    balanceAmount: Number(input.balanceAmount || 0),
    status: input.status,
    remarks: cleanText(input.remarks, 1000),
    confirmedAt,
    createdByUid: actor.uid,
    createdByName: cleanText(actor.displayName || actor.email, 120),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'bookings', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'bookings', id), {
        customerId: payload.customerId,
        customerName: payload.customerName,
        customerEmail: payload.customerEmail,
        customerMobile: payload.customerMobile,
        customerWhatsapp: payload.customerWhatsapp,
        quotationId: payload.quotationId,
        quotationNumber: payload.quotationNumber,
        invoiceId: payload.invoiceId,
        invoiceNumber: payload.invoiceNumber,
        tourStartDate: payload.tourStartDate,
        tourEndDate: payload.tourEndDate,
        adults: payload.adults,
        children: payload.children,
        totalGuests: payload.totalGuests,
        safariEntries: payload.safariEntries,
        accommodationEntries: payload.accommodationEntries,
        totalAmount: payload.totalAmount,
        advanceAmount: payload.advanceAmount,
        balanceAmount: payload.balanceAmount,
        status: payload.status,
        remarks: payload.remarks,
        confirmedAt: payload.confirmedAt,
        updatedAt: serverTimestamp(),
      });
    }

    if (isNew || input.previousStatus !== payload.status) {
      const histId = generateSafeId('bh');
      await setDoc(doc(db, 'bookingHistory', histId), {
        id: histId,
        bookingId: id,
        bookingCode: payload.bookingCode,
        previousStatus: cleanText(input.previousStatus || 'New', 60),
        newStatus: payload.status,
        note: cleanText(payload.remarks || `Status set to ${payload.status}`, 500),
        changedByUid: actor.uid,
        changedByName: cleanText(actor.displayName || actor.email, 120),
        changedAt: serverTimestamp(),
      });
    }

    // Update Firestore TourReminderSettings & sync with Express background scheduler
    await syncBookingReminderToFirestoreAndServer(payload, company);

    await logActivity(
      isNew ? 'booking_created' : 'booking_updated',
      'booking',
      id,
      payload.bookingCode,
      `${isNew ? 'Created' : 'Updated'} booking ${payload.bookingCode} (${payload.status})`,
      actor,
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `bookings/${id}`);
  }
}

export async function syncBookingReminderToFirestoreAndServer(
  booking: Booking,
  company: CompanySettings,
): Promise<void> {
  const daysBefore = company.reminderDaysBefore || 3;
  const scheduledDate = addDaysIso(booking.tourStartDate, -daysBefore);
  const today = todayIso();
  const isConfirmed = ['Confirmed', 'Partially Paid', 'Fully Paid'].includes(booking.status);
  const isLate = scheduledDate < today && booking.tourStartDate >= today;

  if (isConfirmed || booking.status === 'Cancelled') {
    const reminderRef = doc(db, 'tourReminders', booking.id);
    const existingSnap = await getDoc(reminderRef).catch(() => null);
    const existing = existingSnap?.exists() ? (existingSnap.data() as TourReminderSetting) : null;

    let emailStatus: TourReminderSetting['emailStatus'] = 'Scheduled';
    let errorMessage = '';
    if (booking.status === 'Cancelled') {
      emailStatus = existing?.emailStatus === 'Sent' ? 'Sent' : 'Cancelled';
      errorMessage = emailStatus === 'Cancelled' ? 'Booking cancelled' : '';
    } else if (existing?.emailStatus === 'Sent' && existing.tourStartDate === booking.tourStartDate) {
      emailStatus = 'Sent';
    } else if (!booking.customerEmail || !booking.customerEmail.includes('@')) {
      emailStatus = 'Skipped';
      errorMessage = 'Customer email address is missing.';
    }

    await setDoc(reminderRef, {
      id: booking.id,
      bookingId: booking.id,
      bookingCode: booking.bookingCode,
      customerId: booking.customerId,
      customerName: booking.customerName,
      emailAddress: booking.customerEmail || '',
      tourStartDate: booking.tourStartDate,
      scheduledDate,
      reminderType: isLate ? 'late_booking' : '3_day_welcome',
      emailStatus,
      sentAt: emailStatus === 'Sent' ? existing?.sentAt || '' : '',
      errorMessage,
      lateBookingFlag: isLate,
      updatedAt: serverTimestamp(),
    });
  }

  // Push to server-side background scheduler so emails send automatically even when browser closes
  try {
    await authFetch('/api/email/sync-bookings', {
      method: 'POST',
      body: JSON.stringify({
        bookings: [
          {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            customerId: booking.customerId,
            customerName: booking.customerName,
            emailAddress: booking.customerEmail,
            tourStartDate: booking.tourStartDate,
            tourEndDate: booking.tourEndDate,
            adults: booking.adults,
            children: booking.children,
            totalGuests: booking.totalGuests,
            safariEntries: booking.safariEntries.map((s) => ({
              safariDate: s.safariDate,
              zoneName: s.zoneName,
              shift: s.shift,
              gypsyCount: s.gypsyCount,
            })),
            accommodationEntries: booking.accommodationEntries.map((a) => ({
              resortName: a.resortName,
              roomCategory: a.roomCategory,
              checkInDate: a.checkInDate,
              checkOutDate: a.checkOutDate,
              roomsCount: a.roomsCount,
              villasCount: a.villasCount,
              mealPlan: a.mealPlan,
            })),
            status: booking.status,
          },
        ],
        agencyBrand: {
          agencyName: company.agencyName,
          contactNumber: company.contactNumber,
          whatsappNumber: company.whatsappNumber,
          emailAddress: company.emailAddress,
          website: company.website,
          officeAddress: company.officeAddress,
        },
      }),
    });
  } catch (err) {
    console.warn('Background scheduler sync skipped:', err);
  }
}

export async function fetchEmailDashboardData(): Promise<{
  reminders: TourReminderSetting[];
  logs: EmailLog[];
}> {
  try {
    const [rSnap, lSnap] = await Promise.all([
      getDocs(query(collection(db, 'tourReminders'), limit(250))),
      getDocs(query(collection(db, 'emailLogs'), orderBy('createdAt', 'desc'), limit(200))),
    ]);
    return {
      reminders: rSnap.docs.map((d) => d.data() as TourReminderSetting),
      logs: lSnap.docs.map((d) => d.data() as EmailLog),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tourReminders');
  }
}

export async function persistServerEmailResultsToFirestore(
  jobs: Array<{
    bookingId: string;
    bookingCode: string;
    customerId: string;
    customerName: string;
    emailAddress: string;
    tourStartDate: string;
    scheduledDate: string;
    reminderType: '3_day_welcome' | 'late_booking' | 'manual';
    emailStatus: TourReminderSetting['emailStatus'];
    sentAt?: string;
    errorMessage?: string;
    lateBookingFlag?: boolean;
  }>,
  logs: Array<{
    id: string;
    bookingId: string;
    bookingCode: string;
    customerId: string;
    customerName: string;
    recipientEmail: string;
    subject: string;
    provider: string;
    providerMessageId?: string;
    deliveryStatus: 'Sent' | 'Failed' | 'Skipped';
    errorMessage?: string;
    sentAt?: string;
  }>,
): Promise<void> {
  try {
    for (const j of jobs) {
      if (!j.bookingId) continue;
      await setDoc(doc(db, 'tourReminders', j.bookingId), {
        id: j.bookingId,
        bookingId: j.bookingId,
        bookingCode: cleanText(j.bookingCode, 40),
        customerId: cleanText(j.customerId || j.bookingId, 128),
        customerName: cleanText(j.customerName, 160),
        emailAddress: cleanText(j.emailAddress, 160),
        tourStartDate: cleanText(j.tourStartDate, 30),
        scheduledDate: cleanText(j.scheduledDate, 30),
        reminderType: j.reminderType || '3_day_welcome',
        emailStatus: j.emailStatus,
        sentAt: cleanText(j.sentAt, 60),
        errorMessage: cleanText(j.errorMessage, 500),
        lateBookingFlag: Boolean(j.lateBookingFlag),
        updatedAt: serverTimestamp(),
      });
    }
    for (const l of logs.slice(0, 30)) {
      const safeLogId = l.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const existing = await getDoc(doc(db, 'emailLogs', safeLogId));
      if (!existing.exists()) {
        await setDoc(doc(db, 'emailLogs', safeLogId), {
          id: safeLogId,
          bookingId: cleanText(l.bookingId, 128),
          bookingCode: cleanText(l.bookingCode, 40),
          customerId: cleanText(l.customerId, 128),
          customerName: cleanText(l.customerName, 160),
          recipientEmail: cleanText(l.recipientEmail, 160),
          subject: cleanText(l.subject, 250),
          provider: cleanText(l.provider, 60),
          providerMessageId: cleanText(l.providerMessageId, 160),
          deliveryStatus: l.deliveryStatus,
          errorMessage: cleanText(l.errorMessage, 500),
          sentAt: cleanText(l.sentAt, 60),
          createdAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    console.warn('Could not sync server email logs to Firestore:', error);
  }
}

export async function fetchFinancialLedgers(): Promise<FinancialLedger[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'financialLedgers'), orderBy('createdAt', 'desc'), limit(300)),
    );
    return snap.docs.map((d) => d.data() as FinancialLedger);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'financialLedgers');
  }
}

export async function fetchActivityLogs(): Promise<ActivityLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(40)),
    );
    return snap.docs.map((d) => d.data() as ActivityLog);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'activityLogs');
  }
}

export async function updateBookingStatusOnly(
  booking: Booking,
  newStatus: BookingStatus,
  note: string,
  company: CompanySettings,
  actor: AppUser,
): Promise<void> {
  await saveBooking(
    {
      ...booking,
      status: newStatus,
      previousStatus: booking.status,
      remarks: note || booking.remarks,
    },
    company,
    actor,
  );
}
