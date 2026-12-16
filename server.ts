import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { createServer as createViteServer } from 'vite';
import {
  renderWelcomeEmailHtml,
  renderWelcomeEmailSubject,
  type EmailAgencyBrand,
  type EmailBookingPayload,
} from './src/lib/emailTemplate.ts';
import type {
  AppUser,
  Booking,
  BookingStatus,
  CompanySettings,
  Customer,
  FinancialLedger,
  Invoice,
  Payment,
  PaymentMode,
  Quotation,
  QuotationStatus,
  ResortRate,
  SafariRate,
  ServiceRate,
} from './src/types/domain.ts';
import {
  appendActivityLog,
  DEFAULT_COMPANY_SETTINGS,
  findUserByEmail,
  nextSequenceServer,
  readCrmStore,
  writeCrmStore,
} from './server/crmStore.ts';
import {
  authenticateSession,
  clearSessionCookie,
  createGmailStartTlsTransport,
  GMAIL_SMTP_HOST,
  GMAIL_SMTP_PORT,
  isValidEmailFormat,
  normalizeEmail,
  OTP_SENDER_EMAIL,
  requestEmailOtp,
  resolveGmailAppPassword,
  revokeSession,
  setSessionCookie,
  verifyCsrfProtection,
  verifyEmailOtp,
} from './server/otpAuth.ts';

dotenv.config();

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'email-scheduler.json');

interface AuthRequest extends Request {
  authUser?: AppUser;
}

type EmailProviderType = 'gmail_smtp' | 'resend' | 'sendgrid' | 'smtp' | 'simulation';

interface EmailProviderConfig {
  provider: EmailProviderType;
  senderName: string;
  senderEmail: string;
  replyToEmail: string;
  apiKey?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpSecure?: boolean;
  autoRemindersEnabled: boolean;
  reminderDaysBefore: number;
  lateBookingRule: 'pending' | 'send_immediately';
  emailTemplateSubject: string;
  emailTemplateIntro: string;
}

interface ScheduledJob {
  bookingId: string;
  bookingCode: string;
  customerId: string;
  customerName: string;
  emailAddress: string;
  tourStartDate: string;
  tourEndDate: string;
  adults?: number;
  children?: number;
  totalGuests: number;
  safariEntries: EmailBookingPayload['safariEntries'];
  accommodationEntries: EmailBookingPayload['accommodationEntries'];
  bookingStatus: string;
  scheduledDate: string;
  reminderType: '3_day_welcome' | 'late_booking' | 'manual';
  emailStatus: 'Scheduled' | 'Sent' | 'Failed' | 'Cancelled' | 'Skipped';
  lateBookingFlag: boolean;
  sentAt?: string;
  errorMessage?: string;
  providerMessageId?: string;
  updatedAt: string;
}

interface ServerEmailLog {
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
  sentAt: string;
  createdAt: string;
}

interface SchedulerStore {
  config: EmailProviderConfig;
  agencyBrand: EmailAgencyBrand;
  jobs: Record<string, ScheduledJob>;
  logs: ServerEmailLog[];
}

const DEFAULT_STORE: SchedulerStore = {
  config: {
    provider: process.env.RESEND_API_KEY
      ? 'resend'
      : process.env.SENDGRID_API_KEY
        ? 'sendgrid'
        : process.env.SMTP_HOST
          ? 'smtp'
          : 'gmail_smtp',
    senderName: process.env.EMAIL_FROM_NAME || 'Tadoba One Step Solution',
    senderEmail: OTP_SENDER_EMAIL,
    replyToEmail: OTP_SENDER_EMAIL,
    apiKey: '',
    smtpHost: process.env.SMTP_HOST || GMAIL_SMTP_HOST,
    smtpPort: Number(process.env.SMTP_PORT || GMAIL_SMTP_PORT),
    smtpUser: OTP_SENDER_EMAIL,
    smtpPass: '',
    smtpSecure: false,
    autoRemindersEnabled: true,
    reminderDaysBefore: 3,
    lateBookingRule: 'pending',
    emailTemplateSubject: 'Your Tadoba Wildlife Safari Adventure is Just [Days] Days Away!',
    emailTemplateIntro: '',
  },
  agencyBrand: {
    agencyName: 'Tadoba One Step Solution',
    contactNumber: '7888123670 / 7020662744',
    whatsappNumber: '7888123670',
    emailAddress: OTP_SENDER_EMAIL,
    website: '',
    officeAddress: '',
  },
  jobs: {},
  logs: [],
};

function loadStore(): SchedulerStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    if (!fs.existsSync(STORE_PATH)) {
      fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2), { encoding: 'utf8', mode: 0o600 });
      return structuredClone(DEFAULT_STORE);
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SchedulerStore> & { config?: { provider?: string } };
    const mergedConfig: EmailProviderConfig = {
      ...DEFAULT_STORE.config,
      ...(parsed.config || {}),
      provider:
        parsed.config?.provider &&
        ['gmail_smtp', 'resend', 'sendgrid', 'smtp', 'simulation'].includes(parsed.config.provider)
          ? (parsed.config.provider as EmailProviderType)
          : 'gmail_smtp',
    };
    return {
      config: mergedConfig,
      agencyBrand: { ...DEFAULT_STORE.agencyBrand, ...(parsed.agencyBrand || {}) },
      jobs: parsed.jobs || {},
      logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, 500) : [],
    };
  } catch (error) {
    console.error('Failed to load scheduler store:', error);
    return structuredClone(DEFAULT_STORE);
  }
}

function saveStore(store: SchedulerStore): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    store.logs = store.logs.slice(0, 500);
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (error) {
    console.error('Failed to save scheduler store:', error);
  }
}

function cleanStr(val: unknown, maxLen = 500): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function generateId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function todayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  date.setUTCDate(date.getUTCDate() + deltaDays);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function resolveApiKey(config: EmailProviderConfig): string {
  if (config.apiKey && config.apiKey.trim()) return config.apiKey.trim();
  if (config.provider === 'resend') return process.env.RESEND_API_KEY || '';
  if (config.provider === 'sendgrid') return process.env.SENDGRID_API_KEY || '';
  return '';
}

async function dispatchTransactionalEmail(
  config: EmailProviderConfig,
  toEmail: string,
  toName: string,
  subject: string,
  html: string,
): Promise<{ ok: boolean; providerMessageId?: string; errorMessage?: string }> {
  const senderEmail = config.senderEmail || OTP_SENDER_EMAIL;
  const senderName = config.senderName || 'Tadoba One Step Solution';
  const replyTo = config.replyToEmail || senderEmail;

  if (config.provider === 'simulation') {
    const simId = `sim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return { ok: true, providerMessageId: simId };
  }

  if (config.provider === 'gmail_smtp') {
    const pass = resolveGmailAppPassword(config.smtpPass);
    if (!pass) {
      return {
        ok: false,
        errorMessage:
          'Missing Gmail App Password. Set GMAIL_APP_PASSWORD in Settings → Secrets or Email Settings.',
      };
    }
    const transporter = createGmailStartTlsTransport(pass);
    const info = await transporter.sendMail({
      from: `"${senderName}" <${OTP_SENDER_EMAIL}>`,
      to: toEmail,
      replyTo,
      subject,
      html,
    });
    return { ok: true, providerMessageId: info.messageId };
  }

  if (config.provider === 'resend') {
    const apiKey = resolveApiKey(config);
    if (!apiKey) {
      return { ok: false, errorMessage: 'Missing Resend API key. Add it in Email Provider Settings or server environment.' };
    }
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${senderName} <${senderEmail}>`,
        to: [toEmail],
        reply_to: replyTo,
        subject,
        html,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!resp.ok) {
      return { ok: false, errorMessage: data.message || `Resend returned HTTP ${resp.status}` };
    }
    return { ok: true, providerMessageId: data.id || `resend_${Date.now()}` };
  }

  if (config.provider === 'sendgrid') {
    const apiKey = resolveApiKey(config);
    if (!apiKey) {
      return { ok: false, errorMessage: 'Missing SendGrid API key. Add it in Email Provider Settings or server environment.' };
    }
    const resp = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: toEmail, name: toName }] }],
        from: { email: senderEmail, name: senderName },
        reply_to: { email: replyTo, name: senderName },
        subject,
        content: [{ type: 'text/html', value: html }],
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return { ok: false, errorMessage: errText || `SendGrid returned HTTP ${resp.status}` };
    }
    const msgId = resp.headers.get('x-message-id') || `sg_${Date.now()}`;
    return { ok: true, providerMessageId: msgId };
  }

  if (config.provider === 'smtp') {
    const host = config.smtpHost || process.env.SMTP_HOST || GMAIL_SMTP_HOST;
    const port = Number(config.smtpPort || process.env.SMTP_PORT || GMAIL_SMTP_PORT);
    const user = config.smtpUser || process.env.SMTP_USER || OTP_SENDER_EMAIL;
    const pass = config.smtpPass || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '';
    if (!host || !user || !pass) {
      return { ok: false, errorMessage: 'Missing SMTP host, username, or password.' };
    }
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: config.smtpSecure ?? port === 465,
      requireTLS: port === 587,
      auth: { user, pass },
    });
    const info = await transporter.sendMail({
      from: `"${senderName}" <${senderEmail}>`,
      to: toEmail,
      replyTo,
      subject,
      html,
    });
    return { ok: true, providerMessageId: info.messageId };
  }

  return { ok: false, errorMessage: 'Unsupported email provider configured.' };
}

