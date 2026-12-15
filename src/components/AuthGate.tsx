import { useState } from 'react';
import { ShieldCheck, ArrowRight } from 'lucide-react';
import { SafeImage } from './BrandMark.tsx';
import { signInWithGoogle } from '../lib/firebase.ts';

const AGENCY_LOGO_URL = '/src/assets/images/tadoba_agency_logo_1797351827329.jpg';

export function LoginScreen({ errorMsg }: { errorMsg?: string }) {
  const [signingIn, setSigningIn] = useState(false);
  const [localError, setLocalError] = useState('');

  const handleLogin = async () => {
    setSigningIn(true);
    setLocalError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const err = localError || errorMsg;

  return (
    <div className="min-h-screen bg-[#F7F8F7] grid lg:grid-cols-12 items-stretch">
      <div className="lg:col-span-7 relative overflow-hidden bg-[#0E241B] min-h-[320px] lg:min-h-screen">
        <SafeImage
          src="/src/assets/images/tadoba_safari_banner_1797350589148.jpg"
          alt="TADOBA ONE STEP SOLUTION safari Gypsy on a sunlit Tadoba forest trail"
          className="w-full h-full object-cover opacity-85"
          fallbackTitle="TADOBA ONE STEP SOLUTION"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0E241B]/95 via-[#0E241B]/30 to-[#0E241B]/55" />
        <div className="absolute top-6 left-6 lg:top-10 lg:left-14 flex items-center gap-3.5">
          <img
            src={AGENCY_LOGO_URL}
            alt="TADOBA ONE STEP SOLUTION"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-xl object-contain bg-white p-1 shadow-sm shrink-0"
          />
          <div>
            <div className="text-sm sm:text-base font-bold tracking-wider uppercase text-white font-display drop-shadow">
              TADOBA ONE STEP SOLUTION
            </div>
            <div className="text-[11px] tracking-wider uppercase text-[#D8B48A] drop-shadow">
              Wildlife Safari &amp; Tourism
            </div>
          </div>
        </div>
        <div className="absolute bottom-0 left-0 right-0 p-8 lg:p-14 text-white">
          <p className="text-xs font-semibold tracking-wider uppercase text-[#D8B48A] mb-2">
            TADOBA ONE STEP SOLUTION · Tadoba Andhari Tiger Reserve
          </p>
          <h1 className="text-3xl lg:text-4xl font-semibold tracking-tight leading-tight max-w-xl text-balance">
            Wildlife Safari Operations, Quotations &amp; Guest Dispatch
          </h1>
          <p className="mt-3 text-sm text-slate-200 max-w-lg leading-relaxed">
            Centralized rate master, 2-minute custom safari &amp; resort quoting, GST-ready invoicing,
            payment tracking, profit analytics, and automated 3-day guest welcome reminders.
          </p>
        </div>
      </div>

      <div className="lg:col-span-5 flex items-center justify-center p-8 lg:p-14 bg-white">
        <div className="w-full max-w-md">
          <div className="flex items-center gap-3.5 mb-8">
            <img
              src={AGENCY_LOGO_URL}
              alt="TADOBA ONE STEP SOLUTION logo"
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-xl object-contain border border-slate-200 bg-white p-0.5 shrink-0"
            />
            <div>
              <div className="text-xl font-semibold text-slate-900 tracking-tight font-display">
                TADOBA ONE STEP SOLUTION
              </div>
              <div className="text-xs text-slate-500">Agency Operations Workspace</div>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl p-6 bg-[#FAFBF9] mb-6">
            <h2 className="text-lg font-semibold text-slate-900 mb-2">
              Sign in to Agency Portal
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              Access customer records, safari &amp; resort rate masters, quotation PDFs, booking
              registers, and automated tour email schedules.
            </p>

            {err && (
              <div className="mb-5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
                {err}
              </div>
            )}

            <button
              type="button"
              onClick={handleLogin}
              disabled={signingIn}
              className="w-full flex items-center justify-center gap-2.5 px-5 py-3 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-medium transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <span>{signingIn ? 'Signing in...' : 'Continue with Google Account'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-start gap-3 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" />
            <span>
              Sign in with your Google account for immediate access to quotations, invoices,
              bookings, rate masters, and Gmail tour reminders.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

