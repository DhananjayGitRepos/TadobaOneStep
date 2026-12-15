import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { updateUserAccess } from '../lib/firestoreService.ts';
import type { AppUser, UserRole } from '../types/domain.ts';

interface UserManagementProps {
  users: AppUser[];
  currentActor: AppUser;
  onRefresh: () => Promise<void>;
}

export function UserManagementPage({ users, currentActor, onRefresh }: UserManagementProps) {
  const [busyUid, setBusyUid] = useState('');
  const [notice, setNotice] = useState('');

  const handleUpdate = async (
    target: AppUser,
    patch: Partial<Pick<AppUser, 'role' | 'canEditSellingPrice' | 'active'>>,
  ) => {
    setBusyUid(target.uid);
    setNotice('');
    try {
      await updateUserAccess(target.uid, {
        displayName: target.displayName,
        role: patch.role ?? target.role,
        canEditSellingPrice: patch.canEditSellingPrice ?? target.canEditSellingPrice,
        active: patch.active ?? target.active,
      });
      await onRefresh();
      setNotice(`Updated permissions for ${target.displayName || target.email}.`);
    } finally {
      setBusyUid('');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">User Management &amp; Permissions</h1>
        <p className="text-xs text-slate-500">
          Approve agency staff accounts, assign roles, and control who can override selling prices on quotations.
        </p>
      </div>

      {notice && (
        <div className="p-3 rounded-lg border border-[#1B4332]/30 bg-[#F2F7F5] text-xs text-[#1B4332]">
          {notice}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2.5 px-4 font-medium">User</th>
                <th className="py-2.5 px-4 font-medium">Email</th>
                <th className="py-2.5 px-4 font-medium">Role</th>
                <th className="py-2.5 px-4 font-medium">Override Selling Price</th>
                <th className="py-2.5 px-4 font-medium">Account Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {users.map((u) => {
                const isSelf = u.uid === currentActor.uid;
                return (
                  <tr key={u.uid} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {u.displayName} {isSelf && <span className="text-[11px] text-[#1B4332]">(You)</span>}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{u.email}</td>
                    <td className="py-3 px-4">
                      <select
                        disabled={busyUid === u.uid || isSelf}
                        value={u.role}
                        onChange={(e) =>
                          void handleUpdate(u, { role: e.target.value as UserRole })
                        }
                        className="px-2.5 py-1 border border-slate-300 rounded bg-white disabled:bg-slate-100"
                      >
                        <option value="admin">Administrator</option>
                        <option value="staff">Staff</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={busyUid === u.uid || u.role === 'admin'}
                          checked={u.role === 'admin' ? true : u.canEditSellingPrice}
                          onChange={(e) =>
                            void handleUpdate(u, { canEditSellingPrice: e.target.checked })
                          }
                        />
                        <span className="text-slate-700">
                          {u.role === 'admin' || u.canEditSellingPrice ? 'Allowed' : 'Locked to Rate Master'}
                        </span>
                      </label>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        disabled={busyUid === u.uid || isSelf}
                        onClick={() => void handleUpdate(u, { active: !u.active })}
                        className={`px-3 py-1 rounded text-xs font-medium disabled:opacity-50 ${
                          u.active
                            ? 'bg-[#F2F7F5] text-[#1B4332] border border-[#1B4332]/20'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {u.active ? 'Active' : 'Pending — Click to Activate'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="p-4 rounded-xl border border-slate-200 bg-[#FAFBF9] text-xs text-slate-600 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" />
        <span>
          New team members who sign in with Google appear here automatically with Pending status until an Administrator activates their account. Staff accounts cannot view Internal Costs, Profit &amp; Loss reports, or Company Settings.
        </span>
      </div>
    </div>
  );
}
