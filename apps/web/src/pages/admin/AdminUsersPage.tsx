import { useEffect, useState, type FormEvent } from 'react';
import { ROLE_CODES, USER_STATUSES, type AuthUser } from '@biet/shared';
import { Search, ShieldCheck, ShieldOff, UserCheck, UserX } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { adminApi, ApiError } from '../../lib/api';

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const isSystemOwner = currentUser?.roleCode === 'SYSTEM_OWNER';

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi.users({
        q: q || undefined,
        roleCode: roleFilter || undefined,
        status: statusFilter || undefined,
      });
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleFilter, statusFilter]);

  const handleStatusChange = async (
    userId: string,
    status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED'
  ) => {
    setError(null);
    try {
      await adminApi.updateUserStatus(userId, status);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update status');
    }
  };

  const handleAdminToggle = async (target: AuthUser) => {
    setError(null);
    const nextRole = target.roleCode === 'ADMIN' ? 'TEACHING_STAFF' : 'ADMIN';
    try {
      await adminApi.updateUserRole(target.id, nextRole);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update role');
    }
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    void load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Campus Users &amp; Administrator Authority
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage user account status. Authorising or revoking Administrator
          accounts is strictly restricted to the <strong>System Owner</strong>.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      <form
        onSubmit={handleSearch}
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-4"
      >
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by full name, Institutional ID, or email..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
          />
        </div>

        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
        >
          <option value="">All Roles</option>
          {ROLE_CODES.map((rc) => (
            <option key={rc} value={rc}>
              {rc}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
        >
          <option value="">All Statuses</option>
          {USER_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </form>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading campus users...
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">User &amp; Institutional ID</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const isSelf = u.id === currentUser?.id;
                const isOwnerRow = u.roleCode === 'SYSTEM_OWNER';
                return (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{u.fullName}</div>
                      <div className="font-mono text-xs text-slate-500">
                        {u.institutionalId} · {u.email}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {u.department ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          u.roleCode === 'SYSTEM_OWNER'
                            ? 'bg-amber-100 text-amber-950'
                            : u.roleCode === 'ADMIN'
                            ? 'bg-indigo-100 text-indigo-900'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {u.roleCode}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          u.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-rose-100 text-rose-900'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        {!isSelf && !isOwnerRow && (
                          <button
                            type="button"
                            onClick={() =>
                              handleStatusChange(
                                u.id,
                                u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {u.status === 'ACTIVE' ? (
                              <>
                                <UserX className="h-3.5 w-3.5" /> Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" /> Activate
                              </>
                            )}
                          </button>
                        )}

                        {isSystemOwner && !isOwnerRow && (
                          <button
                            type="button"
                            onClick={() => handleAdminToggle(u)}
                            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${
                              u.roleCode === 'ADMIN'
                                ? 'border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                                : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                            }`}
                          >
                            {u.roleCode === 'ADMIN' ? (
                              <>
                                <ShieldOff className="h-3.5 w-3.5" /> Revoke Admin
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="h-3.5 w-3.5" /> Authorise Admin
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
