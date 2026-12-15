export type UserRole = 'admin' | 'staff';

export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  canEditSellingPrice: boolean;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CompanySettings {
  agencyName: string;
  logoDataUrl: string;
  officeAddress: string;
  contactNumber: string;
  whatsappNumber: string;
  emailAddress: string;
  website: string;
  gstNumber: string;
  panNumber: string;
  bankAccountDetails: string;
  upiId: string;
  paymentInstructions: string;
  termsAndConditions: string;
  authorizedSignatory: string;
  defaultTaxEnabled: boolean;
  defaultTaxLabel: string;
  defaultTaxRate: number;
  reminderDaysBefore: number;
  lateBookingRule: 'pending' | 'send_immediately';
  autoRemindersEnabled: boolean;
  emailTemplateSubject: string;
  emailTemplateIntro: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface Customer {
  id: string;
  customerCode: string;
  name: string;
  mobile: string;
  whatsapp: string;
  email: string;
  address: string;
  city: string;
  state: string;
  country: string;
  gstNumber: string;
  remarks: string;
  registrationDate: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SafariShift = 'Morning' | 'Evening';

export interface SafariRate {
  id: string;
  zoneName: string;
  shift: SafariShift;
  gypsyRate: number;
  permitCharges: number;
  guideCharges: number;
  additionalCharges: number;
  sellingPrice: number;
  validFrom: string;
  validUntil: string;
  seasonCategory: string;
  remarks: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type RoomCategory =
  | 'Standard Room'
  | 'Deluxe Room'
  | 'Premium Room'
  | 'Cottage'
  | 'Villa';

export type MealPlan = 'EP' | 'CP' | 'MAP' | 'AP';
export type ResortRateType = 'Weekday' | 'Weekend' | 'Seasonal';

export interface ResortRate {
  id: string;
  resortName: string;
  resortLocation: string;
  roomCategory: RoomCategory;
  mealPlan: MealPlan;
  rateType: ResortRateType;
  ratePerNight: number;
  sellingPrice: number;
  extraAdultCharge: number;
  extraChildCharge: number;
  extraBedCharge: number;
  validFrom: string;
  validUntil: string;
  seasonCategory: string;
  remarks: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceRate {
  id: string;
  serviceName: string;
  category: string;
  description: string;
  defaultQuantity: number;
  sellingPrice: number;
  active: boolean;
  remarks: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InternalRateCost {
  id: string;
  rateType: 'safari' | 'resort' | 'service';
  internalCost: number;
  updatedAt?: unknown;
}

export interface RateHistory {
  id: string;
  rateType: 'safari' | 'resort' | 'service';
  rateId: string;
  itemLabel: string;
  previousSellingPrice: number;
  newSellingPrice: number;
  changedByUid: string;
  changedByName: string;
  changedAt?: unknown;
}

export interface CustomerSnapshot {
  customerCode: string;
  name: string;
  mobile: string;
  whatsapp: string;
  email: string;
  address: string;
  city: string;
  state: string;
  country: string;
  gstNumber: string;
}

export interface TourDetails {
  startDate: string;
  endDate: string;
  days: number;
  nights: number;
  adults: number;
  children: number;
  totalPersons: number;
  specialRequirements: string;
  remarks: string;
}

export interface QuotationSafariItem {
  id: string;
  rateId?: string;
  safariDate: string;
  shift: SafariShift;
  zoneName: string;
  gypsyCount: number;
  personsCount: number;
  gypsyRate: number;
  permitCharges: number;
  guideCharges: number;
  additionalCharges: number;
  defaultUnitPrice: number;
  appliedUnitPrice: number;
  rateSource: 'rate_master' | 'custom';
  isCustomRate: boolean;
  internalUnitCost?: number;
  totalAmount: number;
}

export interface QuotationAccommodationItem {
  id: string;
  rateId?: string;
  resortName: string;
  resortLocation: string;
  roomCategory: RoomCategory;
  unitType: 'Room' | 'Villa';
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  roomsCount: number;
  villasCount: number;
  guestsPerRoom: number;
  mealPlan: MealPlan;
  defaultRatePerNight: number;
  ratePerNight: number;
  extraAdultCount: number;
  extraAdultCharge: number;
  extraChildCount: number;
  extraChildCharge: number;
  extraBedCount: number;
  extraBedCharge: number;
  additionalMealCharges: number;
  rateSource: 'rate_master' | 'custom';
  isCustomRate: boolean;
  internalUnitCost?: number;
  totalAmount: number;
}

export interface ExtraPersonDetails {
  extraAdults: number;
  extraChildren: number;
  extraAdultRate: number;
  extraChildRate: number;
  extraBedCount: number;
  extraBedRate: number;
  additionalMealCharges: number;
  totalAmount: number;
}

export interface AdditionalServiceItem {
  id: string;
  rateId?: string;
  serviceName: string;
  description: string;
  quantity: number;
  defaultRate: number;
  rate: number;
  rateSource: 'rate_master' | 'custom';
  isCustomRate: boolean;
  internalUnitCost?: number;
  totalAmount: number;
}

export interface PricingSummary {
  safariTotal: number;
  accommodationTotal: number;
  extraPersonTotal: number;
  additionalServicesTotal: number;
  subtotal: number;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  discountAmount: number;
  taxableAmount: number;
  taxEnabled: boolean;
  taxLabel: string;
  taxRate: number;
  taxAmount: number;
  grandTotal: number;
  advancePayment: number;
  balanceAmount: number;
  hasCustomRates: boolean;
}

export type QuotationStatus =
  | 'Draft'
  | 'Sent'
  | 'Pending'
  | 'Accepted'
  | 'Rejected'
  | 'Expired'
  | 'Converted to Invoice';

export interface Quotation {
  id: string;
  quotationNumber: string;
  status: QuotationStatus;
  quotationDate: string;
  validUntil: string;
  customerId: string;
  customerSnapshot: CustomerSnapshot;
  tourDetails: TourDetails;
  safariItems: QuotationSafariItem[];
  accommodationItems: QuotationAccommodationItem[];
  extraPersonDetails: ExtraPersonDetails;
  additionalServices: AdditionalServiceItem[];
  pricingSummary: PricingSummary;
  convertedInvoiceId?: string;
  convertedInvoiceNumber?: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PaymentStatus = 'Unpaid' | 'Partially Paid' | 'Fully Paid' | 'Refunded';

export interface Invoice {
  id: string;
  invoiceNumber: string;
  quotationId?: string;
  quotationNumber?: string;
  invoiceDate: string;
  dueDate: string;
  customerId: string;
  customerSnapshot: CustomerSnapshot;
  tourDetails: TourDetails;
  safariItems: QuotationSafariItem[];
  accommodationItems: QuotationAccommodationItem[];
  extraPersonDetails: ExtraPersonDetails;
  additionalServices: AdditionalServiceItem[];
  pricingSummary: PricingSummary;
  totalPaid: number;
  outstandingBalance: number;
  paymentStatus: PaymentStatus;
  notes: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PaymentMode = 'Cash' | 'UPI' | 'Bank Transfer' | 'Credit/Debit Card' | 'Other';

export interface Payment {
  id: string;
  receiptNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  paymentDate: string;
  amount: number;
  mode: PaymentMode;
  transactionRef: string;
  remarks: string;
  isRefund: boolean;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
}

export type BookingStatus =
  | 'New Enquiry'
  | 'Quotation Sent'
  | 'Confirmation Pending'
  | 'Confirmed'
  | 'Partially Paid'
  | 'Fully Paid'
  | 'Completed'
  | 'Cancelled';

export interface Booking {
  id: string;
  bookingCode: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerMobile: string;
  customerWhatsapp: string;
  quotationId?: string;
  quotationNumber?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  tourStartDate: string;
  tourEndDate: string;
  adults: number;
  children: number;
  totalGuests: number;
  safariEntries: QuotationSafariItem[];
  accommodationEntries: QuotationAccommodationItem[];
  totalAmount: number;
  advanceAmount: number;
  balanceAmount: number;
  status: BookingStatus;
  remarks: string;
  confirmedAt?: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BookingHistory {
  id: string;
  bookingId: string;
  bookingCode: string;
  previousStatus: string;
  newStatus: string;
  note: string;
  changedByUid: string;
  changedByName: string;
  changedAt?: unknown;
}

export interface FinancialLedger {
  id: string;
  referenceType: 'quotation' | 'invoice' | 'booking';
  referenceId: string;
  referenceNumber: string;
  customerId: string;
  customerName: string;
  tourStartDate: string;
  safariInternalCost: number;
  safariSellingPrice: number;
  resortInternalCost: number;
  resortSellingPrice: number;
  serviceInternalCost: number;
  serviceSellingPrice: number;
  discountAmount: number;
  totalInternalCost: number;
  totalSellingPrice: number;
  netProfit: number;
  profitMarginPercent: number;
  safariZonesSummary: string;
  resortsSummary: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type EmailReminderStatus = 'Scheduled' | 'Sent' | 'Failed' | 'Cancelled' | 'Skipped';

export interface TourReminderSetting {
  id: string;
  bookingId: string;
  bookingCode: string;
  customerId: string;
  customerName: string;
  emailAddress: string;
  tourStartDate: string;
  scheduledDate: string;
  reminderType: '3_day_welcome' | 'late_booking' | 'manual';
  emailStatus: EmailReminderStatus;
  sentAt?: string;
  errorMessage?: string;
  lateBookingFlag?: boolean;
  updatedAt?: unknown;
}

export interface EmailLog {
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
  createdAt?: unknown;
}

export interface ActivityLog {
  id: string;
  actionType: string;
  entityType: string;
  entityId: string;
  entityNumber: string;
  summary: string;
  actorUid: string;
  actorName: string;
  createdAt?: unknown;
}

export type AppRoute =
  | 'dashboard'
  | 'customers'
  | 'rate-master'
  | 'create-quotation'
  | 'quotations'
  | 'create-invoice'
  | 'invoices'
  | 'bookings'
  | 'payments'
  | 'email-reminders'
  | 'reports'
  | 'profit-loss'
  | 'users'
  | 'company-settings';
