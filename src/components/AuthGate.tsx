import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { SafeImage } from './BrandMark.tsx';
import { requestOtpCode, verifyOtpCode } from '../lib/apiClient.ts';
import type { AppUser } from '../types/domain.ts';

const AGENCY_LOGO_URL = '/assets/aistudio/WhatsApp_Image_2026-12-16_at_8.59.05_PM_9dfb5eaa.jpeg';

interface LoginScreenProps {
  errorMsg?: string;
  onAuthenticated: (user: AppUser) => void;
}

export function LoginScreen({ errorMsg, onAuthenticated }: LoginScreenProps) {
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [email, setEmail] = useState('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [expiryCountdown, setExpiryCountdown] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [localError, setLocalError] = useState('');
  const [setupRequired, setSetupRequired] = useState(false);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  useEffect(() => {
    if (expiryCountdown <= 0) return;
    const id = window.setInterval(() => {
      setExpiryCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [expiryCountdown]);

  useEffect(() => {
    if (step === 'otp') {
      window.setTimeout(() => inputRefs.current[0]?.focus(), 50);
    }
  }, [step]);

  const formatCountdown = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanedEmail = email.trim().toLowerCase();
    if (!cleanedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanedEmail)) {
      setLocalError('Please enter a valid registered email address.');
      return;
    }

    setSendingOtp(true);
    setLocalError('');
    setStatusMessage('');
    setSetupRequired(false);

    try {
      const result = await requestOtpCode(cleanedEmail);
      if (!result.ok) {
        if (result.cooldownSeconds && result.cooldownSeconds > 0) {
          setResendCooldown(result.cooldownSeconds);
        }
        setSetupRequired(Boolean(result.setupRequired));
        setLocalError(result.error || 'Unable to send verification OTP.');
        return;
      }

      setEmail(cleanedEmail);
      setDigits(['', '', '', '', '', '']);
      setResendCooldown(result.cooldownSeconds || 60);
      setExpiryCountdown(result.expiresInSeconds || 300);
      setStatusMessage(
        result.message || `6-digit verification code sent to ${cleanedEmail}.`,
      );
      setStep('otp');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send OTP right now.');
    } finally {
      setSendingOtp(false);
    }
  };

  const otpCode = digits.join('');

  const handleDigitChange = (index: number, rawVal: string) => {
    const cleaned = rawVal.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    // Handle paste or autofill across remaining boxes
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      for (let i = 0; i < chars.length; i += 1) {
        next[i] = chars[i];
      }
      setDigits(next);
      const focusIdx = Math.min(5, chars.length - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = '';
      setDigits(next);
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i];
    }
    setDigits(next);
    inputRefs.current[Math.min(5, pasted.length - 1)]?.focus();
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(otpCode)) {
      setLocalError('Please enter all 6 digits of your verification code.');
      return;
    }

    setVerifyingOtp(true);
    setLocalError('');
    try {
      const result = await verifyOtpCode(email.trim().toLowerCase(), otpCode);
      if (!result.ok || !result.user) {
        setLocalError(result.error || 'OTP verification failed.');
        if (result.attemptsRemaining === 0) {
          setDigits(['', '', '', '', '', '']);
        }
        return;
      }
      onAuthenticated(result.user);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to verify OTP.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const err = localError || errorMsg;

  return (
    <div className="min-h-screen bg-[#F5F0E5] grid lg:grid-cols-12 items-stretch">
      {/* Editorial Forest Panel */}
      <div className="lg:col-span-7 relative overflow-hidden bg-[#123D2B] min-h-[290px] lg:min-h-screen">
        <SafeImage
          src="/src/assets/images/tadoba_safari_banner_1797350589148.jpg"
          alt="Tadoba One Step Solution safari Gypsy on a sunlit forest trail"
          className="w-full h-full object-cover opacity-50"
          fallbackTitle="TADOBA ONE STEP SOLUTION"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0C291D]/95 via-[#123D2B]/65 to-[#123D2B]/75" />

        <div className="relative lg:absolute lg:inset-0 flex flex-col justify-between p-6 sm:p-10 lg:p-14 h-full">
          <div className="flex items-center gap-3.5">
            <img
              src={AGENCY_LOGO_URL}
              alt="Tadoba One Step Solution"
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-full object-cover border-2 border-[#B59A62] shadow-md shrink-0"
            />
            <div>
              <div className="text-sm sm:text-base font-bold tracking-wider uppercase text-[#F5F0E5] font-display">
                TADOBA ONE STEP SOLUTION
              </div>
              <div className="text-[11px] tracking-widest uppercase text-[#B59A62]">
                Wildlife Safari &amp; Tourism Operations
              </div>
            </div>
          </div>

          <div className="mt-8 lg:mt-0 text-[#F5F0E5]">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-widest uppercase text-[#B59A62] mb-3">
              <span className="w-6 h-px bg-[#B59A62]" />
              Tadoba Andhari Tiger Reserve
            </div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight leading-tight max-w-xl text-balance">
              Safari Quotations, Tax Invoices &amp; Guest Operations Portal
            </h1>
            <p className="mt-3 text-sm text-[#E2DDD0] max-w-lg leading-relaxed">
              Protected workspace for customer records, safari &amp; resort rate masters,
              GST-ready billing, payment receipts, profit analytics, and automated welcome emails.
            </p>

            <div className="mt-6 pt-5 border-t border-[#B59A62]/25 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-[#E2DDD0]">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#B59A62] shrink-0" />
                <span>Gmail OTP Verification</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#B59A62] shrink-0" />
                <span>5-Minute Code Validity</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#B59A62] shrink-0" />
                <span>Encrypted Session Access</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Warm Ivory Login Stage */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-[#F5F0E5]">
        <div className="w-full max-w-md">
          <div className="flex items-center gap-3.5 mb-7">
            <img
              src={AGENCY_LOGO_URL}
              alt="Tadoba One Step Solution logo"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-full object-cover border border-[#B59A62] shrink-0"
            />
            <div>
              <div className="text-lg font-semibold text-[#123D2B] tracking-tight font-display">
                TADOBA ONE STEP SOLUTION
              </div>
              <div className="text-xs text-[#54645B]">Secure Email OTP Sign-In</div>
            </div>
          </div>

          <div className="bg-white border border-[#B59A62]/45 rounded-2xl p-6 sm:p-7 shadow-sm">
            {step === 'email' ? (
              <form onSubmit={handleRequestOtp} className="space-y-5">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#B59A62] mb-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    Step 1 of 2
                  </div>
                  <h2 className="text-xl font-semibold text-[#123D2B]">
                    Sign in with Registered Email
                  </h2>
                  <p className="text-xs text-[#54645B] mt-1 leading-relaxed">
                    Enter your authorized agency email address. We will send a one-time 6-digit
                    verification code to your inbox.
                  </p>
                </div>

                {err && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 leading-relaxed space-y-2"
                  >
                    <div>{err}</div>
                    {setupRequired && (
                      <ol className="list-decimal pl-4 space-y-1 text-[11px] text-red-900 border-t border-red-200 pt-2">
                        <li>
                          Sign in to <strong>tadobaonestepsolution@gmail.com</strong> →{' '}
                          <strong>Google Account → Security</strong>.
                        </li>
                        <li>
                          Turn on <strong>2-Step Verification</strong>, open{' '}
                          <strong>App passwords</strong>, and generate a <strong>16-letter App Password</strong>.
                        </li>
                        <li>
                          Paste that 16-letter password into <strong>GMAIL_APP_PASSWORD</strong> in AI Studio{' '}
                          <strong>Settings → Secrets</strong>, then click <strong>Send OTP</strong>.
                        </li>
                      </ol>
                    )}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="otp-email-input"
                    className="block text-xs font-medium text-[#123D2B] mb-1.5"
                  >
                    Registered Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#7D8C83] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="otp-email-input"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (localError) setLocalError('');
                      }}
                      placeholder="tadobaonestepsolution@gmail.com"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#FAF8F3] border border-[#D4CCB8] rounded-lg text-[#123D2B] placeholder:text-[#8E9B93] focus:outline-none focus:bg-white focus:border-[#123D2B] focus:ring-2 focus:ring-[#B59A62]/30"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={sendingOtp}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#123D2B] hover:bg-[#0D2E20] text-[#F5F0E5] text-sm font-medium border border-[#B59A62]/40 transition-colors disabled:opacity-60"
                >
                  <span>{sendingOtp ? 'Sending 6-Digit OTP...' : 'Send OTP'}</span>
                  <ArrowRight className="w-4 h-4 text-[#B59A62]" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-5">
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('email');
                      setLocalError('');
                      setStatusMessage('');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#54645B] hover:text-[#123D2B] mb-2"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Change email
                  </button>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xl font-semibold text-[#123D2B]">
                      Enter 6-Digit OTP
                    </h2>
                    <span className="text-[11px] font-mono font-medium px-2.5 py-1 rounded-md bg-[#F5F0E5] text-[#123D2B] border border-[#B59A62]/40">
                      {expiryCountdown > 0 ? `Expires ${formatCountdown(expiryCountdown)}` : 'Expired'}
                    </span>
                  </div>
                  <p className="text-xs text-[#54645B] mt-1 leading-relaxed">
                    Verification code sent to{' '}
                    <strong className="text-[#123D2B]">{email}</strong>
                  </p>
                </div>

                {statusMessage && !err && (
                  <div className="p-3 rounded-lg border border-[#123D2B]/20 bg-[#F2F7F4] text-xs text-[#123D2B] flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#123D2B] shrink-0 mt-0.5" />
                    <span>{statusMessage}</span>
                  </div>
                )}

                {err && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 leading-relaxed"
                  >
                    {err}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#123D2B] mb-2">
                    One-Time Verification Code
                  </label>
                  <div className="grid grid-cols-6 gap-2" onPaste={handleDigitPaste}>
                    {digits.map((d, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          inputRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        aria-label={`OTP digit ${idx + 1}`}
                        value={d}
                        onChange={(e) => handleDigitChange(idx, e.target.value)}
                        onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                        className="h-12 text-center text-lg font-mono font-bold bg-[#FAF8F3] border border-[#D4CCB8] rounded-lg text-[#123D2B] focus:outline-none focus:bg-white focus:border-[#123D2B] focus:ring-2 focus:ring-[#B59A62]/40"
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={verifyingOtp || otpCode.length !== 6 || expiryCountdown === 0}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#123D2B] hover:bg-[#0D2E20] text-[#F5F0E5] text-sm font-medium border border-[#B59A62]/40 transition-colors disabled:opacity-55"
                >
                  <span>{verifyingOtp ? 'Verifying Code...' : 'Verify OTP & Sign In'}</span>
                  <ArrowRight className="w-4 h-4 text-[#B59A62]" />
                </button>

                <div className="flex items-center justify-between pt-2 border-t border-[#EDE7D9] text-xs">
                  <span className="text-[#54645B]">Didn&apos;t receive the code?</span>
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || sendingOtp}
                    onClick={() => void handleRequestOtp()}
                    className="inline-flex items-center gap-1.5 font-medium text-[#123D2B] hover:text-[#B59A62] disabled:text-[#8E9B93] disabled:cursor-not-allowed"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${sendingOtp ? 'animate-spin' : ''}`} />
                    {resendCooldown > 0
                      ? `Resend OTP in ${resendCooldown}s`
                      : 'Resend OTP'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="mt-5 flex items-start gap-2.5 text-xs text-[#54645B]">
            <ShieldCheck className="w-4 h-4 text-[#123D2B] shrink-0 mt-0.5" />
            <span>
              Codes expire in 5 minutes, are single-use, and are verified over encrypted
              sessions sent from tadobaonestepsolution@gmail.com.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
