import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  renderWelcomeEmailHtml,
  renderWelcomeEmailSubject,
  type EmailAgencyBrand,
  type EmailBookingPayload,
} from './src/lib/emailTemplate.ts';

dotenv.config();

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'email-scheduler.json');

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

type EmailProviderType = 'gmail_oauth' | 'gmail_smtp' | 'resend' | 'sendgrid' | 'smtp' | 'simulation';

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
    provider: process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD
      ? 'gmail_smtp'
      : process.env.RESEND_API_KEY
        ? 'resend'
        : process.env.SENDGRID_API_KEY
          ? 'sendgrid'
          : process.env.SMTP_HOST
            ? 'smtp'
            : 'gmail_oauth',
    senderName: process.env.EMAIL_FROM_NAME || 'Tadoba One Step Solution',
    senderEmail: process.env.GMAIL_USER || process.env.EMAIL_FROM_ADDRESS || 'tadobaonestepsolution@gmail.com',
    replyToEmail: process.env.GMAIL_USER || process.env.EMAIL_FROM_ADDRESS || 'tadobaonestepsolution@gmail.com',
    apiKey: '',
    smtpHost: process.env.SMTP_HOST || '',
    smtpPort: Number(process.env.SMTP_PORT || 587),
    smtpUser: process.env.GMAIL_USER || process.env.SMTP_USER || '',
    smtpPass: '',
    smtpSecure: Number(process.env.SMTP_PORT || 587) === 465,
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
    emailAddress: 'tadobaonestepsolution@gmail.com',
    website: '',
    officeAddress: '',
  },
  jobs: {},
  logs: [],
};

function loadStore(): SchedulerStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2), 'utf8');
      return structuredClone(DEFAULT_STORE);
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SchedulerStore>;
    const mergedConfig: EmailProviderConfig = {
      ...DEFAULT_STORE.config,
      ...(parsed.config || {}),
    };
    if (!['gmail_oauth', 'gmail_smtp', 'resend', 'sendgrid', 'smtp', 'simulation'].includes(mergedConfig.provider)) {
      mergedConfig.provider = 'gmail_oauth';
    }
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
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    store.logs = store.logs.slice(0, 500);
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (error) {
    console.error('Failed to save scheduler store:', error);
  }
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

