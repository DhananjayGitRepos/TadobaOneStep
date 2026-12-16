import { useEffect, useState } from 'react';
import { Save, Upload } from 'lucide-react';
import { saveCompanySettings } from '../lib/firestoreService.ts';
import type { AppUser, CompanySettings } from '../types/domain.ts';

interface CompanySettingsProps {
  company: CompanySettings;
  actor: AppUser;
  onRefresh: () => Promise<void>;
}

export function CompanySettingsPage({ company, actor, onRefresh }: CompanySettingsProps) {
  const [form, setForm] = useState<CompanySettings>(company);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setForm(company);
  }, [company]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSide = 280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/png', 0.9);
          setForm((prev) => ({ ...prev, logoDataUrl: dataUrl }));
        }
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice('');
    try {
      await saveCompanySettings(form, actor);
      await onRefresh();
      setNotice('Agency settings saved. Quotations, invoices, and email footers updated.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Company Settings &amp; Branding</h1>
        <p className="text-xs text-slate-500">
          Agency logo, contacts, banking, UPI, tax defaults, and terms automatically populate every quotation and invoice.
        </p>
      </div>

      {notice && (
        <div className="p-3 rounded-lg border border-[#1B4332]/30 bg-[#F2F7F5] text-xs text-[#1B4332]">
          {notice}
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 text-xs">
        <div className="flex flex-wrap items-center gap-5 pb-5 border-b border-slate-100">
          <img
            src={form.logoDataUrl || '/assets/aistudio/WhatsApp_Image_2026-12-16_at_8.59.05_PM_9dfb5eaa.jpeg'}
            alt="TADOBA ONE STEP SOLUTION logo"
            referrerPolicy="no-referrer"
            className="w-16 h-16 object-cover rounded-full border border-slate-200"
          />
          <div className="space-y-2">
            <div className="font-semibold text-slate-900">Agency Logo</div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50">
                <Upload className="w-3.5 h-3.5" />
                Upload PNG / JPG
                <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
              </label>
              {form.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, logoDataUrl: '' })}
                  className="text-red-600 hover:underline"
                >
                  Remove Logo
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Agency Name *</label>
            <input
              required
              type="text"
              value={form.agencyName}
              onChange={(e) => setForm({ ...form, agencyName: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Authorized Signatory</label>
            <input
              type="text"
              value={form.authorizedSignatory}
              onChange={(e) => setForm({ ...form, authorizedSignatory: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
            <div className="mt-1.5 px-3 py-1.5 bg-[#FAFBF9] border border-slate-200 rounded-lg flex items-center justify-between">
              <span className="text-[11px] text-slate-500">PDF Signature Preview:</span>
              <span
                style={{ fontFamily: '"Great Vibes", "Brush Script MT", cursive' }}
                className="text-2xl text-[#1B4332] leading-none"
              >
                {form.authorizedSignatory || 'Suyog Bhoyar'}
              </span>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Contact Number</label>
            <input
              type="text"
              value={form.contactNumber}
              onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">WhatsApp Number</label>
            <input
              type="text"
              value={form.whatsappNumber}
              onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Email Address</label>
            <input
              type="email"
              value={form.emailAddress}
              onChange={(e) => setForm({ ...form, emailAddress: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Website</label>
            <input
              type="text"
              value={form.website}
              onChange={(e) => setForm({ ...form, website: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">Office Address</label>
            <input
              type="text"
              value={form.officeAddress}
              onChange={(e) => setForm({ ...form, officeAddress: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">GST Number (Optional)</label>
            <input
              type="text"
              value={form.gstNumber}
              onChange={(e) => setForm({ ...form, gstNumber: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">PAN Number (Optional)</label>
            <input
              type="text"
              value={form.panNumber}
              onChange={(e) => setForm({ ...form, panNumber: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">Bank Account Details</label>
            <textarea
              rows={2}
              value={form.bankAccountDetails}
              onChange={(e) => setForm({ ...form, bankAccountDetails: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">UPI ID</label>
            <input
              type="text"
              value={form.upiId}
              onChange={(e) => setForm({ ...form, upiId: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Configurable Tax Defaults</label>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.defaultTaxEnabled}
                  onChange={(e) => setForm({ ...form, defaultTaxEnabled: e.target.checked })}
                />
                Enable Tax
              </label>
              <input
                type="text"
                value={form.defaultTaxLabel}
                onChange={(e) => setForm({ ...form, defaultTaxLabel: e.target.value })}
                placeholder="GST"
                className="w-20 px-2 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                step="0.5"
                value={form.defaultTaxRate}
                onChange={(e) => setForm({ ...form, defaultTaxRate: Number(e.target.value || 0) })}
                className="w-20 px-2 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
              <span>%</span>
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">Payment Instructions</label>
            <textarea
              rows={2}
              value={form.paymentInstructions}
              onChange={(e) => setForm({ ...form, paymentInstructions: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">Terms &amp; Conditions</label>
            <textarea
              rows={4}
              value={form.termsAndConditions}
              onChange={(e) => setForm({ ...form, termsAndConditions: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#1B4332] text-white font-medium rounded-lg hover:bg-[#143326]"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Company Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
