import { useAuth } from '../context/AuthContext';

export function StudentDashboardBaseline() {
  const { user } = useAuth();
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">
          Welcome, {user?.fullName}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          BIET Student &amp; Staff Lost &amp; Found Portal ({user?.institutionalId} ·{' '}
          {user?.roleName})
        </p>
      </div>
    </div>
  );
}

export function AdminDashboardBaseline() {
  const { user } = useAuth();
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">
          BIET Lost &amp; Found Admin Desk
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Signed in as {user?.fullName} ({user?.institutionalId} · {user?.roleCode})
        </p>
      </div>
    </div>
  );
}

export function RouteStubPage({ title }: { title: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="text-xl font-bold text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-600">Module initializing...</p>
    </div>
  );
}