function encodeGmailMimeBase64Url(
  fromHeader: string,
  toEmail: string,
  replyTo: string,
  subject: string,
  html: string,
): string {
  const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
  const mime = [
    `From: ${fromHeader}`,
    `To: ${toEmail}`,
    `Reply-To: ${replyTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(html, 'utf8').toString('base64').match(/.{1,76}/g)?.join('\r\n') || '',
  ].join('\r\n');
  return Buffer.from(mime, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function dispatchTransactionalEmail(
  config: EmailProviderConfig,
  toEmail: string,
  toName: string,
  subject: string,
  html: string,
  gmailAccessToken?: string,
): Promise<{ ok: boolean; providerMessageId?: string; errorMessage?: string }> {
  const senderEmail = config.senderEmail || 'tadobaonestepsolution@gmail.com';
  const senderName = config.senderName || 'Tadoba One Step Solution';
  const replyTo = config.replyToEmail || senderEmail;

  if (config.provider === 'simulation') {
    const simId = `sim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return { ok: true, providerMessageId: simId };
  }

  if (config.provider === 'gmail_oauth') {
    if (!gmailAccessToken) {
      return {
        ok: false,
        errorMessage: 'Gmail account session is not connected. Click "Connect Gmail" or configure Gmail App Password for background sending.',
      };
    }
    const raw = encodeGmailMimeBase64Url(
      `"${senderName}" <${senderEmail}>`,
      toEmail,
      replyTo,
      subject,
      html,
    );
    const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${gmailAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });
    const data = (await resp.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
    if (!resp.ok) {
      return {
        ok: false,
        errorMessage: data.error?.message || `Gmail API returned HTTP ${resp.status}`,
      };
    }
    return { ok: true, providerMessageId: data.id || `gmail_${Date.now()}` };
  }

  if (config.provider === 'gmail_smtp') {
    const user = config.smtpUser || process.env.GMAIL_USER || senderEmail;
    const pass = config.smtpPass || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || '';
    if (!user || !pass) {
      return {
        ok: false,
        errorMessage: 'Missing Gmail address or 16-character Google App Password.',
      };
    }
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
    });
    const info = await transporter.sendMail({
      from: `"${senderName}" <${user}>`,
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
    const host = config.smtpHost || process.env.SMTP_HOST || '';
    const port = Number(config.smtpPort || process.env.SMTP_PORT || 587);
    const user = config.smtpUser || process.env.SMTP_USER || '';
    const pass = config.smtpPass || process.env.SMTP_PASS || '';
    if (!host || !user || !pass) {
      return { ok: false, errorMessage: 'Missing SMTP host, username, or password (Amazon SES / SMTP).' };
    }
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: config.smtpSecure ?? port === 465,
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

async function sendJobEmail(
  store: SchedulerStore,
  job: ScheduledJob,
  manualOverride = false,
  gmailAccessToken?: string,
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
      gmailAccessToken,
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

async function runDailySchedulerPass(
  forceIgnoreAutoToggle = false,
  gmailAccessToken?: string,
): Promise<{
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
}> {
  const store = loadStore();
  if (!store.config.autoRemindersEnabled && !forceIgnoreAutoToggle) {
    return { processed: 0, sent: 0, failed: 0, skipped: 0 };
  }

  // If Gmail OAuth is selected and this is an unattended background cron pass without a session token,
  // keep jobs Scheduled so they are not prematurely marked Failed.
  if (store.config.provider === 'gmail_oauth' && !gmailAccessToken && !forceIgnoreAutoToggle) {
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
      const res = await sendJobEmail(store, job, false, gmailAccessToken);
      if (res.status === 'Sent') sent += 1;
      if (res.status === 'Failed') failed += 1;
      if (res.status === 'Skipped') skipped += 1;
    }
  }

  if (processed > 0) {
    saveStore(store);
  }
  return { processed, sent, failed, skipped };
}

const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty bearer token' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Forbidden: Verified email required' });
      return;
    }
    req.user = decoded;
    next();
  } catch (err) {
    console.error('Firebase token verification error:', err);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  interface PreparedPdfEntry {
    buffer: Buffer;
    filename: string;
    expiresAt: number;
  }

  const PDF_TTL_MS = 5 * 60 * 1000;
  const MAX_PREPARED_PDFS = 50;
  const MAX_PDF_BYTES = 10 * 1024 * 1024;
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

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'tadoba-one-step-solution' });
  });

  app.post(
    '/api/pdf/prepare',
    express.json({ limit: '15mb' }),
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
        res.status(400).json({ error: 'PDF payload is empty or exceeds the 10 MB limit.' });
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

  app.get('/api/email/config', requireAuth, (_req, res) => {
    const store = loadStore();
    const c = store.config;
    res.json({
      provider: c.provider,
      senderName: c.senderName,
      senderEmail: c.senderEmail,
      replyToEmail: c.replyToEmail,
      smtpHost: c.smtpHost || '',
      smtpPort: c.smtpPort || 587,
      smtpUser: c.smtpUser || '',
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

  app.post('/api/email/config', requireAuth, (req: AuthRequest, res) => {
    const store = loadStore();
    const body = req.body as Partial<EmailProviderConfig> & { agencyBrand?: EmailAgencyBrand };
    if (body.provider && ['gmail_oauth', 'gmail_smtp', 'resend', 'sendgrid', 'smtp', 'simulation'].includes(body.provider)) {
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
          const gmailToken = req.header('x-gmail-access-token') || undefined;
          await sendJobEmail(store, job, false, gmailToken);
        }

        syncedJobs.push(job);
      }
    }

    saveStore(store);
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

  app.post('/api/email/send-now', requireAuth, async (req: AuthRequest, res) => {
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
    const gmailToken = req.header('x-gmail-access-token') || undefined;
    const result = await sendJobEmail(store, job, true, gmailToken);
    saveStore(store);
    res.json({ ok: result.status === 'Sent', job, log: result.log });
  });

  app.post('/api/email/cancel', requireAuth, (req: AuthRequest, res) => {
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
    }
    res.json({ ok: true, job: store.jobs[bookingId] });
  });

  app.post('/api/email/run-scheduler', requireAuth, async (req: AuthRequest, res) => {
    const gmailToken = req.header('x-gmail-access-token') || undefined;
    const summary = await runDailySchedulerPass(true, gmailToken);
    const store = loadStore();
    res.json({ ok: true, summary, jobs: Object.values(store.jobs), logs: store.logs.slice(0, 100) });
  });

  app.post('/api/email/test', requireAuth, async (req: AuthRequest, res) => {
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
    const gmailToken = req.header('x-gmail-access-token') || undefined;
    const result = await dispatchTransactionalEmail(store.config, toEmail, 'Test Recipient', subject, html, gmailToken);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.errorMessage });
      return;
    }
    res.json({ ok: true, providerMessageId: result.providerMessageId, provider: store.config.provider });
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