function mirrorEmailStatusToCrmStore(store: SchedulerStore): void {
  const crm = readCrmStore();
  for (const job of Object.values(store.jobs)) {
    crm.tourReminders[job.bookingId] = {
      id: job.bookingId,
      bookingId: job.bookingId,
      bookingCode: job.bookingCode,
      customerId: job.customerId,
      customerName: job.customerName,
      emailAddress: job.emailAddress,
      tourStartDate: job.tourStartDate,
      scheduledDate: job.scheduledDate,
      reminderType: job.reminderType,
      emailStatus: job.emailStatus,
      sentAt: job.sentAt || '',
      errorMessage: job.errorMessage || '',
      lateBookingFlag: job.lateBookingFlag,
      updatedAt: job.updatedAt,
    };
  }
  const existingLogIds = new Set(crm.emailLogs.map((l) => l.id));
  for (const log of store.logs.slice(0, 60)) {
    if (!existingLogIds.has(log.id)) {
      crm.emailLogs.unshift({
        id: log.id,
        bookingId: log.bookingId,
        bookingCode: log.bookingCode,
        customerId: log.customerId,
        customerName: log.customerName,
        recipientEmail: log.recipientEmail,
        subject: log.subject,
        provider: log.provider,
        providerMessageId: log.providerMessageId,
        deliveryStatus: log.deliveryStatus,
        errorMessage: log.errorMessage,
        sentAt: log.sentAt,
        createdAt: log.createdAt,
      });
    }
  }
  writeCrmStore(crm);
}

async function sendJobEmail(
  store: SchedulerStore,
  job: ScheduledJob,
  manualOverride = false,
): Promise<{ status: 'Sent' | 'Failed' | 'Skipped'; log: ServerEmailLog }> {
  const nowIso = new Date().toISOString();
  const subject = renderWelcomeEmailSubject(
    job,
    store.config.emailTemplateSubject,
    store.config.reminderDaysBefore || 3,
  );

  if (!job.emailAddress || !job.emailAddress.includes('@')) {
    job.emailStatus = 'Skipped';
    job.errorMessage = 'Customer email address is missing or invalid.';
    job.updatedAt = nowIso;
    const log: ServerEmailLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      bookingId: job.bookingId,
      bookingCode: job.bookingCode,
      customerId: job.customerId,
      customerName: job.customerName,
      recipientEmail: job.emailAddress || '(missing)',
      subject,
      provider: store.config.provider,
      deliveryStatus: 'Skipped',
      errorMessage: job.errorMessage,
      sentAt: '',
      createdAt: nowIso,
    };
    store.logs.unshift(log);
    return { status: 'Skipped', log };
  }

  const html = renderWelcomeEmailHtml(job, store.agencyBrand, store.config.emailTemplateIntro);
  try {
    const result = await dispatchTransactionalEmail(
      store.config,
      job.emailAddress,
      job.customerName,
      subject,
      html,
    );
    if (result.ok) {
      job.emailStatus = 'Sent';
      job.sentAt = nowIso;
      job.errorMessage = '';
      job.providerMessageId = result.providerMessageId || '';
      if (manualOverride) {
        job.reminderType = 'manual';
      }
      job.updatedAt = nowIso;

      const log: ServerEmailLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        bookingId: job.bookingId,
        bookingCode: job.bookingCode,
        customerId: job.customerId,
        customerName: job.customerName,
        recipientEmail: job.emailAddress,
        subject,
        provider: store.config.provider,
        providerMessageId: job.providerMessageId,
        deliveryStatus: 'Sent',
        sentAt: nowIso,
        createdAt: nowIso,
      };
      store.logs.unshift(log);
      return { status: 'Sent', log };
    } else {
      job.emailStatus = 'Failed';
      job.errorMessage = result.errorMessage || 'Email delivery failed';
      job.updatedAt = nowIso;

      const log: ServerEmailLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        bookingId: job.bookingId,
        bookingCode: job.bookingCode,
        customerId: job.customerId,
        customerName: job.customerName,
        recipientEmail: job.emailAddress,
        subject,
        provider: store.config.provider,
        deliveryStatus: 'Failed',
        errorMessage: job.errorMessage,
        sentAt: '',
        createdAt: nowIso,
      };
      store.logs.unshift(log);
      return { status: 'Failed', log };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected email delivery error';
    job.emailStatus = 'Failed';
    job.errorMessage = message;
    job.updatedAt = nowIso;

    const log: ServerEmailLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      bookingId: job.bookingId,
      bookingCode: job.bookingCode,
      customerId: job.customerId,
      customerName: job.customerName,
      recipientEmail: job.emailAddress,
      subject,
      provider: store.config.provider,
      deliveryStatus: 'Failed',
      errorMessage: message,
      sentAt: '',
      createdAt: nowIso,
    };
    store.logs.unshift(log);
    return { status: 'Failed', log };
  }
}

async function runDailySchedulerPass(forceIgnoreAutoToggle = false): Promise<{
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
}> {
  const store = loadStore();
  if (!store.config.autoRemindersEnabled && !forceIgnoreAutoToggle) {
    return { processed: 0, sent: 0, failed: 0, skipped: 0 };
  }

  const today = todayDateString();
  let processed = 0;
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const job of Object.values(store.jobs)) {
    const isConfirmed = ['Confirmed', 'Partially Paid', 'Fully Paid'].includes(job.bookingStatus);
    if (!isConfirmed) continue;
    if (job.emailStatus !== 'Scheduled') continue;
    if (job.lateBookingFlag && store.config.lateBookingRule === 'pending') continue;
    if (job.scheduledDate <= today && job.tourStartDate >= today) {
      processed += 1;
      const res = await sendJobEmail(store, job, false);
      if (res.status === 'Sent') sent += 1;
      if (res.status === 'Failed') failed += 1;
      if (res.status === 'Skipped') skipped += 1;
    }
  }

  if (processed > 0) {
    saveStore(store);
    mirrorEmailStatusToCrmStore(store);
  }
  return { processed, sent, failed, skipped };
}

const requireAuth = (req: AuthRequest, res: Response, next: NextFunction): void => {
  const { user } = authenticateSession(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized: Please verify your email OTP to continue.' });
    return;
  }
  req.authUser = user;
  next();
};

