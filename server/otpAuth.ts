import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import nodemailer from 'nodemailer';
import type { AppUser } from '../src/types/domain.ts';
import {
  DATA_DIR,
  ensureDataDir,
  findUserByEmail,
  readCrmStore,
  writeJsonAtomic,
} from './crmStore.ts';

export const OTP_SENDER_EMAIL = 'tadobaonestepsolution@gmail.com';
export const GMAIL_SMTP_HOST = 'smtp.gmail.com';
export const GMAIL_SMTP_PORT = 587;

const AUTH_STORE_PATH = path.resolve(DATA_DIR, 'auth-store.json');
const SECRET_KEY_PATH = path.resolve(DATA_DIR, 'auth-secret.key');
const SESSION_COOKIE_NAME = 'tadoba_session';

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_REQUESTS_PER_EMAIL_WINDOW = 5;
const MAX_REQUESTS_PER_IP_WINDOW = 15;
const MAX_OTP_ATTEMPTS = 5;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

interface OtpChallenge {
  email: string;
  salt: string;
  otpHash: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  used: boolean;
}

interface SessionRecord {
  tokenHash: string;
  uid: string;
  email: string;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
}

interface AuthStore {
  challenges: Record<string, OtpChallenge>;
  emailRequestTimestamps: Record<string, number[]>;
  ipRequestTimestamps: Record<string, number[]>;
  sessions: Record<string, SessionRecord>;
}

let cachedSecret: string | null = null;

function getAuthSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (cachedSecret) return cachedSecret;
  ensureDataDir();
  if (fs.existsSync(SECRET_KEY_PATH)) {
    const fileSecret = fs.readFileSync(SECRET_KEY_PATH, 'utf8').trim();
    if (fileSecret.length >= 32) {
      cachedSecret = fileSecret;
      return cachedSecret;
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_KEY_PATH, generated, { encoding: 'utf8', mode: 0o600 });
  cachedSecret = generated;
  return generated;
}

function readAuthStore(): AuthStore {
  ensureDataDir();
  if (!fs.existsSync(AUTH_STORE_PATH)) {
    const empty: AuthStore = {
      challenges: {},
      emailRequestTimestamps: {},
      ipRequestTimestamps: {},
      sessions: {},
    };
    writeJsonAtomic(AUTH_STORE_PATH, empty);
    return empty;
  }
  try {
    const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AuthStore>;
    const now = Date.now();
    const store: AuthStore = {
      challenges: parsed.challenges || {},
      emailRequestTimestamps: parsed.emailRequestTimestamps || {},
      ipRequestTimestamps: parsed.ipRequestTimestamps || {},
      sessions: parsed.sessions || {},
    };
    // Prune expired sessions and stale challenges
    for (const [key, sess] of Object.entries(store.sessions)) {
      if (!sess || sess.expiresAt <= now) {
        delete store.sessions[key];
      }
    }
    for (const [key, ch] of Object.entries(store.challenges)) {
      if (!ch || ch.expiresAt + 60 * 60 * 1000 <= now) {
        delete store.challenges[key];
      }
    }
    return store;
  } catch {
    return {
      challenges: {},
      emailRequestTimestamps: {},
      ipRequestTimestamps: {},
      sessions: {},
    };
  }
}

function writeAuthStore(store: AuthStore): void {
  writeJsonAtomic(AUTH_STORE_PATH, store);
}

function hashOtp(email: string, salt: string, otp: string): string {
  return crypto
    .createHmac('sha256', getAuthSecret())
    .update(`${email}:${salt}:${otp}`)
    .digest('hex');
}

function hashSessionToken(token: string): string {
  return crypto.createHmac('sha256', getAuthSecret()).update(`sess:${token}`).digest('hex');
}

