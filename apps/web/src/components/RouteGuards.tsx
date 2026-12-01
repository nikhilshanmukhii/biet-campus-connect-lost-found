import type { InterfaceTarget } from '@biet/shared';
import { ShieldAlert } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function RequireInterface({
  target,
  children,
}: {
  target: InterfaceTarget;
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-sm font-medium text-slate-600">
          Verifying BIET session...
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.interfaceTarget !== target) {
    if (target === 'ADMIN') {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
          <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-700">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">
              403 — Administrator Access Required
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Your account ({user.institutionalId} · {user.roleName}) does not have
              permission to open the BIET Lost &amp; Found Admin Desk.
            </p>
            <Link
              to="/dashboard"
              className="mt-6 inline-flex items-center justify-center rounded-lg bg-[#0f2744] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#163861]"
            >
              Return to Student &amp; Staff Dashboard
            </Link>
          </div>
        </div>
      );
    }

    return <Navigate to="/admin/dashboard" replace />;
  }

  return <>{children}</>;
}

export function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-sm font-medium text-slate-600">Loading...</div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return (
    <Navigate
      to={user.interfaceTarget === 'ADMIN' ? '/admin/dashboard' : '/dashboard'}
      replace
    />
  );
}
