import { useState, type FormEvent } from 'react';
import { loginSchema } from '@biet/shared';
import { Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';

const DEMO_ACCOUNTS = [
  { label: 'Student (Aarav)', id: '4BD22CS001', pass: 'Biet@2026!' },
  { label: 'Teaching Staff (Dr. Ramesh)', id: 'BIET-FAC-101', pass: 'Biet@2026!' },
  { label: 'Admin Desk (Kavitha)', id: 'BIET-ADM-001', pass: 'Admin@2026!' },
  { label: 'System Owner (Prof. Mahesh)', id: 'BIET-OWN-001', pass: 'Owner@2026!' },
];

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return (
      <Navigate
        to={user.interfaceTarget === 'ADMIN' ? '/admin/dashboard' : '/dashboard'}
        replace
      />
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = loginSchema.safeParse({ identifier, password });
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message ?? 'Invalid login input';
      setError(firstErr);
      return;
    }

    setSubmitting(true);
    try {
      const res = await login(parsed.data.identifier, parsed.data.password);
      navigate(res.redirectTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to sign in right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f2744] via-[#13345b] to-slate-900 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center text-white">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500 text-2xl font-extrabold text-slate-950 shadow-lg">
            B
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            BIET Campus Connect
          </h1>
          <p className="mt-1 text-sm text-slate-200">
            Lost &amp; Found Module · Bapuji Institute of Engineering &amp; Technology
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
          <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-slate-700">
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
            <span>Single Institutional Sign-In</span>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="identifier"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                BIET Institutional ID or Email
              </label>
              <div className="relative">
                <UserCheck className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="e.g. 4BD22CS001 or name@bietdvg.edu"
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#0f2744] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#163a66] disabled:opacity-60"
            >
              {submitting ? 'Signing in...' : 'Sign In to BIET Portal'}
            </button>
          </form>

          <p className="mt-4 text-center text-xs text-slate-500">
            Your portal view is assigned automatically from your server-verified
            BIET institutional role.
          </p>
        </div>

        <div className="rounded-xl border border-white/15 bg-white/10 p-4 text-white backdrop-blur">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
            Seeded BIET Verification Accounts (Click to Autofill)
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => {
                  setIdentifier(acc.id);
                  setPassword(acc.pass);
                  setError(null);
                }}
                className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-left text-xs transition hover:bg-white/15"
              >
                <div className="font-semibold text-white">{acc.label}</div>
                <div className="text-[11px] text-slate-300">{acc.id}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
