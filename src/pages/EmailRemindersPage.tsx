import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Mail,
  Play,
  RefreshCw,
  Send,
  Settings,
  X,
  XCircle,
} from 'lucide-react';
import {
  authFetch,
  connectGmailAccess,
  hasGmailAccessToken,
} from '../lib/firebase.ts';
import {
  persistServerEmailResultsToFirestore,
  saveCompanySettings,
} from '../lib/firestoreService.ts';
import { formatReadableDate, formatTimestamp, todayIso } from '../lib/formatters.ts';
import type {
  AppUser,
  Booking,
  CompanySettings,
  EmailLog,
  TourReminderSetting,
} from '../types/domain.ts';

interface EmailRemindersPageProps {
  bookings: Booking[];
  reminders: TourReminderSetting[];
  emailLogs: EmailLog[];
  company: CompanySettings;
  actor: AppUser;
  onRefresh: () => Promise<void>;
}

interface ProviderConfigState {
  provider: 'gmail_oauth' | 'gmail_smtp' | 'resend' | 'sendgrid' | 'smtp' | 'simulation';
  senderName: string;
  senderEmail: string;
  replyToEmail: string;
  apiKey: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpSecure: boolean;
  hasApiKey: boolean;
  hasSmtpPass: boolean;
  autoRemindersEnabled: boolean;
  reminderDaysBefore: number;
  lateBookingRule: 'pending' | 'send_immediately';
  emailTemplateSubject: string;
  emailTemplateIntro: string;
}

