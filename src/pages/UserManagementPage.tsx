import { useState } from 'react';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { createPortalUser, updateUserAccess } from '../lib/firestoreService.ts';
import type { AppUser, UserRole } from '../types/domain.ts';

interface UserManagementProps {
  users: AppUser[];
  currentActor: AppUser;
  onRefresh: () => Promise<void>;
}

export function UserManagementPage({ users, currentActor, onRefresh }: UserManagementProps) {
  const [busyUid, setBusyUid] = useState('');
  const [creating, setCreating] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('staff');
  const [newCanOverride, setNewCanOverride] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setNotice('');
    setErrorMsg('');
    try {
      const created = await createPortalUser({
        email: newEmail.trim().toLowerCase(),
        displayName: newName.trim(),
        role: newRole,
        canEditSellingPrice: newRole === 'admin' ? true : newCanOverride,
        active: true,
      });
      setNewEmail('');
      setNewName('');
      setNewRole('staff');
      setNewCanOverride(false);
      await onRefresh();
      setNotice(`Registered ${created.email} for Gmail OTP login.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to register user.');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdate = async (
    target: AppUser,
    patch: Partial<Pick<AppUser, 'role' | 'canEditSellingPrice' | 'active'>>,
  ) => {
    setBusyUid(target.uid);
    setNotice('');
    setErrorMsg('');
    try {
      await updateUserAccess(target.uid, {
        displayName: target.displayName,
        role: patch.role ?? target.role,
        canEditSellingPrice: patch.canEditSellingPrice ?? target.canEditSellingPrice,
        active: patch.active ?? target.active,
      });
      await onRefresh();
      setNotice(`Updated permissions for ${target.displayName || target.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update user.');
    } finally {
      setBusyUid('');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">User Management &amp; Permissions</h1>
        <p className="text-xs text-slate-500">
          Register authorized agency email addresses for Gmail OTP sign-in, assign roles, and control selling price overrides.
        </p>
      </div>

      {notice && (
        <div className="p-3 rounded-lg border border-[#1B4332]/30 bg-[#F2F7F5] text-xs text-[#1B4332]">
          {notice}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {/* Register New User */}
      <form
        onSubmit={handleCreateUser}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
      >
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <UserPlus className="w-4 h-4 text-[#1B4332]" />
          <span>Register Team Email for OTP Login</span>
        </div>
        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Email Address *</label>
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="staff@example.com"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Full Name</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Team Member Name"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Role</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="staff">Staff</option>
              <option value="admin">Administrator</option>
            </select>
          </div>
          <div className="flex items-center gap-3">
            {newRole === 'staff' && (
              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newCanOverride}
                  onChange={(e) => setNewCanOverride(e.target.checked)}
                />
                <span>Price Override</span>
              </label>
            )}
            <button
              type="submit"
              disabled={creating}
              className="ml-auto px-4 py-2 bg-[#1B4332] hover:bg-[#143326] text-white font-medium rounded-lg whitespace-nowrap disabled:opacity-60"
            >
              {creating ? 'Adding...' : 'Register User'}
            </button>
          </div>
        </div>
      </form>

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
                        {u.active ? 'Active' : 'Inactive — Click to Activate'}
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
          Only active registered emails listed above can request a 6-digit login OTP sent via tadobaonestepsolution@gmail.com. Staff accounts cannot view Internal Costs, Profit &amp; Loss reports, or Company Settings.
        </span>
      </div>
    </div>
  );
}
