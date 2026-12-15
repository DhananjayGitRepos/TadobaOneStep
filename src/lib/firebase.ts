import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const BOOTSTRAP_ADMIN_EMAIL = 'truesathivehicleinsurance@gmail.com';
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const databaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-ab1a2d1f-1d77-4170-9dd7-e454ecf461e5';
export const db = getFirestore(app, databaseId);
export const auth = getAuth(app);

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.addScope(GMAIL_SEND_SCOPE);

// In-memory cache only for Gmail OAuth access token (never stored in localStorage/sessionStorage)
let cachedGmailAccessToken: string | null = null;

onAuthStateChanged(auth, (user) => {
  if (!user) {
    cachedGmailAccessToken = null;
  }
});

export const signInWithGoogle = async () => {
  const result = await signInWithPopup(auth, googleAuthProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedGmailAccessToken = credential.accessToken;
  }
  return result;
};

export const connectGmailAccess = async (): Promise<string> => {
  const gmailProvider = new GoogleAuthProvider();
  gmailProvider.addScope(GMAIL_SEND_SCOPE);
  if (auth.currentUser?.email) {
    gmailProvider.setCustomParameters({ login_hint: auth.currentUser.email });
  }
  const result = await signInWithPopup(auth, gmailProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Could not obtain Gmail send permission from Google.');
  }
  cachedGmailAccessToken = credential.accessToken;
  return cachedGmailAccessToken;
};

export const getGmailAccessToken = (): string | null => cachedGmailAccessToken;
export const hasGmailAccessToken = (): boolean => Boolean(cachedGmailAccessToken);
export const clearGmailAccessToken = (): void => {
  cachedGmailAccessToken = null;
};

export const logOut = async () => {
  cachedGmailAccessToken = null;
  await signOut(auth);
};

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: the client is offline.');
    }
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (cachedGmailAccessToken && !headers.has('X-Gmail-Access-Token')) {
    headers.set('X-Gmail-Access-Token', cachedGmailAccessToken);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendPdfViaGmailApi(params: {
  toEmail: string;
  subject: string;
  bodyText: string;
  filename: string;
  pdfBase64: string;
}): Promise<{ id: string }> {
  let accessToken = getGmailAccessToken();
  if (!accessToken) {
    accessToken = await connectGmailAccess();
  }

  const boundary = `tadoba_${Date.now().toString(36)}`;
  const cleanBase64 = params.pdfBase64.replace(/^data:[^;]+;base64,/, '');
  const wrappedPdf = cleanBase64.match(/.{1,76}/g)?.join('\r\n') || cleanBase64;
  const senderEmail = auth.currentUser?.email || '';

  const mimeLines = [
    ...(senderEmail ? [`From: ${senderEmail}`] : []),
    `To: ${params.toEmail}`,
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(params.subject)))}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    params.bodyText,
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${params.filename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${params.filename}"`,
    '',
    wrappedPdf,
    `--${boundary}--`,
  ].join('\r\n');

  const raw = toBase64Url(new TextEncoder().encode(mimeLines));

  const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (resp.status === 401) {
    clearGmailAccessToken();
    throw new Error('Gmail session expired. Please reconnect Gmail and try again.');
  }

  if (!resp.ok) {
    const errData = (await resp.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errData.error?.message || `Gmail send failed (HTTP ${resp.status}).`);
  }

  const data = (await resp.json()) as { id?: string };
  return { id: data.id || `gmail_${Date.now()}` };
}