export function EmailRemindersPage({
  bookings,
  reminders,
  emailLogs,
  company,
  actor,
  onRefresh,
}: EmailRemindersPageProps) {
  const isAdmin = actor.role === 'admin';
  const [tab, setTab] = useState<'schedule' | 'logs' | 'settings'>('schedule');
  const [config, setConfig] = useState<ProviderConfigState>({
    provider: 'gmail_oauth',
    senderName: company.agencyName || 'Tadoba One Step Solution',
    senderEmail: actor.email || company.emailAddress || 'bookings@tadobaonestepsolution.com',
    replyToEmail: actor.email || company.emailAddress || 'bookings@tadobaonestepsolution.com',
    apiKey: '',
    smtpHost: '',
    smtpPort: 587,
    smtpUser: actor.email || '',
    smtpPass: '',
    smtpSecure: false,
    hasApiKey: false,
    hasSmtpPass: false,
    autoRemindersEnabled: company.autoRemindersEnabled,
    reminderDaysBefore: company.reminderDaysBefore || 3,
    lateBookingRule: company.lateBookingRule || 'pending',
    emailTemplateSubject:
      company.emailTemplateSubject ||
      'Your Tadoba Wildlife Safari Adventure is Just [Days] Days Away!',
    emailTemplateIntro: company.emailTemplateIntro || '',
  });
  const [gmailConnected, setGmailConnected] = useState(hasGmailAccessToken());
  const [testEmailAddress, setTestEmailAddress] = useState(actor.email);
  const [previewHtml, setPreviewHtml] = useState<{ subject: string; html: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'manual'; reminder: TourReminderSetting; title: string; details: string }
    | { type: 'scheduler'; title: string; details: string }
    | { type: 'test'; toEmail: string; title: string; details: string }
    | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const syncWithServer = useCallback(async () => {
    try {
      const confirmedBookings = bookings.filter((b) =>
        ['Confirmed', 'Partially Paid', 'Fully Paid', 'Cancelled'].includes(b.status),
      );
      if (confirmedBookings.length > 0) {
        const resp = await authFetch('/api/email/sync-bookings', {
          method: 'POST',
          body: JSON.stringify({
            bookings: confirmedBookings.map((b) => ({
              bookingId: b.id,
              bookingCode: b.bookingCode,
              customerId: b.customerId,
              customerName: b.customerName,
              emailAddress: b.customerEmail,
              tourStartDate: b.tourStartDate,
              tourEndDate: b.tourEndDate,
              adults: b.adults,
              children: b.children,
              totalGuests: b.totalGuests,
              safariEntries: b.safariEntries.map((s) => ({
                safariDate: s.safariDate,
                zoneName: s.zoneName,
                shift: s.shift,
                gypsyCount: s.gypsyCount,
              })),
              accommodationEntries: b.accommodationEntries.map((a) => ({
                resortName: a.resortName,
                roomCategory: a.roomCategory,
                checkInDate: a.checkInDate,
                checkOutDate: a.checkOutDate,
                roomsCount: a.roomsCount,
                villasCount: a.villasCount,
                mealPlan: a.mealPlan,
              })),
              status: b.status,
            })),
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
        if (resp.ok) {
          const data = (await resp.json()) as { jobs?: unknown[]; logs?: unknown[] };
          if (data.jobs && data.logs) {
            await persistServerEmailResultsToFirestore(
              data.jobs as Parameters<typeof persistServerEmailResultsToFirestore>[0],
              data.logs as Parameters<typeof persistServerEmailResultsToFirestore>[1],
            );
          }
        }
      }

      const cfgResp = await authFetch('/api/email/config');
      if (cfgResp.ok) {
        const cfg = (await cfgResp.json()) as Partial<ProviderConfigState>;
        setConfig((prev) => ({
          ...prev,
          ...cfg,
          apiKey: '',
          smtpPass: '',
        }));
      }
    } catch (err) {
      console.warn('Email server sync warning:', err);
    }
  }, [bookings, company]);

  useEffect(() => {
    void syncWithServer();
  }, [syncWithServer]);

  const today = todayIso();
  const stats = useMemo(() => {
    const upcomingConfirmed = bookings.filter(
      (b) =>
        ['Confirmed', 'Partially Paid', 'Fully Paid'].includes(b.status) &&
        b.tourStartDate >= today,
    );
    const missingEmailCount = upcomingConfirmed.filter(
      (b) => !b.customerEmail || !b.customerEmail.includes('@'),
    ).length;
    const scheduledCount = reminders.filter((r) => r.emailStatus === 'Scheduled').length;
    const sentCount = reminders.filter((r) => r.emailStatus === 'Sent').length;
    const failedCount = reminders.filter((r) => r.emailStatus === 'Failed').length;
    const pendingCount = reminders.filter(
      (r) => r.emailStatus === 'Scheduled' || r.emailStatus === 'Failed',
    ).length;
    return {
      upcomingCount: upcomingConfirmed.length,
      scheduledCount,
      sentCount,
      pendingCount,
      failedCount,
      missingEmailCount,
    };
  }, [bookings, reminders, today]);

  const handlePreview = async (r: TourReminderSetting) => {
    const b = bookings.find((bk) => bk.id === r.bookingId);
    if (!b) return;
    setBusy(true);
    try {
      const resp = await authFetch('/api/email/preview', {
        method: 'POST',
        body: JSON.stringify({
          booking: {
            bookingId: b.id,
            bookingCode: b.bookingCode,
            customerName: b.customerName,
            emailAddress: b.customerEmail,
            tourStartDate: b.tourStartDate,
            tourEndDate: b.tourEndDate,
            totalGuests: b.totalGuests,
            safariEntries: b.safariEntries.map((s) => ({
              safariDate: s.safariDate,
              zoneName: s.zoneName,
              shift: s.shift,
              gypsyCount: s.gypsyCount,
            })),
            accommodationEntries: b.accommodationEntries.map((a) => ({
              resortName: a.resortName,
              roomCategory: a.roomCategory,
              checkInDate: a.checkInDate,
              checkOutDate: a.checkOutDate,
              roomsCount: a.roomsCount,
              villasCount: a.villasCount,
              mealPlan: a.mealPlan,
            })),
          },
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
      if (resp.ok) {
        const data = (await resp.json()) as { subject: string; html: string };
        setPreviewHtml(data);
      }
    } finally {
      setBusy(false);
    }
  };

  const ensureGmailReadyIfNeeded = async () => {
    if (config.provider === 'gmail_oauth' && !hasGmailAccessToken()) {
      await connectGmailAccess();
      setGmailConnected(true);
    }
  };

  const handleConnectGmail = async () => {
    setBusy(true);
    setNotice('');
    try {
      await connectGmailAccess();
      setGmailConnected(true);
      setNotice(`Gmail connected for ${actor.email}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not connect Gmail account.');
    } finally {
      setBusy(false);
    }
  };

  const executeSendManual = async (r: TourReminderSetting) => {
    const b = bookings.find((bk) => bk.id === r.bookingId);
    if (!b) return;
    setBusy(true);
    setNotice('');
    try {
      await ensureGmailReadyIfNeeded();
      const resp = await authFetch('/api/email/send-now', {
        method: 'POST',
        body: JSON.stringify({
          booking: {
            bookingId: b.id,
            bookingCode: b.bookingCode,
            customerId: b.customerId,
            customerName: b.customerName,
            emailAddress: b.customerEmail,
            tourStartDate: b.tourStartDate,
            tourEndDate: b.tourEndDate,
            totalGuests: b.totalGuests,
            safariEntries: b.safariEntries.map((s) => ({
              safariDate: s.safariDate,
              zoneName: s.zoneName,
              shift: s.shift,
              gypsyCount: s.gypsyCount,
            })),
            accommodationEntries: b.accommodationEntries.map((a) => ({
              resortName: a.resortName,
              roomCategory: a.roomCategory,
              checkInDate: a.checkInDate,
              checkOutDate: a.checkOutDate,
              roomsCount: a.roomsCount,
              villasCount: a.villasCount,
              mealPlan: a.mealPlan,
            })),
            status: b.status,
          },
        }),
      });
      const data = (await resp.json()) as { ok: boolean; job?: unknown; log?: unknown };
      if (data.job && data.log) {
        await persistServerEmailResultsToFirestore(
          [data.job as Parameters<typeof persistServerEmailResultsToFirestore>[0][number]],
          [data.log as Parameters<typeof persistServerEmailResultsToFirestore>[1][number]],
        );
      }
      await onRefresh();
      setNotice(
        data.ok
          ? `Welcome email sent to ${b.customerEmail || b.customerName}.`
          : `Email delivery did not succeed—check error status in the table.`,
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to send welcome email.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendManual = (r: TourReminderSetting) => {
    if (config.provider === 'gmail_oauth') {
      setConfirmAction({
        type: 'manual',
        reminder: r,
        title: 'Send Welcome Email via Gmail?',
        details: `Send tour welcome itinerary email for booking ${r.bookingCode} (${r.customerName}) to ${r.emailAddress || 'customer email'} using your Gmail account?`,
      });
      return;
    }
    void executeSendManual(r);
  };

  const handleCancelReminder = async (r: TourReminderSetting) => {
    setBusy(true);
    try {
      const resp = await authFetch('/api/email/cancel', {
        method: 'POST',
        body: JSON.stringify({ bookingId: r.bookingId }),
      });
      const data = (await resp.json()) as { job?: unknown };
      if (data.job) {
        await persistServerEmailResultsToFirestore(
          [data.job as Parameters<typeof persistServerEmailResultsToFirestore>[0][number]],
          [],
        );
      }
      await onRefresh();
      setNotice(`Cancelled scheduled reminder for ${r.bookingCode}.`);
    } finally {
      setBusy(false);
    }
  };

  const executeRunScheduler = async () => {
    setBusy(true);
    setNotice('');
    try {
      await ensureGmailReadyIfNeeded();
      await syncWithServer();
      const resp = await authFetch('/api/email/run-scheduler', { method: 'POST' });
      const data = (await resp.json()) as {
        summary?: { processed: number; sent: number; failed: number; skipped: number };
        jobs?: unknown[];
        logs?: unknown[];
      };
      if (data.jobs && data.logs) {
        await persistServerEmailResultsToFirestore(
          data.jobs as Parameters<typeof persistServerEmailResultsToFirestore>[0],
          data.logs as Parameters<typeof persistServerEmailResultsToFirestore>[1],
        );
      }
      await onRefresh();
      const s = data.summary;
      setNotice(
        s
          ? `Scheduler completed: ${s.processed} due · ${s.sent} sent · ${s.failed} failed · ${s.skipped} skipped.`
          : 'Scheduler pass executed.',
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Scheduler run failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunScheduler = () => {
    if (config.provider === 'gmail_oauth') {
      setConfirmAction({
        type: 'scheduler',
        title: 'Send Due Tour Reminders via Gmail?',
        details: `Dispatch all due welcome reminder emails (${stats.scheduledCount} scheduled reminder(s) checked) through your connected Gmail account?`,
      });
      return;
    }
    void executeRunScheduler();
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      await authFetch('/api/email/config', {
        method: 'POST',
        body: JSON.stringify({
          ...config,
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
      await saveCompanySettings(
        {
          ...company,
          autoRemindersEnabled: config.autoRemindersEnabled,
          reminderDaysBefore: config.reminderDaysBefore,
          lateBookingRule: config.lateBookingRule,
          emailTemplateSubject: config.emailTemplateSubject,
          emailTemplateIntro: config.emailTemplateIntro,
        },
        actor,
      );
      await onRefresh();
      setNotice('Email provider & automation settings saved securely.');
    } finally {
      setBusy(false);
    }
  };

  const executeSendTest = async (toEmail: string) => {
    setBusy(true);
    setNotice('');
    try {
      await ensureGmailReadyIfNeeded();
      const resp = await authFetch('/api/email/test', {
        method: 'POST',
        body: JSON.stringify({ toEmail }),
      });
      const data = (await resp.json()) as { ok: boolean; error?: string; provider?: string; providerMessageId?: string };
      setNotice(
        data.ok
          ? `Test email dispatched via ${data.provider === 'gmail_oauth' ? 'Gmail' : data.provider === 'gmail_smtp' ? 'Gmail SMTP' : data.provider} (Ref: ${data.providerMessageId}).`
          : `Test email failed: ${data.error}`,
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Test email failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = () => {
    if (config.provider === 'gmail_oauth') {
      setConfirmAction({
        type: 'test',
        toEmail: testEmailAddress,
        title: 'Send Test Email via Gmail?',
        details: `Send a sample Tadoba tour welcome email to ${testEmailAddress} from your connected Gmail account?`,
      });
      return;
    }
    void executeSendTest(testEmailAddress);
  };

  const handleConfirmSendAction = async () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (!action) return;
    if (action.type === 'manual') await executeSendManual(action.reminder);
    if (action.type === 'scheduler') await executeRunScheduler();
    if (action.type === 'test') await executeSendTest(action.toEmail);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Automated Tour Email Reminders</h1>
          <p className="text-xs text-slate-500">
            Background scheduler sends branded Tadoba welcome &amp; safari checklist emails {config.reminderDaysBefore} days prior to departure.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {config.provider === 'gmail_oauth' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConnectGmail()}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border ${
                gmailConnected
                  ? 'border-[#16A34A]/40 bg-[#F2F7F5] text-[#1B4332]'
                  : 'border-[#7C5836] bg-[#FAF7F2] text-[#7C5836] hover:bg-[#F4EDE4]'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              {gmailConnected ? `Gmail Connected (${actor.email})` : 'Connect Gmail Account'}
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              disabled={busy}
              onClick={handleRunScheduler}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
            >
              <Play className="w-3.5 h-3.5" />
              Run Due Reminders Now
            </button>
          )}
        </div>
      </div>

      {stats.missingEmailCount > 0 && (
        <div className="p-3.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>{stats.missingEmailCount}</strong> confirmed upcoming tour(s) do not have a customer email address. Update guest emails in Bookings to enable automated reminders.
          </span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg border border-[#1B4332]/30 bg-[#F2F7F5] text-xs text-[#1B4332]">
          {notice}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Upcoming Tours', val: stats.upcomingCount, cls: 'text-slate-900' },
          { label: 'Scheduled', val: stats.scheduledCount, cls: 'text-[#1B4332]' },
          { label: 'Emails Sent', val: stats.sentCount, cls: 'text-[#16A34A]' },
          { label: 'Pending', val: stats.pendingCount, cls: 'text-[#D97706]' },
          { label: 'Failed', val: stats.failedCount, cls: 'text-[#DC2626]' },
          { label: 'Missing Email', val: stats.missingEmailCount, cls: 'text-amber-700' },
        ].map((card) => (
          <div key={card.label} className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500">{card.label}</div>
            <div className={`text-xl font-semibold tabular-nums font-mono mt-1 ${card.cls}`}>
              {card.val}
            </div>
          </div>
        ))}
      </div>

      {/* Sub-Tabs */}
      <div className="inline-flex gap-1 p-1 bg-slate-200/70 rounded-lg">
        {[
          { id: 'schedule', label: `Reminder Schedule (${reminders.length})` },
          { id: 'logs', label: `Delivery Logs (${emailLogs.length})` },
          ...(isAdmin ? [{ id: 'settings', label: 'Provider & Template Settings' }] : []),
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'schedule' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Customer &amp; Email</th>
                  <th className="py-2.5 px-4 font-medium">Booking ID</th>
                  <th className="py-2.5 px-4 font-medium">Tour Start</th>
                  <th className="py-2.5 px-4 font-medium">Scheduled Date</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Sent / Error Info</th>
                  <th className="py-2.5 px-4 font-medium text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {reminders.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{r.customerName}</div>
                      <div className="text-[11px] text-slate-500">{r.emailAddress || 'No email address'}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-800">{r.bookingCode}</td>
                    <td className="py-3 px-4 tabular-nums text-slate-700">{formatReadableDate(r.tourStartDate)}</td>
                    <td className="py-3 px-4 tabular-nums text-slate-700">
                      {formatReadableDate(r.scheduledDate)}
                      {r.lateBookingFlag && (
                        <div className="text-[11px] text-[#D97706]">Confirmed &lt; {config.reminderDaysBefore} days</div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-medium ${
                          r.emailStatus === 'Sent'
                            ? 'text-[#16A34A]'
                            : r.emailStatus === 'Failed'
                              ? 'text-[#DC2626]'
                              : r.emailStatus === 'Cancelled' || r.emailStatus === 'Skipped'
                                ? 'text-slate-500'
                                : 'text-[#1B4332]'
                        }`}
                      >
                        {r.emailStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-600 max-w-xs">
                      {r.sentAt ? formatTimestamp(r.sentAt) : r.errorMessage || 'Waiting for scheduled date'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handlePreview(r)}
                          title="Preview HTML Welcome Email"
                          className="p-1.5 text-slate-700 hover:bg-slate-100 rounded"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSendManual(r)}
                            title={r.emailStatus === 'Failed' ? 'Retry Failed Email' : 'Send Welcome Email Now'}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#1B4332] text-white rounded hover:bg-[#143326]"
                          >
                            {r.emailStatus === 'Failed' ? <RefreshCw className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                            {r.emailStatus === 'Failed' ? 'Retry' : 'Send'}
                          </button>
                        )}
                        {isAdmin && r.emailStatus === 'Scheduled' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleCancelReminder(r)}
                            title="Cancel Scheduled Reminder"
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {reminders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      Confirm a booking to automatically schedule its 3-day pre-tour welcome email.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Recipient</th>
                  <th className="py-2.5 px-4 font-medium">Booking</th>
                  <th className="py-2.5 px-4 font-medium">Subject</th>
                  <th className="py-2.5 px-4 font-medium">Provider</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Message ID / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {emailLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{l.customerName}</div>
                      <div className="text-[11px] text-slate-500">{l.recipientEmail}</div>
                    </td>
                    <td className="py-3 px-4 font-mono">{l.bookingCode}</td>
                    <td className="py-3 px-4 max-w-xs truncate">{l.subject}</td>
                    <td className="py-3 px-4 uppercase text-[11px] font-mono">{l.provider}</td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          l.deliveryStatus === 'Sent'
                            ? 'text-[#16A34A] font-medium'
                            : l.deliveryStatus === 'Failed'
                              ? 'text-[#DC2626] font-medium'
                              : 'text-slate-500'
                        }
                      >
                        {l.deliveryStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 max-w-xs truncate">
                      {l.providerMessageId || l.errorMessage || '—'}
                    </td>
                  </tr>
                ))}
                {emailLogs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      No email delivery attempts logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'settings' && isAdmin && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveConfig} className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Settings className="w-4 h-4 text-[#1B4332]" />
              <h2 className="text-sm font-semibold text-slate-900">Email Provider &amp; Automation Rules</h2>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Email Provider</label>
                <select
                  value={config.provider}
                  onChange={(e) =>
                    setConfig({ ...config, provider: e.target.value as ProviderConfigState['provider'] })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="gmail_oauth">Gmail (Connected Google Account)</option>
                  <option value="gmail_smtp">Gmail SMTP (App Password for 24/7 Auto-Send)</option>
                  <option value="resend">Resend API</option>
                  <option value="sendgrid">SendGrid API</option>
                  <option value="smtp">Amazon SES / Custom SMTP</option>
                  <option value="simulation">Sandbox Delivery Mode (No External Key Needed)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Sender Name</label>
                <input
                  type="text"
                  value={config.senderName}
                  onChange={(e) => setConfig({ ...config, senderName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Sender Email</label>
                <input
                  type="email"
                  value={config.senderEmail}
                  onChange={(e) => setConfig({ ...config, senderEmail: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Reply-To Email</label>
                <input
                  type="email"
                  value={config.replyToEmail}
                  onChange={(e) => setConfig({ ...config, replyToEmail: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              {config.provider === 'gmail_oauth' && (
                <div className="sm:col-span-2 p-3.5 rounded-lg border border-slate-200 bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-600">
                    <div className="font-semibold text-slate-900">Google Account Gmail Integration</div>
                    <div>
                      Sends emails directly from your connected Gmail account. For unattended 24/7 sending when logged out, select{' '}
                      <strong>Gmail SMTP (App Password)</strong>.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleConnectGmail()}
                    className="px-3 py-1.5 rounded-lg bg-[#1B4332] text-white text-xs font-medium hover:bg-[#143326] whitespace-nowrap"
                  >
                    {gmailConnected ? 'Reconnect Gmail' : 'Connect Gmail'}
                  </button>
                </div>
              )}

              {config.provider === 'gmail_smtp' && (
                <>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Gmail Address</label>
                    <input
                      type="email"
                      value={config.smtpUser}
                      onChange={(e) => setConfig({ ...config, smtpUser: e.target.value })}
                      placeholder={actor.email}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Google App Password {config.hasSmtpPass ? '(Saved securely on server)' : ''}
                    </label>
                    <input
                      type="password"
                      value={config.smtpPass}
                      onChange={(e) => setConfig({ ...config, smtpPass: e.target.value })}
                      placeholder={config.hasSmtpPass ? '••••••••••••••••' : '16-character Google App Password'}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                </>
              )}

              {(config.provider === 'resend' || config.provider === 'sendgrid') && (
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    API Key {config.hasApiKey ? '(Saved securely on server — enter to replace)' : ''}
                  </label>
                  <input
                    type="password"
                    value={config.apiKey}
                    onChange={(e) => setConfig({ ...config, apiKey: e.target.value })}
                    placeholder={config.hasApiKey ? '••••••••••••••••' : 'Paste provider API key'}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              )}

              {config.provider === 'smtp' && (
                <>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">SMTP / Amazon SES Host</label>
                    <input
                      type="text"
                      value={config.smtpHost}
                      onChange={(e) => setConfig({ ...config, smtpHost: e.target.value })}
                      placeholder="email-smtp.ap-south-1.amazonaws.com"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">SMTP Port</label>
                    <input
                      type="number"
                      value={config.smtpPort}
                      onChange={(e) => setConfig({ ...config, smtpPort: Number(e.target.value || 587) })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">SMTP Username</label>
                    <input
                      type="text"
                      value={config.smtpUser}
                      onChange={(e) => setConfig({ ...config, smtpUser: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      SMTP Password {config.hasSmtpPass ? '(Saved)' : ''}
                    </label>
                    <input
                      type="password"
                      value={config.smtpPass}
                      onChange={(e) => setConfig({ ...config, smtpPass: e.target.value })}
                      placeholder={config.hasSmtpPass ? '••••••••••••••••' : 'Enter SMTP password'}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block font-medium text-slate-700 mb-1">Reminder Lead Time (Days Before Tour)</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={config.reminderDaysBefore}
                  onChange={(e) => setConfig({ ...config, reminderDaysBefore: Number(e.target.value || 3) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Late-Booking Rule (&lt; 3 Days)</label>
                <select
                  value={config.lateBookingRule}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      lateBookingRule: e.target.value as 'pending' | 'send_immediately',
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="pending">Hold for Manual Review</option>
                  <option value="send_immediately">Send Welcome Email Immediately</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={config.autoRemindersEnabled}
                    onChange={(e) => setConfig({ ...config, autoRemindersEnabled: e.target.checked })}
                  />
                  Enable Automatic Daily Email Scheduler
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Email Subject Template</label>
                <input
                  type="text"
                  value={config.emailTemplateSubject}
                  onChange={(e) => setConfig({ ...config, emailTemplateSubject: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Custom Intro Message (Optional)</label>
                <textarea
                  rows={3}
                  value={config.emailTemplateIntro}
                  onChange={(e) => setConfig({ ...config, emailTemplateIntro: e.target.value })}
                  placeholder="Leave blank to use the standard Tadoba One Step Solution welcome greeting."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
              >
                {busy ? 'Saving...' : 'Save Email Settings'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs h-fit">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Mail className="w-4 h-4 text-[#7C5836]" />
              <h2 className="text-sm font-semibold text-slate-900">Verify Email Delivery</h2>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Send a sample Tadoba welcome itinerary email to verify your sender configuration.
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Test Recipient Email</label>
              <input
                type="email"
                value={testEmailAddress}
                onChange={(e) => setTestEmailAddress(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleSendTest}
              className="w-full px-4 py-2 border border-[#1B4332] text-[#1B4332] font-medium rounded-lg hover:bg-[#F2F7F5]"
            >
              Send Test Email
            </button>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal before sending via Gmail */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Mail className="w-5 h-5 text-[#1B4332] shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">{confirmAction.title}</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{confirmAction.details}</p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmSendAction()}
                className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326]"
              >
                Confirm &amp; Send via Gmail
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Email Preview Modal */}
      {previewHtml && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl h-[85vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Welcome Email Preview</h3>
                <p className="text-xs text-slate-500">Subject: {previewHtml.subject}</p>
              </div>
              <button type="button" onClick={() => setPreviewHtml(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="flex-1 bg-slate-100 p-3">
              <iframe
                title="Welcome email HTML preview"
                srcDoc={previewHtml.html}
                sandbox=""
                className="w-full h-full bg-white rounded-lg border border-slate-200"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
