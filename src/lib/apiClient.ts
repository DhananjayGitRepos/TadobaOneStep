import type { AppUser } from '../types/domain.ts';

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function registerUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(input, {
    ...init,
    credentials: 'include',
    headers,
  });
  if (resp.status === 401 && unauthorizedHandler && !input.startsWith('/api/auth/')) {
    unauthorizedHandler();
  }
  return resp;
}

export async function fetchSessionUser(): Promise<{
  authenticated: boolean;
  user?: AppUser;
  expiresAt?: number;
}> {
  const resp = await authFetch('/api/auth/session', { method: 'GET' });
  if (!resp.ok) {
    return { authenticated: false };
  }
  return (await resp.json()) as {
    authenticated: boolean;
    user?: AppUser;
    expiresAt?: number;
  };
}

export async function requestOtpCode(email: string): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
  setupRequired?: boolean;
  cooldownSeconds?: number;
  expiresInSeconds?: number;
}> {
  const resp = await authFetch('/api/auth/otp/request', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
    setupRequired?: boolean;
    cooldownSeconds?: number;
    expiresInSeconds?: number;
  };
  return {
    ok: resp.ok && Boolean(data.ok),
    message: data.message,
    error: data.error || (!resp.ok ? `Request failed (HTTP ${resp.status})` : undefined),
    setupRequired: Boolean(data.setupRequired),
    cooldownSeconds: data.cooldownSeconds,
    expiresInSeconds: data.expiresInSeconds,
  };
}

export async function verifyOtpCode(
  email: string,
  otp: string,
): Promise<{
  ok: boolean;
  user?: AppUser;
  expiresAt?: number;
  error?: string;
  attemptsRemaining?: number;
}> {
  const resp = await authFetch('/api/auth/otp/verify', {
    method: 'POST',
    body: JSON.stringify({ email, otp }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    user?: AppUser;
    expiresAt?: number;
    error?: string;
    attemptsRemaining?: number;
  };
  return {
    ok: resp.ok && Boolean(data.ok),
    user: data.user,
    expiresAt: data.expiresAt,
    error: data.error || (!resp.ok ? `Verification failed (HTTP ${resp.status})` : undefined),
    attemptsRemaining: data.attemptsRemaining,
  };
}

export async function logOut(): Promise<void> {
  await authFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
}

export async function sendPdfViaEmailApi(params: {
  toEmail: string;
  subject: string;
  bodyText: string;
  filename: string;
  pdfBase64: string;
}): Promise<{ id: string }> {
  const resp = await authFetch('/api/email/send-pdf', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = (await resp.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Email delivery failed (HTTP ${resp.status}).`);
  }
  return { id: data.id || `smtp_${Date.now()}` };
}