const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.authUser) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden: Administrator access required.' });
    return;
  }
  next();
};

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const LARGE_PAYLOAD_PATHS = new Set(['/api/pdf/prepare', '/api/email/send-pdf']);
  const defaultJsonParser = express.json({ limit: '2mb' });
  app.use((req, res, next) => {
    if (LARGE_PAYLOAD_PATHS.has(req.path)) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  // CSRF check for state-changing API routes
  app.use('/api', (req, res, next) => {
    if (!verifyCsrfProtection(req)) {
      res.status(403).json({ error: 'Forbidden: Cross-site request blocked.' });
      return;
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // Health & OTP Authentication Routes
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'tadoba-one-step-solution', authMode: 'gmail-otp' });
  });

  app.post('/api/auth/otp/request', async (req, res) => {
    const { email } = (req.body || {}) as { email?: string };
    const emailStore = loadStore();
    const result = await requestEmailOtp({
      emailRaw: email,
      ip: req.ip || 'unknown',
      storeSmtpPassFallback: emailStore.config.smtpPass,
    });
    if (!result.ok) {
      res.status(result.status).json({
        ok: false,
        error: result.error,
        setupRequired: Boolean(result.setupRequired),
        cooldownSeconds: result.cooldownSeconds,
      });
      return;
    }
    res.json({
      ok: true,
      message: result.message,
      cooldownSeconds: result.cooldownSeconds,
      expiresInSeconds: result.expiresInSeconds,
    });
  });

  app.post('/api/auth/otp/verify', (req, res) => {
    const { email, otp } = (req.body || {}) as { email?: string; otp?: string };
    const result = verifyEmailOtp({ emailRaw: email, otpRaw: otp });
    if (!result.ok || !result.user || !result.sessionToken) {
      res.status(result.status).json({
        ok: false,
        error: result.error,
        attemptsRemaining: result.attemptsRemaining,
      });
      return;
    }
    setSessionCookie(req, res, result.sessionToken);
    res.json({
      ok: true,
      user: result.user,
      expiresAt: result.expiresAt,
    });
  });

  app.get('/api/auth/session', (req, res) => {
    const { user, expiresAt } = authenticateSession(req);
    if (!user) {
      res.status(401).json({ authenticated: false });
      return;
    }
    res.json({
      authenticated: true,
      user,
      expiresAt,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    revokeSession(req);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Authenticated CRM Workspace Data Routes
  // ---------------------------------------------------------------------------
  app.get('/api/data/bootstrap', requireAuth, (req: AuthRequest, res) => {
    const store = readCrmStore();
    const actor = req.authUser!;
    const isAdmin = actor.role === 'admin';

    const internalCosts: Record<string, number> = {};
    if (isAdmin) {
      for (const entry of Object.values(store.internalRateCosts)) {
        internalCosts[entry.id] = Number(entry.internalCost || 0);
      }
    }

    res.json({
      companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...store.companySettings },
      customers: Object.values(store.customers).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
      safariRates: Object.values(store.safariRates),
      resortRates: Object.values(store.resortRates),
      serviceRates: Object.values(store.serviceRates),
      internalCosts,
      rateHistory: isAdmin ? store.rateHistory.slice(0, 100) : [],
      quotations: Object.values(store.quotations).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
      invoices: Object.values(store.invoices).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
      payments: Object.values(store.payments).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
      bookings: Object.values(store.bookings).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
      bookingHistory: store.bookingHistory.slice(0, 200),
      reminders: Object.values(store.tourReminders),
      emailLogs: store.emailLogs.slice(0, 200),
      activityLogs: store.activityLogs.slice(0, 40),
      users: isAdmin ? Object.values(store.users) : [],
      ledgers: isAdmin
        ? Object.values(store.financialLedgers).sort((a, b) =>
            String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
          )
        : [],
    });
  });

  app.get('/api/data/users', requireAuth, requireAdmin, (_req, res) => {
    const store = readCrmStore();
    res.json({ users: Object.values(store.users) });
  });

  app.post('/api/data/users', requireAuth, requireAdmin, (req: AuthRequest, res) => {
    const body = (req.body || {}) as {
      email?: string;
      displayName?: string;
      role?: 'admin' | 'staff';
      canEditSellingPrice?: boolean;
      active?: boolean;
    };
    const email = normalizeEmail(body.email);
    if (!isValidEmailFormat(email)) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    const store = readCrmStore();
    if (findUserByEmail(store, email)) {
      res.status(409).json({ error: 'A user with this email address already exists.' });
      return;
    }
    const uid = generateId('usr');
    const role = body.role === 'admin' ? 'admin' : 'staff';
    const now = new Date().toISOString();
    const newUser: AppUser = {
      uid,
      email,
      displayName: cleanStr(body.displayName || email.split('@')[0], 120),
      role,
      canEditSellingPrice: role === 'admin' ? true : Boolean(body.canEditSellingPrice),
      active: body.active !== false,
      createdAt: now,
      updatedAt: now,
    };
    store.users[uid] = newUser;
    appendActivityLog(
      store,
      'user_created',
      'user',
      uid,
      email,
      `Registered portal user ${email} (${role})`,
      req.authUser!,
    );
    writeCrmStore(store);
    res.json({ user: newUser });
  });

  app.patch('/api/data/users/:uid', requireAuth, requireAdmin, (req: AuthRequest, res) => {
    const uid = cleanStr(req.params.uid, 128);
    const store = readCrmStore();
    const target = store.users[uid];
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const body = (req.body || {}) as Partial<
      Pick<AppUser, 'role' | 'canEditSellingPrice' | 'active' | 'displayName'>
    >;
    const isSelf = target.uid === req.authUser!.uid;
    const nextRole = isSelf
      ? target.role
      : body.role === 'admin' || body.role === 'staff'
        ? body.role
        : target.role;
    const updated: AppUser = {
      ...target,
      displayName:
        typeof body.displayName === 'string'
          ? cleanStr(body.displayName, 120) || target.displayName
          : target.displayName,
      role: nextRole,
      canEditSellingPrice:
        nextRole === 'admin'
          ? true
          : typeof body.canEditSellingPrice === 'boolean'
            ? body.canEditSellingPrice
            : target.canEditSellingPrice,
      active: isSelf
        ? true
        : typeof body.active === 'boolean'
          ? body.active
          : target.active,
      updatedAt: new Date().toISOString(),
    };
    store.users[uid] = updated;
    writeCrmStore(store);
    res.json({ user: updated });
  });

  app.get('/api/data/company-settings', requireAuth, (_req, res) => {
    const store = readCrmStore();
    res.json({ settings: { ...DEFAULT_COMPANY_SETTINGS, ...store.companySettings } });
  });

  app.put('/api/data/company-settings', requireAuth, requireAdmin, (req: AuthRequest, res) => {
    const settings = (req.body || {}) as Partial<CompanySettings>;
    const store = readCrmStore();
    const actor = req.authUser!;
    store.companySettings = {
      ...DEFAULT_COMPANY_SETTINGS,
      ...store.companySettings,
      agencyName: cleanStr(settings.agencyName || 'Tadoba One Step Solution', 160),
      logoDataUrl: String(settings.logoDataUrl || '').slice(0, 200000),
      officeAddress: cleanStr(settings.officeAddress, 500),
      contactNumber: cleanStr(settings.contactNumber, 40),
      whatsappNumber: cleanStr(settings.whatsappNumber, 40),
      emailAddress: cleanStr(settings.emailAddress, 160),
      website: cleanStr(settings.website, 160),
      gstNumber: cleanStr(settings.gstNumber, 40),
      panNumber: cleanStr(settings.panNumber, 40),
      bankAccountDetails: cleanStr(settings.bankAccountDetails, 500),
      upiId: cleanStr(settings.upiId, 120),
      paymentInstructions: cleanStr(settings.paymentInstructions, 1500),
      termsAndConditions: cleanStr(settings.termsAndConditions, 3000),
      authorizedSignatory: cleanStr(settings.authorizedSignatory, 120),
      defaultTaxEnabled: Boolean(settings.defaultTaxEnabled),
      defaultTaxLabel: cleanStr(settings.defaultTaxLabel || 'GST', 40),
      defaultTaxRate: Number(settings.defaultTaxRate || 0),
      reminderDaysBefore: Math.max(1, Math.min(30, Number(settings.reminderDaysBefore || 3))),
      lateBookingRule:
        settings.lateBookingRule === 'send_immediately' ? 'send_immediately' : 'pending',
      autoRemindersEnabled: Boolean(settings.autoRemindersEnabled),
      emailTemplateSubject: cleanStr(settings.emailTemplateSubject, 250),
      emailTemplateIntro: cleanStr(settings.emailTemplateIntro, 1500),
      updatedBy: cleanStr(actor.displayName || actor.email, 120),
      updatedAt: new Date().toISOString(),
    };
    appendActivityLog(
      store,
      'settings_updated',
      'companySettings',
      'default',
      'SETTINGS',
      'Updated agency profile and defaults',
      actor,
    );
    writeCrmStore(store);
    res.json({ settings: store.companySettings });
  });

  app.get('/api/data/customers', requireAuth, (_req, res) => {
    const store = readCrmStore();
    res.json({
      customers: Object.values(store.customers).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
    });
  });

  app.post('/api/data/customers', requireAuth, (req: AuthRequest, res) => {
    const input = (req.body || {}) as Partial<Customer>;
    if (!cleanStr(input.name, 160)) {
      res.status(400).json({ error: 'Customer name is required.' });
      return;
    }
    const store = readCrmStore();
    const actor = req.authUser!;
    const isNew = !input.id || !store.customers[input.id];
    const id = input.id && store.customers[input.id] ? input.id : generateId('cust');
    const existing = store.customers[id];
    const customerCode =
      input.customerCode || existing?.customerCode || nextSequenceServer(store, 'customers', 'CUST');
    const now = new Date().toISOString();

    const payload: Customer = {
      id,
      customerCode: cleanStr(customerCode, 40),
      name: cleanStr(input.name, 160),
      mobile: cleanStr(input.mobile, 30),
      whatsapp: cleanStr(input.whatsapp || input.mobile, 30),
      email: cleanStr(input.email, 160),
      address: cleanStr(input.address, 500),
      city: cleanStr(input.city, 80),
      state: cleanStr(input.state, 80),
      country: cleanStr(input.country || 'India', 80),
      gstNumber: cleanStr(input.gstNumber, 40),
      remarks: cleanStr(input.remarks, 1000),
      registrationDate: cleanStr(input.registrationDate || todayDateString(), 30),
      createdByUid: existing?.createdByUid || actor.uid,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    store.customers[id] = payload;
    appendActivityLog(
      store,
      isNew ? 'customer_created' : 'customer_updated',
      'customer',
      id,
      payload.customerCode,
      `${isNew ? 'Added' : 'Updated'} customer ${payload.name}`,
      actor,
    );
    writeCrmStore(store);
    res.json({ customer: payload });
  });

  app.get('/api/data/rate-master', requireAuth, (req: AuthRequest, res) => {
    const store = readCrmStore();
    const isAdmin = req.authUser!.role === 'admin';
    const internalCosts: Record<string, number> = {};
    if (isAdmin) {
      for (const entry of Object.values(store.internalRateCosts)) {
        internalCosts[entry.id] = Number(entry.internalCost || 0);
      }
    }
    res.json({
      safariRates: Object.values(store.safariRates),
      resortRates: Object.values(store.resortRates),
      serviceRates: Object.values(store.serviceRates),
      internalCosts,
      rateHistory: isAdmin ? store.rateHistory.slice(0, 100) : [],
    });
  });

  app.post('/api/data/rate-master/safari', requireAuth, requireAdmin, (req: AuthRequest, res) => {
    const { rate, internalCost, previousSellingPrice } = (req.body || {}) as {
      rate: Partial<SafariRate>;
      internalCost?: number;
      previousSellingPrice?: number;
    };
    const store = readCrmStore();
    const actor = req.authUser!;
    const id = rate.id || generateId('saf');
    const existing = store.safariRates[id];
    const now = new Date().toISOString();
    const payload: SafariRate = {
      id,
      zoneName: cleanStr(rate.zoneName, 100),
      shift: rate.shift === 'Evening' ? 'Evening' : 'Morning',
      gypsyRate: Number(rate.gypsyRate || 0),
      permitCharges: Number(rate.permitCharges || 0),
      guideCharges: Number(rate.guideCharges || 0),
      additionalCharges: Number(rate.additionalCharges || 0),
      sellingPrice: Number(rate.sellingPrice || 0),
      validFrom: cleanStr(rate.validFrom, 30),
      validUntil: cleanStr(rate.validUntil, 30),
      seasonCategory: cleanStr(rate.seasonCategory, 60),
      remarks: cleanStr(rate.remarks, 500),
      active: Boolean(rate.active),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    store.safariRates[id] = payload;
    store.internalRateCosts[id] = {
      id,
      rateType: 'safari',
      internalCost: Math.max(0, Number(internalCost || 0)),
      updatedAt: now,
    };
    if (previousSellingPrice !== undefined && previousSellingPrice !== payload.sellingPrice) {
      store.rateHistory.unshift({
        id: generateId('rh'),
        rateType: 'safari',
        rateId: id,
        itemLabel: `${payload.zoneName} (${payload.shift})`,
        previousSellingPrice,
        newSellingPrice: payload.sellingPrice,
        changedByUid: actor.uid,
        changedByName: cleanStr(actor.displayName || actor.email, 120),
        changedAt: now,
      });
    }
    writeCrmStore(store);
    res.json({ ok: true });
  });

  app.post('/api/data/rate-master/resort', requireAuth, requireAdmin, (req: AuthRequest, res) => {
    const { rate, internalCost, previousSellingPrice } = (req.body || {}) as {
      rate: Partial<ResortRate>;
      internalCost?: number;
      previousSellingPrice?: number;
    };
    const store = readCrmStore();
    const actor = req.authUser!;
    const id = rate.id || generateId('res');
    const existing = store.resortRates[id];
    const now = new Date().toISOString();
    const payload: ResortRate = {
      id,
      resortName: cleanStr(rate.resortName, 160),
      resortLocation: cleanStr(rate.resortLocation, 120),
      roomCategory: (rate.roomCategory || 'Deluxe Room') as ResortRate['roomCategory'],
      mealPlan: (rate.mealPlan || 'AP') as ResortRate['mealPlan'],
      rateType: (rate.rateType || 'Weekday') as ResortRate['rateType'],
      ratePerNight: Number(rate.ratePerNight || 0),
      sellingPrice: Number(rate.sellingPrice || 0),
      extraAdultCharge: Number(rate.extraAdultCharge || 0),
      extraChildCharge: Number(rate.extraChildCharge || 0),
      extraBedCharge: Number(rate.extraBedCharge || 0),
      validFrom: cleanStr(rate.validFrom, 30),
      validUntil: cleanStr(rate.validUntil, 30),
      seasonCategory: cleanStr(rate.seasonCategory, 60),
      remarks: cleanStr(rate.remarks, 500),
      active: Boolean(rate.active),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    store.resortRates[id] = payload;
    store.internalRateCosts[id] = {
      id,
      rateType: 'resort',
      internalCost: Math.max(0, Number(internalCost || 0)),
      updatedAt: now,
    };
    if (previousSellingPrice !== undefined && previousSellingPrice !== payload.sellingPrice) {
      store.rateHistory.unshift({
        id: generateId('rh'),
        rateType: 'resort',
        rateId: id,
        itemLabel: `${payload.resortName} — ${payload.roomCategory} (${payload.mealPlan})`,
        previousSellingPrice,
        newSellingPrice: payload.sellingPrice,
        changedByUid: actor.uid,
        changedByName: cleanStr(actor.displayName || actor.email, 120),
        changedAt: now,
      });
    }
    writeCrmStore(store);
    res.json({ ok: true });
  });

  app.post('/api/data/rate-master/service', requireAuth, requireAdmin, (req: AuthRequest, res) => {
    const { rate, internalCost, previousSellingPrice } = (req.body || {}) as {
      rate: Partial<ServiceRate>;
      internalCost?: number;
      previousSellingPrice?: number;
    };
    const store = readCrmStore();
    const actor = req.authUser!;
    const id = rate.id || generateId('srv');
    const existing = store.serviceRates[id];
    const now = new Date().toISOString();
    const payload: ServiceRate = {
      id,
      serviceName: cleanStr(rate.serviceName, 160),
      category: cleanStr(rate.category, 80),
      description: cleanStr(rate.description, 500),
      defaultQuantity: Number(rate.defaultQuantity || 1),
      sellingPrice: Number(rate.sellingPrice || 0),
      active: Boolean(rate.active),
      remarks: cleanStr(rate.remarks, 500),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    store.serviceRates[id] = payload;
    store.internalRateCosts[id] = {
      id,
      rateType: 'service',
      internalCost: Math.max(0, Number(internalCost || 0)),
      updatedAt: now,
    };
    if (previousSellingPrice !== undefined && previousSellingPrice !== payload.sellingPrice) {
      store.rateHistory.unshift({
        id: generateId('rh'),
        rateType: 'service',
        rateId: id,
        itemLabel: payload.serviceName,
        previousSellingPrice,
        newSellingPrice: payload.sellingPrice,
        changedByUid: actor.uid,
        changedByName: cleanStr(actor.displayName || actor.email, 120),
        changedAt: now,
      });
    }
    writeCrmStore(store);
    res.json({ ok: true });
  });

  app.post('/api/data/rate-master/seed', requireAuth, requireAdmin, (req: AuthRequest, res) => {
    const store = readCrmStore();
    const now = new Date().toISOString();

    const safaris: Array<SafariRate & { cost: number }> = [
      { id: 'saf_moharli_am', zoneName: 'Moharli Gate (Core)', shift: 'Morning', gypsyRate: 3500, permitCharges: 3200, guideCharges: 800, additionalCharges: 500, sellingPrice: 8000, validFrom: '2026-01-01', validUntil: '2027-06-30', seasonCategory: 'Peak Season', remarks: 'Standard 6-seater Gypsy + core zone permit + guide', active: true, cost: 6200 },
      { id: 'saf_moharli_pm', zoneName: 'Moharli Gate (Core)', shift: 'Evening', gypsyRate: 3500, permitCharges: 3200, guideCharges: 800, additionalCharges: 500, sellingPrice: 8000, validFrom: '2026-01-01', validUntil: '2027-06-30', seasonCategory: 'Peak Season', remarks: 'Afternoon safari permit + Gypsy', active: true, cost: 6200 },
      { id: 'saf_kolara_am', zoneName: 'Kolara Gate (Core)', shift: 'Morning', gypsyRate: 3500, permitCharges: 3200, guideCharges: 800, additionalCharges: 500, sellingPrice: 8000, validFrom: '2026-01-01', validUntil: '2027-06-30', seasonCategory: 'Peak Season', remarks: 'Kolara core entry with naturalist guide', active: true, cost: 6200 },
      { id: 'saf_navegaon_am', zoneName: 'Navegaon Gate (Core)', shift: 'Morning', gypsyRate: 3400, permitCharges: 3000, guideCharges: 800, additionalCharges: 300, sellingPrice: 7500, validFrom: '2026-01-01', validUntil: '2027-06-30', seasonCategory: 'Regular', remarks: 'Navegaon core gate safari', active: true, cost: 5900 },
      { id: 'saf_agarzari_pm', zoneName: 'Agarzari Gate (Buffer)', shift: 'Evening', gypsyRate: 3200, permitCharges: 2200, guideCharges: 700, additionalCharges: 400, sellingPrice: 6500, validFrom: '2026-01-01', validUntil: '2027-06-30', seasonCategory: 'Regular', remarks: 'Popular buffer zone with high tiger movement', active: true, cost: 5100 },
    ];

    const resorts: Array<ResortRate & { cost: number }> = [
      { id: 'res_tiger_valley_dlx', resortName: 'Tadoba Tiger Valley Resort', resortLocation: 'Moharli Gate', roomCategory: 'Deluxe Room', mealPlan: 'AP', rateType: 'Weekday', ratePerNight: 7500, sellingPrice: 7500, extraAdultCharge: 2200, extraChildCharge: 1400, extraBedCharge: 1200, validFrom: '2026-01-01', validUntil: '2027-06-30', seasonCategory: 'Standard', remarks: 'All meals included (Breakfast, Lunch, Dinner)', active: true, cost: 5800 },
      { id: 'res_saras_villa', resortName: 'Saras Jungle Retreat', resortLocation: 'Kolara Gate', roomCategory: 'Villa', mealPlan: 'AP', rateType: 'Weekend', ratePerNight: 14500, sellingPrice: 14500, extraAdultCharge: 3200, extraChildCharge: 2000, extraBedCharge: 1800, validFrom: '2026-01-01', validUntil: '2027-06-30', seasonCategory: 'Peak Season', remarks: 'Private forest-view luxury villa', active: true, cost: 11200 },
      { id: 'res_bamboo_cottage', resortName: 'Bamboo Forest Eco Lodge', resortLocation: 'Moharli Gate', roomCategory: 'Cottage', mealPlan: 'MAP', rateType: 'Weekday', ratePerNight: 9800, sellingPrice: 9800, extraAdultCharge: 2400, extraChildCharge: 1500, extraBedCharge: 1400, validFrom: '2026-01-01', validUntil: '2027-06-30', seasonCategory: 'Regular', remarks: 'Breakfast + Dinner included', active: true, cost: 7600 },
    ];

    const services: Array<ServiceRate & { cost: number }> = [
      { id: 'srv_nagpur_innova', serviceName: 'Nagpur Airport / Station Pickup & Drop (Innova Crysta)', category: 'Transportation', description: 'Round-trip AC Innova Crysta transfer between Nagpur and Tadoba', defaultQuantity: 1, sellingPrice: 8500, active: true, remarks: 'Includes toll & driver allowance', cost: 6800 },
      { id: 'srv_pack_breakfast', serviceName: 'Morning Safari Packed Breakfast Hamper', category: 'Food Packages', description: 'Per-person morning safari box with snacks, juice & water', defaultQuantity: 1, sellingPrice: 350, active: true, remarks: 'Delivered prior to 5:30 AM gate reporting', cost: 220 },
    ];

    safaris.forEach(({ cost, ...s }) => {
      store.safariRates[s.id] = { ...s, createdAt: now, updatedAt: now };
      store.internalRateCosts[s.id] = { id: s.id, rateType: 'safari', internalCost: cost, updatedAt: now };
    });
    resorts.forEach(({ cost, ...r }) => {
      store.resortRates[r.id] = { ...r, createdAt: now, updatedAt: now };
      store.internalRateCosts[r.id] = { id: r.id, rateType: 'resort', internalCost: cost, updatedAt: now };
    });
    services.forEach(({ cost, ...sv }) => {
      store.serviceRates[sv.id] = { ...sv, createdAt: now, updatedAt: now };
      store.internalRateCosts[sv.id] = { id: sv.id, rateType: 'service', internalCost: cost, updatedAt: now };
    });

    appendActivityLog(store, 'rates_seeded', 'rateMaster', 'starter', 'RATES', 'Loaded Tadoba starter Rate Master entries', req.authUser!);
    writeCrmStore(store);
    res.json({ ok: true });
  });

  app.get('/api/data/quotations', requireAuth, (_req, res) => {
    const store = readCrmStore();
    res.json({
      quotations: Object.values(store.quotations).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
    });
  });

  app.post('/api/data/quotations', requireAuth, (req: AuthRequest, res) => {
    const { quotation: input, internalLedgerInput } = (req.body || {}) as {
      quotation: Partial<Quotation>;
      internalLedgerInput?: {
        safariInternalCost: number;
        resortInternalCost: number;
        serviceInternalCost: number;
      } | null;
    };
    const store = readCrmStore();
    const actor = req.authUser!;
    const isNew = !input.id || !store.quotations[input.id];
    const id = input.id && store.quotations[input.id] ? input.id : generateId('qtn');
    const existing = store.quotations[id];
    const quotationNumber =
      input.quotationNumber ||
      existing?.quotationNumber ||
      nextSequenceServer(store, 'quotations', 'TOS-QTN');
    const now = new Date().toISOString();

    const sanitizeSafari = (input.safariItems || []).map(({ internalUnitCost: _c, ...rest }) => rest);
    const sanitizeAccom = (input.accommodationItems || []).map(({ internalUnitCost: _c, ...rest }) => rest);
    const sanitizeServices = (input.additionalServices || []).map(({ internalUnitCost: _c, ...rest }) => rest);

    const payload: Quotation = {
      id,
      quotationNumber: cleanStr(quotationNumber, 40),
      status: (input.status || 'Draft') as QuotationStatus,
      quotationDate: cleanStr(input.quotationDate || todayDateString(), 30),
      validUntil: cleanStr(input.validUntil || addDaysToIsoDate(todayDateString(), 7), 30),
      customerId: cleanStr(input.customerId, 128),
      customerSnapshot: input.customerSnapshot!,
      tourDetails: input.tourDetails!,
      safariItems: sanitizeSafari,
      accommodationItems: sanitizeAccom,
      extraPersonDetails: input.extraPersonDetails!,
      additionalServices: sanitizeServices,
      pricingSummary: input.pricingSummary!,
      convertedInvoiceId: input.convertedInvoiceId || existing?.convertedInvoiceId || '',
      convertedInvoiceNumber: input.convertedInvoiceNumber || existing?.convertedInvoiceNumber || '',
      createdByUid: existing?.createdByUid || actor.uid,
      createdByName: existing?.createdByName || cleanStr(actor.displayName || actor.email, 120),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    store.quotations[id] = payload;
    appendActivityLog(
      store,
      isNew ? 'quotation_created' : 'quotation_updated',
      'quotation',
      id,
      payload.quotationNumber,
      `${isNew ? 'Created' : 'Updated'} quotation ${payload.quotationNumber} for ${payload.customerSnapshot.name}`,
      actor,
    );

    if (actor.role === 'admin' && internalLedgerInput) {
      const totalInternalCost =
        Number(internalLedgerInput.safariInternalCost || 0) +
        Number(internalLedgerInput.resortInternalCost || 0) +
        Number(internalLedgerInput.serviceInternalCost || 0);
      const totalSellingPrice = Number(payload.pricingSummary.taxableAmount || 0);
      const netProfit = totalSellingPrice - totalInternalCost;
      const profitMarginPercent =
        totalSellingPrice > 0 ? Number(((netProfit / totalSellingPrice) * 100).toFixed(2)) : 0;
      const existingLedger = store.financialLedgers[id];
      const ledgerData: FinancialLedger = {
        id,
        referenceType: 'quotation',
        referenceId: id,
        referenceNumber: payload.quotationNumber,
        customerId: payload.customerId,
        customerName: payload.customerSnapshot.name,
        tourStartDate: payload.tourDetails.startDate,
        safariInternalCost: Number(internalLedgerInput.safariInternalCost || 0),
        safariSellingPrice: Number(payload.pricingSummary.safariTotal || 0),
        resortInternalCost: Number(internalLedgerInput.resortInternalCost || 0),
        resortSellingPrice:
          Number(payload.pricingSummary.accommodationTotal || 0) +
          Number(payload.pricingSummary.extraPersonTotal || 0),
        serviceInternalCost: Number(internalLedgerInput.serviceInternalCost || 0),
        serviceSellingPrice: Number(payload.pricingSummary.additionalServicesTotal || 0),
        discountAmount: Number(payload.pricingSummary.discountAmount || 0),
        totalInternalCost,
        totalSellingPrice,
        netProfit,
        profitMarginPercent,
        safariZonesSummary: payload.safariItems.map((s) => s.zoneName).filter(Boolean).join(', ').slice(0, 300),
        resortsSummary: payload.accommodationItems.map((a) => a.resortName).filter(Boolean).join(', ').slice(0, 300),
        createdAt: existingLedger?.createdAt || now,
        updatedAt: now,
      };
      store.financialLedgers[id] = ledgerData;
    }

    writeCrmStore(store);
    res.json({ quotation: payload });
  });

  app.patch('/api/data/quotations/:id/status', requireAuth, (req: AuthRequest, res) => {
    const id = cleanStr(req.params.id, 128);
    const { status } = (req.body || {}) as { status?: QuotationStatus };
    const store = readCrmStore();
    const existing = store.quotations[id];
    if (!existing) {
      res.status(404).json({ error: 'Quotation not found.' });
      return;
    }
    if (!status) {
      res.status(400).json({ error: 'Status is required.' });
      return;
    }
    existing.status = status;
    existing.updatedAt = new Date().toISOString();
    appendActivityLog(
      store,
      'quotation_status',
      'quotation',
      id,
      existing.quotationNumber,
      `Marked ${existing.quotationNumber} as ${status}`,
      req.authUser!,
    );
    writeCrmStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/data/quotations/:id', requireAuth, (req: AuthRequest, res) => {
    const id = cleanStr(req.params.id, 128);
    const store = readCrmStore();
    const existing = store.quotations[id];
    if (!existing) {
      res.status(404).json({ error: 'Quotation not found.' });
      return;
    }
    delete store.quotations[id];
    appendActivityLog(
      store,
      'quotation_deleted',
      'quotation',
      id,
      existing.quotationNumber,
      `Deleted draft quotation ${existing.quotationNumber}`,
      req.authUser!,
    );
    writeCrmStore(store);
    res.json({ ok: true });
  });

  app.post('/api/data/quotations/:id/convert-invoice', requireAuth, (req: AuthRequest, res) => {
    const id = cleanStr(req.params.id, 128);
    const store = readCrmStore();
    const quotation = store.quotations[id];
    if (!quotation) {
      res.status(404).json({ error: 'Quotation not found.' });
      return;
    }
    if (quotation.convertedInvoiceId && store.invoices[quotation.convertedInvoiceId]) {
      res.json({ invoice: store.invoices[quotation.convertedInvoiceId] });
      return;
    }

    const actor = req.authUser!;
    const invoiceId = generateId('inv');
    const invoiceNumber = nextSequenceServer(store, 'invoices', 'TOS-INV');
    const today = todayDateString();
    const now = new Date().toISOString();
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
      dueDate: quotation.tourDetails.startDate || addDaysToIsoDate(today, 7),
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
      createdByName: cleanStr(actor.displayName || actor.email, 120),
      createdAt: now,
      updatedAt: now,
    };

    store.invoices[invoiceId] = invoicePayload;
    quotation.status = 'Converted to Invoice';
    quotation.convertedInvoiceId = invoiceId;
    quotation.convertedInvoiceNumber = invoiceNumber;
    quotation.updatedAt = now;

    appendActivityLog(
      store,
      'invoice_created',
      'invoice',
      invoiceId,
      invoiceNumber,
      `Converted ${quotation.quotationNumber} into Invoice ${invoiceNumber}`,
      actor,
    );
    writeCrmStore(store);
    res.json({ invoice: invoicePayload });
  });

  app.get('/api/data/invoices', requireAuth, (_req, res) => {
    const store = readCrmStore();
    res.json({
      invoices: Object.values(store.invoices).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
    });
  });

  app.post('/api/data/invoices', requireAuth, (req: AuthRequest, res) => {
    const input = (req.body || {}) as Partial<Invoice>;
    const store = readCrmStore();
    const actor = req.authUser!;
    const invoiceId = generateId('inv');
    const invoiceNumber = nextSequenceServer(store, 'invoices', 'TOS-INV');
    const now = new Date().toISOString();
    const grandTotal = Number(input.pricingSummary?.grandTotal || 0);
    const advancePaid = Number(input.pricingSummary?.advancePayment || 0);
    const outstandingBalance = Math.max(0, grandTotal - advancePaid);
    const paymentStatus =
      outstandingBalance <= 0 && grandTotal > 0
        ? 'Fully Paid'
        : advancePaid > 0
          ? 'Partially Paid'
          : 'Unpaid';

    const payload: Invoice = {
      id: invoiceId,
      invoiceNumber,
      quotationId: input.quotationId || '',
      quotationNumber: input.quotationNumber || '',
      invoiceDate: cleanStr(input.invoiceDate || todayDateString(), 30),
      dueDate: cleanStr(input.dueDate || addDaysToIsoDate(todayDateString(), 7), 30),
      customerId: cleanStr(input.customerId, 128),
      customerSnapshot: input.customerSnapshot!,
      tourDetails: input.tourDetails!,
      safariItems: input.safariItems || [],
      accommodationItems: input.accommodationItems || [],
      extraPersonDetails: input.extraPersonDetails!,
      additionalServices: input.additionalServices || [],
      pricingSummary: input.pricingSummary!,
      totalPaid: advancePaid,
      outstandingBalance,
      paymentStatus,
      notes: cleanStr(input.notes, 1000),
      createdByUid: actor.uid,
      createdByName: cleanStr(actor.displayName || actor.email, 120),
      createdAt: now,
      updatedAt: now,
    };

    store.invoices[invoiceId] = payload;
    appendActivityLog(
      store,
      'invoice_created',
      'invoice',
      invoiceId,
      invoiceNumber,
      `Created direct invoice ${invoiceNumber}`,
      actor,
    );
    writeCrmStore(store);
    res.json({ invoice: payload });
  });

  app.get('/api/data/payments', requireAuth, (_req, res) => {
    const store = readCrmStore();
    res.json({
      payments: Object.values(store.payments).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
    });
  });

  app.post('/api/data/payments', requireAuth, (req: AuthRequest, res) => {
    const body = (req.body || {}) as {
      invoiceId?: string;
      paymentDate?: string;
      amount?: number;
      mode?: PaymentMode;
      transactionRef?: string;
      remarks?: string;
      isRefund?: boolean;
    };
    const store = readCrmStore();
    const inv = body.invoiceId ? store.invoices[body.invoiceId] : undefined;
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    const actor = req.authUser!;
    const amount = Number(body.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Payment amount must be greater than zero.' });
      return;
    }

    const paymentId = generateId('pay');
    const receiptNumber = nextSequenceServer(store, 'payments', 'TOS-RCP');
    const now = new Date().toISOString();
    const isRefund = Boolean(body.isRefund);

    const paymentPayload: Payment = {
      id: paymentId,
      receiptNumber,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      customerId: inv.customerId,
      customerName: inv.customerSnapshot.name,
      paymentDate: cleanStr(body.paymentDate || todayDateString(), 30),
      amount,
      mode: body.mode || 'UPI',
      transactionRef: cleanStr(body.transactionRef, 120),
      remarks: cleanStr(body.remarks, 500),
      isRefund,
      createdByUid: actor.uid,
      createdByName: cleanStr(actor.displayName || actor.email, 120),
      createdAt: now,
    };

    const grandTotal = Number(inv.pricingSummary.grandTotal || 0);
    const nextPaid = isRefund
      ? Math.max(0, Number(inv.totalPaid || 0) - amount)
      : Number(inv.totalPaid || 0) + amount;
    const nextBalance = Math.max(0, grandTotal - nextPaid);
    const nextStatus =
      isRefund && nextPaid === 0
        ? 'Refunded'
        : nextBalance <= 0 && grandTotal > 0
          ? 'Fully Paid'
          : nextPaid > 0
            ? 'Partially Paid'
            : 'Unpaid';

    inv.totalPaid = nextPaid;
    inv.outstandingBalance = nextBalance;
    inv.paymentStatus = nextStatus;
    inv.updatedAt = now;

    store.payments[paymentId] = paymentPayload;

    for (const b of Object.values(store.bookings)) {
      if (b.invoiceId === inv.id) {
        let nextBookingStatus = b.status;
        if (b.status !== 'Cancelled' && b.status !== 'Completed') {
          if (nextStatus === 'Fully Paid') nextBookingStatus = 'Fully Paid';
          else if (nextStatus === 'Partially Paid') nextBookingStatus = 'Partially Paid';
        }
        b.advanceAmount = nextPaid;
        b.balanceAmount = nextBalance;
        b.status = nextBookingStatus;
        b.updatedAt = now;
      }
    }

    appendActivityLog(
      store,
      isRefund ? 'payment_refund' : 'payment_received',
      'payment',
      paymentId,
      receiptNumber,
      `${isRefund ? 'Refunded' : 'Received'} INR ${amount} for ${inv.invoiceNumber}`,
      actor,
    );
    writeCrmStore(store);
    res.json({ payment: paymentPayload });
  });

  app.get('/api/data/bookings', requireAuth, (_req, res) => {
    const store = readCrmStore();
    res.json({
      bookings: Object.values(store.bookings).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
      bookingHistory: store.bookingHistory.slice(0, 200),
    });
  });

  app.post('/api/data/bookings', requireAuth, async (req: AuthRequest, res) => {
    const { booking: input } = (req.body || {}) as {
      booking: Partial<Booking> & { previousStatus?: string };
    };
    const store = readCrmStore();
    const actor = req.authUser!;
    const isNew = !input.id || !store.bookings[input.id];
    const id = input.id && store.bookings[input.id] ? input.id : generateId('bkg');
    const existing = store.bookings[id];
    const bookingCode =
      input.bookingCode || existing?.bookingCode || nextSequenceServer(store, 'bookings', 'TOS-BKG');
    const now = new Date().toISOString();
    const status = (input.status || 'New Enquiry') as BookingStatus;
    const isConfirmed = ['Confirmed', 'Partially Paid', 'Fully Paid'].includes(status);

    const payload: Booking = {
      id,
      bookingCode: cleanStr(bookingCode, 40),
      customerId: cleanStr(input.customerId, 128),
      customerName: cleanStr(input.customerName, 160),
      customerEmail: cleanStr(input.customerEmail, 160),
      customerMobile: cleanStr(input.customerMobile, 30),
      customerWhatsapp: cleanStr(input.customerWhatsapp, 30),
      quotationId: cleanStr(input.quotationId, 128),
      quotationNumber: cleanStr(input.quotationNumber, 40),
      invoiceId: cleanStr(input.invoiceId, 128),
      invoiceNumber: cleanStr(input.invoiceNumber, 40),
      tourStartDate: cleanStr(input.tourStartDate, 30),
      tourEndDate: cleanStr(input.tourEndDate, 30),
      adults: Number(input.adults || 0),
      children: Number(input.children || 0),
      totalGuests: Number(input.totalGuests || 0),
      safariEntries: input.safariEntries || [],
      accommodationEntries: input.accommodationEntries || [],
      totalAmount: Number(input.totalAmount || 0),
      advanceAmount: Number(input.advanceAmount || 0),
      balanceAmount: Number(input.balanceAmount || 0),
      status,
      remarks: cleanStr(input.remarks, 1000),
      confirmedAt: input.confirmedAt || existing?.confirmedAt || (isConfirmed ? now : ''),
      createdByUid: existing?.createdByUid || actor.uid,
      createdByName: existing?.createdByName || cleanStr(actor.displayName || actor.email, 120),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    store.bookings[id] = payload;

    if (isNew || input.previousStatus !== payload.status) {
      store.bookingHistory.unshift({
        id: generateId('bh'),
        bookingId: id,
        bookingCode: payload.bookingCode,
        previousStatus: cleanStr(input.previousStatus || 'New', 60),
        newStatus: payload.status,
        note: cleanStr(payload.remarks || `Status set to ${payload.status}`, 500),
        changedByUid: actor.uid,
        changedByName: cleanStr(actor.displayName || actor.email, 120),
        changedAt: now,
      });
    }

    const daysBefore = store.companySettings.reminderDaysBefore || 3;
    const scheduledDate = addDaysToIsoDate(payload.tourStartDate, -daysBefore);
    const today = todayDateString();
    const isLate = scheduledDate < today && payload.tourStartDate >= today;

    if (isConfirmed || payload.status === 'Cancelled') {
      const existingRem = store.tourReminders[payload.id];
      let emailStatus: 'Scheduled' | 'Sent' | 'Failed' | 'Cancelled' | 'Skipped' = 'Scheduled';
      let errorMessage = '';
      if (payload.status === 'Cancelled') {
        emailStatus = existingRem?.emailStatus === 'Sent' ? 'Sent' : 'Cancelled';
        errorMessage = emailStatus === 'Cancelled' ? 'Booking cancelled' : '';
      } else if (existingRem?.emailStatus === 'Sent' && existingRem.tourStartDate === payload.tourStartDate) {
        emailStatus = 'Sent';
      } else if (!payload.customerEmail || !payload.customerEmail.includes('@')) {
        emailStatus = 'Skipped';
        errorMessage = 'Customer email address is missing.';
      }
      store.tourReminders[payload.id] = {
        id: payload.id,
        bookingId: payload.id,
        bookingCode: payload.bookingCode,
        customerId: payload.customerId,
        customerName: payload.customerName,
        emailAddress: payload.customerEmail || '',
        tourStartDate: payload.tourStartDate,
        scheduledDate,
        reminderType: isLate ? 'late_booking' : '3_day_welcome',
        emailStatus,
        sentAt: emailStatus === 'Sent' ? existingRem?.sentAt || '' : '',
        errorMessage,
        lateBookingFlag: isLate,
        updatedAt: now,
      };
    }

    appendActivityLog(
      store,
      isNew ? 'booking_created' : 'booking_updated',
      'booking',
      id,
      payload.bookingCode,
      `${isNew ? 'Created' : 'Updated'} booking ${payload.bookingCode} (${payload.status})`,
      actor,
    );
    writeCrmStore(store);

    // Sync into background scheduler store
    const schedStore = loadStore();
    if (isConfirmed || payload.status === 'Cancelled') {
      schedStore.jobs[payload.id] = {
        bookingId: payload.id,
        bookingCode: payload.bookingCode,
        customerId: payload.customerId,
        customerName: payload.customerName,
        emailAddress: payload.customerEmail,
        tourStartDate: payload.tourStartDate,
        tourEndDate: payload.tourEndDate,
        adults: payload.adults,
        children: payload.children,
        totalGuests: payload.totalGuests,
        safariEntries: payload.safariEntries.map((s) => ({
          safariDate: s.safariDate,
          zoneName: s.zoneName,
          shift: s.shift,
          gypsyCount: s.gypsyCount,
        })),
        accommodationEntries: payload.accommodationEntries.map((a) => ({
          resortName: a.resortName,
          roomCategory: a.roomCategory,
          checkInDate: a.checkInDate,
          checkOutDate: a.checkOutDate,
          roomsCount: a.roomsCount,
          villasCount: a.villasCount,
          mealPlan: a.mealPlan,
        })),
        bookingStatus: payload.status,
        scheduledDate,
        reminderType: isLate ? 'late_booking' : '3_day_welcome',
        emailStatus: store.tourReminders[payload.id]?.emailStatus || 'Scheduled',
        lateBookingFlag: isLate,
        sentAt: store.tourReminders[payload.id]?.sentAt || '',
        errorMessage: store.tourReminders[payload.id]?.errorMessage || '',
        updatedAt: now,
      };
      if (
        schedStore.config.autoRemindersEnabled &&
        isLate &&
        schedStore.config.lateBookingRule === 'send_immediately' &&
        schedStore.jobs[payload.id].emailStatus === 'Scheduled'
      ) {
        await sendJobEmail(schedStore, schedStore.jobs[payload.id], false);
      }
      saveStore(schedStore);
      mirrorEmailStatusToCrmStore(schedStore);
    }

    res.json({ booking: payload });
  });

  app.get('/api/data/email-dashboard', requireAuth, (_req, res) => {
    const store = readCrmStore();
    res.json({
      reminders: Object.values(store.tourReminders),
      logs: store.emailLogs.slice(0, 200),
    });
  });

  app.get('/api/data/financial-ledgers', requireAuth, requireAdmin, (_req, res) => {
    const store = readCrmStore();
    res.json({
      ledgers: Object.values(store.financialLedgers).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      ),
    });
  });

  app.get('/api/data/activity-logs', requireAuth, (_req, res) => {
    const store = readCrmStore();
    res.json({ activityLogs: store.activityLogs.slice(0, 40) });
  });

  // ---------------------------------------------------------------------------
  // PDF Preparation & Server Delivery Routes
  // ---------------------------------------------------------------------------
  interface PreparedPdfEntry {
    buffer: Buffer;
    filename: string;
    expiresAt: number;
  }

  const PDF_TTL_MS = 5 * 60 * 1000;
  const MAX_PREPARED_PDFS = 50;
  const MAX_PDF_BYTES = 15 * 1024 * 1024;
  const PDF_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const preparedPdfs = new Map<string, PreparedPdfEntry>();

  const prunePreparedPdfs = () => {
    const now = Date.now();
    for (const [k, entry] of preparedPdfs.entries()) {
      if (entry.expiresAt <= now) {
        preparedPdfs.delete(k);
      }
    }
    while (preparedPdfs.size >= MAX_PREPARED_PDFS) {
      const oldestKey = preparedPdfs.keys().next().value;
      if (!oldestKey) break;
      preparedPdfs.delete(oldestKey);
    }
  };

  const sanitizePdfFilename = (rawName?: string): string => {
    const base = path.basename(String(rawName || 'Tadoba_Document.pdf')).trim();
    const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
    if (!cleaned) return 'Tadoba_Document.pdf';
    return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
  };

  app.post(
    '/api/pdf/prepare',
    express.json({ limit: '25mb' }),
    requireAuth,
    (req: AuthRequest, res) => {
      const { filename, base64Pdf } = (req.body || {}) as {
        filename?: string;
        base64Pdf?: string;
      };
      if (typeof base64Pdf !== 'string' || !base64Pdf.trim()) {
        res.status(400).json({ error: 'Missing PDF payload.' });
        return;
      }

      const rawBase64 = base64Pdf.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
      const buffer = Buffer.from(rawBase64, 'base64');
      if (buffer.length < 16 || buffer.length > MAX_PDF_BYTES) {
        res.status(400).json({ error: 'PDF payload is empty or exceeds the 15 MB limit.' });
        return;
      }
      if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        res.status(400).json({ error: 'Invalid PDF header.' });
        return;
      }

      prunePreparedPdfs();
      const safeFilename = sanitizePdfFilename(filename);
      const token = crypto.randomUUID();
      preparedPdfs.set(token, {
        buffer,
        filename: safeFilename,
        expiresAt: Date.now() + PDF_TTL_MS,
      });

      const encodedName = encodeURIComponent(safeFilename);
      res.json({
        token,
        filename: safeFilename,
        downloadUrl: `/api/pdf/file/${token}/${encodedName}`,
        viewUrl: `/api/pdf/file/${token}/${encodedName}?inline=1`,
      });
    },
  );

  app.get('/api/pdf/file/:token/:filename', (req, res) => {
    const { token } = req.params;
    if (!PDF_UUID_REGEX.test(token)) {
      res.status(400).send('Invalid document token');
      return;
    }
    const entry = preparedPdfs.get(token);
    if (!entry || entry.expiresAt <= Date.now()) {
      if (entry) preparedPdfs.delete(token);
      res.status(404).send('PDF link expired. Please reopen the document to download again.');
      return;
    }

    const isInline = req.query.inline === '1';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(entry.buffer.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader(
      'Content-Disposition',
      `${isInline ? 'inline' : 'attachment'}; filename="${entry.filename}"`,
    );
    res.status(200).send(entry.buffer);
  });

  // Direct PDF attachment delivery via configured Gmail SMTP (smtp.gmail.com:587 STARTTLS)
  app.post(
    '/api/email/send-pdf',
    express.json({ limit: '25mb' }),
    requireAuth,
    async (req: AuthRequest, res) => {
      const { toEmail, subject, bodyText, filename, pdfBase64 } = (req.body || {}) as {
        toEmail?: string;
        subject?: string;
        bodyText?: string;
        filename?: string;
        pdfBase64?: string;
      };
      const cleanRecipient = normalizeEmail(toEmail);
      if (!isValidEmailFormat(cleanRecipient)) {
        res.status(400).json({ error: 'Valid recipient email is required.' });
        return;
      }
      if (typeof pdfBase64 !== 'string' || !pdfBase64.trim()) {
        res.status(400).json({ error: 'Missing PDF attachment payload.' });
        return;
      }
      const rawBase64 = pdfBase64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
      const buffer = Buffer.from(rawBase64, 'base64');
      if (buffer.length < 16 || buffer.length > MAX_PDF_BYTES || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        res.status(400).json({ error: 'Invalid or oversized PDF attachment.' });
        return;
      }

      const store = loadStore();
      const pass = resolveGmailAppPassword(store.config.smtpPass);
      if (!pass) {
        res.status(503).json({
          error:
            'Gmail App Password is not configured. Set GMAIL_APP_PASSWORD in Settings → Secrets or Email Settings.',
        });
        return;
      }

      try {
        const safeFilename = sanitizePdfFilename(filename);
        const transporter = createGmailStartTlsTransport(pass);
        const info = await transporter.sendMail({
          from: `"${store.config.senderName || 'Tadoba One Step Solution'}" <${OTP_SENDER_EMAIL}>`,
          to: cleanRecipient,
          replyTo: store.config.replyToEmail || OTP_SENDER_EMAIL,
          subject: cleanStr(subject || 'Tadoba One Step Solution Document', 250),
          text: cleanStr(
            bodyText || 'Please find the attached Tadoba One Step Solution PDF document.',
            4000,
          ),
          attachments: [
            {
              filename: safeFilename,
              content: buffer,
              contentType: 'application/pdf',
            },
          ],
        });
        res.json({ ok: true, id: info.messageId || `smtp_${Date.now()}` });
      } catch (err) {
        console.error('SMTP PDF delivery error:', err instanceof Error ? err.message : err);
        res.status(502).json({
          error:
            err instanceof Error
              ? err.message
              : 'Failed to send PDF via Gmail SMTP.',
        });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Email Scheduler & Configuration Routes
  // ---------------------------------------------------------------------------
  app.get('/api/email/config', requireAuth, (_req, res) => {
    const store = loadStore();
    const c = store.config;
    res.json({
      provider: c.provider,
      senderName: c.senderName,
      senderEmail: c.senderEmail,
      replyToEmail: c.replyToEmail,
      smtpHost: c.smtpHost || GMAIL_SMTP_HOST,
      smtpPort: c.smtpPort || GMAIL_SMTP_PORT,
      smtpUser: c.smtpUser || OTP_SENDER_EMAIL,
      smtpSecure: Boolean(c.smtpSecure),
      hasApiKey: Boolean(resolveApiKey(c)),
      hasSmtpPass: Boolean(c.smtpPass || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS),
      autoRemindersEnabled: c.autoRemindersEnabled,
      reminderDaysBefore: c.reminderDaysBefore,
      lateBookingRule: c.lateBookingRule,
      emailTemplateSubject: c.emailTemplateSubject,
      emailTemplateIntro: c.emailTemplateIntro,
    });
  });

  app.post('/api/email/config', requireAuth, requireAdmin, (req: AuthRequest, res) => {
    const store = loadStore();
    const body = req.body as Partial<EmailProviderConfig> & { agencyBrand?: EmailAgencyBrand };
    if (body.provider && ['gmail_smtp', 'resend', 'sendgrid', 'smtp', 'simulation'].includes(body.provider)) {
      store.config.provider = body.provider;
    }
    if (typeof body.senderName === 'string') store.config.senderName = body.senderName.slice(0, 140);
    if (typeof body.senderEmail === 'string') store.config.senderEmail = body.senderEmail.slice(0, 160);
    if (typeof body.replyToEmail === 'string') store.config.replyToEmail = body.replyToEmail.slice(0, 160);
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      store.config.apiKey = body.apiKey.trim();
    }
    if (typeof body.smtpHost === 'string') store.config.smtpHost = body.smtpHost.slice(0, 160);
    if (typeof body.smtpPort === 'number' && body.smtpPort > 0) store.config.smtpPort = body.smtpPort;
    if (typeof body.smtpUser === 'string') store.config.smtpUser = body.smtpUser.slice(0, 160);
    if (typeof body.smtpPass === 'string' && body.smtpPass.trim()) {
      store.config.smtpPass = body.smtpPass.trim();
    }
    if (typeof body.smtpSecure === 'boolean') store.config.smtpSecure = body.smtpSecure;
    if (typeof body.autoRemindersEnabled === 'boolean') {
      store.config.autoRemindersEnabled = body.autoRemindersEnabled;
    }
    if (typeof body.reminderDaysBefore === 'number' && body.reminderDaysBefore >= 1 && body.reminderDaysBefore <= 30) {
      store.config.reminderDaysBefore = body.reminderDaysBefore;
    }
    if (body.lateBookingRule === 'pending' || body.lateBookingRule === 'send_immediately') {
      store.config.lateBookingRule = body.lateBookingRule;
    }
    if (typeof body.emailTemplateSubject === 'string') {
      store.config.emailTemplateSubject = body.emailTemplateSubject.slice(0, 250);
    }
    if (typeof body.emailTemplateIntro === 'string') {
      store.config.emailTemplateIntro = body.emailTemplateIntro.slice(0, 1500);
    }
    if (body.agencyBrand) {
      store.agencyBrand = { ...store.agencyBrand, ...body.agencyBrand };
    }
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/email/sync-bookings', requireAuth, async (req: AuthRequest, res) => {
    const store = loadStore();
    const { bookings, agencyBrand } = req.body as {
      bookings?: Array<EmailBookingPayload & { status: string }>;
      agencyBrand?: EmailAgencyBrand;
    };

    if (agencyBrand) {
      store.agencyBrand = { ...store.agencyBrand, ...agencyBrand };
    }

    const daysBefore = store.config.reminderDaysBefore || 3;
    const today = todayDateString();
    const syncedJobs: ScheduledJob[] = [];

    if (Array.isArray(bookings)) {
      for (const b of bookings) {
        if (!b.bookingId) continue;
        const existing = store.jobs[b.bookingId];
        const isConfirmed = ['Confirmed', 'Partially Paid', 'Fully Paid'].includes(b.status);
        const scheduledDate = addDaysToIsoDate(b.tourStartDate, -daysBefore);
        const isLateBooking = scheduledDate < today && b.tourStartDate >= today;

        if (b.status === 'Cancelled') {
          const cancelledJob: ScheduledJob = {
            ...(existing || {}),
            bookingId: b.bookingId,
            bookingCode: b.bookingCode,
            customerId: b.customerId || existing?.customerId || b.bookingId,
            customerName: b.customerName,
            emailAddress: b.emailAddress || '',
            tourStartDate: b.tourStartDate,
            tourEndDate: b.tourEndDate,
            adults: b.adults,
            children: b.children,
            totalGuests: b.totalGuests,
            safariEntries: b.safariEntries || [],
            accommodationEntries: b.accommodationEntries || [],
            bookingStatus: b.status,
            scheduledDate,
            reminderType: existing?.reminderType || '3_day_welcome',
            emailStatus: existing?.emailStatus === 'Sent' ? 'Sent' : 'Cancelled',
            lateBookingFlag: isLateBooking,
            sentAt: existing?.sentAt,
            errorMessage: existing?.emailStatus === 'Sent' ? '' : 'Booking cancelled',
            updatedAt: new Date().toISOString(),
          };
          store.jobs[b.bookingId] = cancelledJob;
          syncedJobs.push(cancelledJob);
          continue;
        }

        if (!isConfirmed) continue;

        const tourDateChanged = existing && existing.tourStartDate !== b.tourStartDate;
        const alreadySentSameDate = existing?.emailStatus === 'Sent' && !tourDateChanged;

        let nextStatus: ScheduledJob['emailStatus'] = 'Scheduled';
        if (alreadySentSameDate) {
          nextStatus = 'Sent';
        } else if (!b.emailAddress || !b.emailAddress.includes('@')) {
          nextStatus = 'Skipped';
        } else if (existing?.emailStatus === 'Failed' && !tourDateChanged) {
          nextStatus = 'Failed';
        }

        const job: ScheduledJob = {
          bookingId: b.bookingId,
          bookingCode: b.bookingCode,
          customerId: b.customerId || existing?.customerId || b.bookingId,
          customerName: b.customerName,
          emailAddress: b.emailAddress || '',
          tourStartDate: b.tourStartDate,
          tourEndDate: b.tourEndDate,
          adults: b.adults,
          children: b.children,
          totalGuests: b.totalGuests,
          safariEntries: b.safariEntries || [],
          accommodationEntries: b.accommodationEntries || [],
          bookingStatus: b.status,
          scheduledDate,
          reminderType: isLateBooking ? 'late_booking' : '3_day_welcome',
          emailStatus: nextStatus,
          lateBookingFlag: isLateBooking,
          sentAt: alreadySentSameDate ? existing?.sentAt : '',
          errorMessage:
            nextStatus === 'Skipped'
              ? 'Customer email address is missing.'
              : alreadySentSameDate
                ? ''
                : existing?.errorMessage || '',
          providerMessageId: alreadySentSameDate ? existing?.providerMessageId : '',
          updatedAt: new Date().toISOString(),
        };

        store.jobs[b.bookingId] = job;

        if (
          store.config.autoRemindersEnabled &&
          isLateBooking &&
          store.config.lateBookingRule === 'send_immediately' &&
          job.emailStatus === 'Scheduled'
        ) {
          await sendJobEmail(store, job, false);
        }

        syncedJobs.push(job);
      }
    }

    saveStore(store);
    mirrorEmailStatusToCrmStore(store);
    res.json({ ok: true, jobs: Object.values(store.jobs), logs: store.logs.slice(0, 100) });
  });

  app.get('/api/email/status', requireAuth, (_req, res) => {
    const store = loadStore();
    res.json({
      jobs: Object.values(store.jobs),
      logs: store.logs.slice(0, 150),
    });
  });

  app.post('/api/email/preview', requireAuth, (req: AuthRequest, res) => {
    const store = loadStore();
    const { booking, agencyBrand } = req.body as {
      booking: EmailBookingPayload;
      agencyBrand?: EmailAgencyBrand;
    };
    const brand = agencyBrand || store.agencyBrand;
    const subject = renderWelcomeEmailSubject(
      booking,
      store.config.emailTemplateSubject,
      store.config.reminderDaysBefore || 3,
    );
    const html = renderWelcomeEmailHtml(booking, brand, store.config.emailTemplateIntro);
    res.json({ subject, html });
  });

  app.post('/api/email/send-now', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const store = loadStore();
    const { booking, agencyBrand } = req.body as {
      booking: EmailBookingPayload & { status?: string; customerId?: string };
      agencyBrand?: EmailAgencyBrand;
    };
    if (!booking?.bookingId) {
      res.status(400).json({ error: 'Booking payload is required.' });
      return;
    }
    if (agencyBrand) {
      store.agencyBrand = { ...store.agencyBrand, ...agencyBrand };
    }
    const existing = store.jobs[booking.bookingId];
    const scheduledDate = addDaysToIsoDate(
      booking.tourStartDate,
      -(store.config.reminderDaysBefore || 3),
    );
    const job: ScheduledJob = {
      ...(existing || {}),
      bookingId: booking.bookingId,
      bookingCode: booking.bookingCode,
      customerId: booking.customerId || existing?.customerId || booking.bookingId,
      customerName: booking.customerName,
      emailAddress: booking.emailAddress || '',
      tourStartDate: booking.tourStartDate,
      tourEndDate: booking.tourEndDate,
      adults: booking.adults,
      children: booking.children,
      totalGuests: booking.totalGuests,
      safariEntries: booking.safariEntries || [],
      accommodationEntries: booking.accommodationEntries || [],
      bookingStatus: booking.status || existing?.bookingStatus || 'Confirmed',
      scheduledDate,
      reminderType: 'manual',
      emailStatus: 'Scheduled',
      lateBookingFlag: existing?.lateBookingFlag || false,
      updatedAt: new Date().toISOString(),
    };
    store.jobs[booking.bookingId] = job;
    const result = await sendJobEmail(store, job, true);
    saveStore(store);
    mirrorEmailStatusToCrmStore(store);
    res.json({ ok: result.status === 'Sent', job, log: result.log });
  });

  app.post('/api/email/cancel', requireAuth, requireAdmin, (req: AuthRequest, res) => {
    const store = loadStore();
    const { bookingId } = req.body as { bookingId?: string };
    if (!bookingId || !store.jobs[bookingId]) {
      res.json({ ok: true });
      return;
    }
    if (store.jobs[bookingId].emailStatus !== 'Sent') {
      store.jobs[bookingId].emailStatus = 'Cancelled';
      store.jobs[bookingId].errorMessage = 'Cancelled by administrator';
      store.jobs[bookingId].updatedAt = new Date().toISOString();
      saveStore(store);
      mirrorEmailStatusToCrmStore(store);
    }
    res.json({ ok: true, job: store.jobs[bookingId] });
  });

  app.post('/api/email/run-scheduler', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
    const summary = await runDailySchedulerPass(true);
    const store = loadStore();
    res.json({ ok: true, summary, jobs: Object.values(store.jobs), logs: store.logs.slice(0, 100) });
  });

  app.post('/api/email/test', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const store = loadStore();
    const { toEmail } = req.body as { toEmail?: string };
    if (!toEmail || !toEmail.includes('@')) {
      res.status(400).json({ error: 'Valid recipient email is required.' });
      return;
    }
    const sampleBooking: EmailBookingPayload = {
      bookingId: 'test_preview',
      bookingCode: 'TOS-BKG-TEST',
      customerName: 'Valued Wildlife Guest',
      emailAddress: toEmail,
      tourStartDate: addDaysToIsoDate(todayDateString(), 3),
      tourEndDate: addDaysToIsoDate(todayDateString(), 5),
      totalGuests: 4,
      safariEntries: [
        {
          safariDate: addDaysToIsoDate(todayDateString(), 4),
          zoneName: 'Moharli Gate (Core)',
          shift: 'Morning',
          gypsyCount: 1,
        },
      ],
      accommodationEntries: [
        {
          resortName: 'Tadoba Tiger Valley Resort',
          roomCategory: 'Deluxe Room',
          checkInDate: addDaysToIsoDate(todayDateString(), 3),
          checkOutDate: addDaysToIsoDate(todayDateString(), 5),
          roomsCount: 2,
          mealPlan: 'AP',
        },
      ],
    };
    const subject = `[Test] ${renderWelcomeEmailSubject(sampleBooking, store.config.emailTemplateSubject, store.config.reminderDaysBefore || 3)}`;
    const html = renderWelcomeEmailHtml(sampleBooking, store.agencyBrand, store.config.emailTemplateIntro);
    const result = await dispatchTransactionalEmail(store.config, toEmail, 'Test Recipient', subject, html);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.errorMessage });
      return;
    }
    res.json({ ok: true, providerMessageId: result.providerMessageId, provider: store.config.provider });
  });

  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const errObj = err as { type?: string; status?: number; message?: string };
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    console.error('API route error:', err);
    res.status(errObj?.status || 500).json({ error: errObj?.message || 'Internal server error' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tadoba One Step Solution server running on http://0.0.0.0:${PORT}`);
  });

  // Start automated background scheduler (initial pass after 10s, then every hour)
  setTimeout(() => {
    void runDailySchedulerPass(false);
  }, 10_000);
  setInterval(() => {
    void runDailySchedulerPass(false);
  }, 60 * 60 * 1000);
}

void startServer();