export function normalizeEmail(email: unknown): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function isValidEmailFormat(email: string): boolean {
  return email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function resolveGmailAppPassword(storePassFallback?: string): string {
  const raw =
    process.env.GMAIL_APP_PASSWORD?.trim() ||
    process.env.SMTP_PASS?.trim() ||
    (storePassFallback || '').trim();
  const cleaned = raw.replace(/^['"]+|['"]+$/g, '').replace(/\s+/g, '');
  if (!cleaned || /^my_gmail_app_password$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function createGmailStartTlsTransport(appPassword: string) {
  return nodemailer.createTransport({
    host: GMAIL_SMTP_HOST,
    port: GMAIL_SMTP_PORT,
    secure: false, // STARTTLS upgrade on port 587
    requireTLS: true,
    auth: {
      user: OTP_SENDER_EMAIL,
      pass: appPassword,
    },
  });
}

function renderOtpEmailHtml(otp: string, recipientName: string): string {
  const safeName = recipientName
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:24px;background-color:#F5F0E5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1A241E;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:540px;margin:0 auto;background:#FFFFFF;border:1px solid #D9D2C3;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background-color:#123D2B;padding:24px 28px;border-bottom:3px solid #B59A62;">
        <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#B59A62;font-weight:700;">
          TADOBA ONE STEP SOLUTION
        </div>
        <div style="margin-top:6px;font-size:20px;font-weight:700;color:#F5F0E5;">
          Portal Verification Code
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#27352D;">
          Hello ${safeName || 'Team Member'},
        </p>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#27352D;">
          Use the 6-digit one-time password below to sign in to the <strong>Tadoba One Step Solution</strong> Operations Portal:
        </p>
        <div style="margin:0 0 22px;padding:18px 20px;background-color:#F5F0E5;border:1px solid #B59A62;border-radius:10px;text-align:center;">
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.8px;color:#55635B;margin-bottom:8px;">
            One-Time Verification Code
          </div>
          <div style="font-family:'Courier New',monospace;font-size:34px;font-weight:800;letter-spacing:10px;color:#123D2B;">
            ${otp}
          </div>
        </div>
        <p style="margin:0 0 10px;font-size:13px;line-height:1.5;color:#44524A;">
          <strong>Expires in 5 minutes.</strong> This code can only be used once.
        </p>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#66746C;">
          If you did not request this sign-in code, you can safely ignore this email. Never share your verification code with anyone.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px;background-color:#123D2B;color:#D8D2C5;font-size:11px;text-align:center;">
        Tadoba One Step Solution &middot; Sent securely via ${OTP_SENDER_EMAIL}
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function requestEmailOtp(params: {
  emailRaw: unknown;
  ip: string;
  storeSmtpPassFallback?: string;
}): Promise<{
  ok: boolean;
  status: number;
  message?: string;
  error?: string;
  setupRequired?: boolean;
  cooldownSeconds?: number;
  expiresInSeconds?: number;
}> {
  const email = normalizeEmail(params.emailRaw);
  if (!isValidEmailFormat(email)) {
    return { ok: false, status: 400, error: 'Please enter a valid email address.' };
  }

  const crmStore = readCrmStore();
  const registeredUser = findUserByEmail(crmStore, email);
  if (!registeredUser || !registeredUser.active) {
    return {
      ok: false,
      status: 403,
      error:
        'This email address is not registered or active for portal access. Contact an administrator.',
    };
  }

  const appPassword = resolveGmailAppPassword(params.storeSmtpPassFallback);
  if (!appPassword) {
    return {
      ok: false,
      status: 503,
      setupRequired: true,
      error:
        'Gmail SMTP App Password is not configured. Add a 16-letter GMAIL_APP_PASSWORD in AI Studio Settings → Secrets for tadobaonestepsolution@gmail.com.',
    };
  }

  if (appPassword.length !== 16 || !/^[a-z]{16}$/i.test(appPassword)) {
    return {
      ok: false,
      status: 503,
      setupRequired: true,
      error: `Gmail requires a 16-letter Google App Password (current GMAIL_APP_PASSWORD is ${appPassword.length} characters; regular Gmail passwords are blocked by Google).`,
    };
  }

  const now = Date.now();
  const authStore = readAuthStore();
  const existingChallenge = authStore.challenges[email];

  if (existingChallenge && !existingChallenge.used) {
    const elapsed = now - existingChallenge.createdAt;
    if (elapsed < RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      return {
        ok: false,
        status: 429,
        cooldownSeconds: waitSec,
        error: `Please wait ${waitSec}s before requesting another OTP.`,
      };
    }
  }

  const emailReqs = (authStore.emailRequestTimestamps[email] || []).filter(
    (ts) => now - ts < RATE_WINDOW_MS,
  );
  if (emailReqs.length >= MAX_REQUESTS_PER_EMAIL_WINDOW) {
    return {
      ok: false,
      status: 429,
      error: 'Too many OTP requests for this email. Please try again in 15 minutes.',
    };
  }

  const ipKey = params.ip || 'unknown';
  const ipReqs = (authStore.ipRequestTimestamps[ipKey] || []).filter(
    (ts) => now - ts < RATE_WINDOW_MS,
  );
  if (ipReqs.length >= MAX_REQUESTS_PER_IP_WINDOW) {
    return {
      ok: false,
      status: 429,
      error: 'Too many OTP requests from this network. Please wait a few minutes.',
    };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(email, salt, otp);

  try {
    const transporter = createGmailStartTlsTransport(appPassword);
    await transporter.sendMail({
      from: `"Tadoba One Step Solution" <${OTP_SENDER_EMAIL}>`,
      to: registeredUser.email,
      replyTo: OTP_SENDER_EMAIL,
      subject: `${otp} is your Tadoba One Step Solution login OTP`,
      text: `Your Tadoba One Step Solution verification code is ${otp}. It expires in 5 minutes and can only be used once.`,
      html: renderOtpEmailHtml(otp, registeredUser.displayName),
    });
  } catch (err) {
    const errObj = err as { code?: string; responseCode?: number; message?: string };
    const isAuthError =
      errObj?.code === 'EAUTH' || errObj?.responseCode === 535 || errObj?.responseCode === 534;
    if (isAuthError) {
      console.warn(
        'Gmail OTP SMTP auth rejected (App Password invalid or revoked):',
        errObj?.responseCode || errObj?.code || '',
      );
      return {
        ok: false,
        status: 503,
        setupRequired: true,
        error: `Gmail rejected the 16-letter App Password for ${OTP_SENDER_EMAIL}. Confirm 2-Step Verification is enabled and the App Password was generated on ${OTP_SENDER_EMAIL}.`,
      };
    }
    console.warn('Gmail OTP SMTP delivery failed:', errObj?.code || '', errObj?.message || err);
    return {
      ok: false,
      status: 502,
      error:
        'Unable to reach Gmail SMTP (smtp.gmail.com:587). Please retry in a moment.',
    };
  }

  authStore.challenges[email] = {
    email,
    salt,
    otpHash,
    createdAt: now,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    used: false,
  };
  authStore.emailRequestTimestamps[email] = [...emailReqs, now];
  authStore.ipRequestTimestamps[ipKey] = [...ipReqs, now];
  writeAuthStore(authStore);

  return {
    ok: true,
    status: 200,
    message: `A 6-digit verification code has been sent to ${registeredUser.email}.`,
    cooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
  };
}

export function verifyEmailOtp(params: {
  emailRaw: unknown;
  otpRaw: unknown;
}): {
  ok: boolean;
  status: number;
  error?: string;
  attemptsRemaining?: number;
  user?: AppUser;
  sessionToken?: string;
  expiresAt?: number;
} {
  const email = normalizeEmail(params.emailRaw);
  const otp = typeof params.otpRaw === 'string' ? params.otpRaw.replace(/\s+/g, '') : '';

  if (!isValidEmailFormat(email)) {
    return { ok: false, status: 400, error: 'Please enter a valid email address.' };
  }
  if (!/^\d{6}$/.test(otp)) {
    return { ok: false, status: 400, error: 'Please enter the exact 6-digit numeric OTP.' };
  }

  const crmStore = readCrmStore();
  const registeredUser = findUserByEmail(crmStore, email);
  if (!registeredUser || !registeredUser.active) {
    return {
      ok: false,
      status: 403,
      error: 'This email address is not registered or is inactive.',
    };
  }

  const authStore = readAuthStore();
  const challenge = authStore.challenges[email];
  if (!challenge || challenge.used) {
    return {
      ok: false,
      status: 400,
      error: 'No active OTP found. Please request a new verification code.',
    };
  }

  const now = Date.now();
  if (now > challenge.expiresAt) {
    challenge.used = true;
    writeAuthStore(authStore);
    return {
      ok: false,
      status: 400,
      error: 'Your OTP has expired after 5 minutes. Please request a new code.',
    };
  }

  if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
    challenge.used = true;
    writeAuthStore(authStore);
    return {
      ok: false,
      status: 429,
      attemptsRemaining: 0,
      error: 'Maximum incorrect attempts reached. Please request a new OTP.',
    };
  }

  const expectedBuf = Buffer.from(challenge.otpHash, 'hex');
  const candidateBuf = Buffer.from(hashOtp(email, challenge.salt, otp), 'hex');
  const matches =
    expectedBuf.length === candidateBuf.length && crypto.timingSafeEqual(expectedBuf, candidateBuf);

  if (!matches) {
    challenge.attempts += 1;
    const remaining = Math.max(0, MAX_OTP_ATTEMPTS - challenge.attempts);
    if (remaining === 0) {
      challenge.used = true;
    }
    writeAuthStore(authStore);
    return {
      ok: false,
      status: remaining === 0 ? 429 : 401,
      attemptsRemaining: remaining,
      error:
        remaining === 0
          ? 'Too many incorrect OTP attempts. This code has been locked—request a new OTP.'
          : `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
    };
  }

  // Single-use OTP consumption
  challenge.used = true;
  delete authStore.challenges[email];

  const sessionToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(sessionToken);
  const expiresAt = now + SESSION_TTL_MS;

  authStore.sessions[tokenHash] = {
    tokenHash,
    uid: registeredUser.uid,
    email: registeredUser.email,
    createdAt: now,
    lastActiveAt: now,
    expiresAt,
  };
  writeAuthStore(authStore);

  return {
    ok: true,
    status: 200,
    user: registeredUser,
    sessionToken,
    expiresAt,
  };
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        result[k] = decodeURIComponent(v);
      } catch {
        result[k] = v;
      }
    }
  }
  return result;
}

export function extractSessionToken(req: Request): string {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  return '';
}

export function authenticateSession(req: Request): {
  user: AppUser | null;
  expiresAt?: number;
} {
  const token = extractSessionToken(req);
  if (!token || token.length < 32) {
    return { user: null };
  }
  const tokenHash = hashSessionToken(token);
  const authStore = readAuthStore();
  const sess = authStore.sessions[tokenHash];
  const now = Date.now();
  if (!sess || sess.expiresAt <= now) {
    if (sess) {
      delete authStore.sessions[tokenHash];
      writeAuthStore(authStore);
    }
    return { user: null };
  }

  const crmStore = readCrmStore();
  const user =
    crmStore.users[sess.uid] || findUserByEmail(crmStore, sess.email);
  if (!user || !user.active) {
    delete authStore.sessions[tokenHash];
    writeAuthStore(authStore);
    return { user: null };
  }

  // Sliding session renewal when active
  if (now - sess.lastActiveAt > 5 * 60 * 1000) {
    sess.lastActiveAt = now;
    sess.expiresAt = now + SESSION_TTL_MS;
    writeAuthStore(authStore);
  }

  return { user, expiresAt: sess.expiresAt };
}

export function revokeSession(req: Request): void {
  const token = extractSessionToken(req);
  if (!token) return;
  const tokenHash = hashSessionToken(token);
  const authStore = readAuthStore();
  if (authStore.sessions[tokenHash]) {
    delete authStore.sessions[tokenHash];
    writeAuthStore(authStore);
  }
}

function isHttpsRequest(req: Request): boolean {
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || fwdProto.includes('https');
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function verifyCsrfProtection(req: Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
    return true;
  }
  const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
  if (hasCustomHeader) return true;

  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === String(host)) return true;
    } catch {
      return false;
    }
  }
  // Allow same-origin requests without Origin header only if Authorization Bearer or curl non-cookie
  if (!req.headers.cookie) return true;
  return false;
}
