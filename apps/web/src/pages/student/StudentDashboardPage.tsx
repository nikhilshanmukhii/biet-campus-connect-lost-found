import { useEffect, useState } from 'react';
import {
  Bell,
  ClipboardList,
  PackageCheck,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  ClaimStatusBadge,
  CustodyStatusBadge,
  ReportStatusBadge,
} from '../../components/StatusBadges';
import { useAuth } from '../../context/AuthContext';
import { itemsApi, type StudentDashboardDTO } from '../../lib/api';

export function StudentDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<StudentDashboardDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    itemsApi
      .studentDashboard()
      .then(setData)
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Failed to load dashboard')
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      {/* Welcome & Quick Actions */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Welcome back, {user?.fullName}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {user?.institutionalId} · {user?.roleName}
              {user?.department ? ` · ${user.department}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              to="/report/lost"
              className="inline-flex items-center gap-2 rounded-lg bg-[#0f2744] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#163a66]"
            >
              <ShieldAlert className="h-4 w-4" />
              Report Lost Item
            </Link>
            <Link
              to="/report/found"
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400"
            >
              <PackageCheck className="h-4 w-4" />
              Report Found Item
            </Link>
            <Link
              to="/browse"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Search className="h-4 w-4" />
              Browse Items
            </Link>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : (
        data && (
          <>
            {/* Summary Cards */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    My Active Reports
                  </span>
                  <ClipboardList className="h-4 w-4 text-blue-700" />
                </div>
                <div className="mt-2 text-3xl font-bold text-slate-900">
                  {data.myActiveLostReports.length + data.myActiveFoundReports.length}
                </div>
                <Link
                  to="/my-activity"
                  className="mt-2 inline-block text-xs font-semibold text-blue-700 hover:underline"
                >
                  Manage my reports →
                </Link>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    My Pending Claims
                  </span>
                  <PackageCheck className="h-4 w-4 text-indigo-700" />
                </div>
                <div className="mt-2 text-3xl font-bold text-slate-900">
                  {data.myPendingClaims.length}
                </div>
                <Link
                  to="/my-activity"
                  className="mt-2 inline-block text-xs font-semibold text-blue-700 hover:underline"
                >
                  View claim threads →
                </Link>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Unread Notifications
                  </span>
                  <Bell className="h-4 w-4 text-amber-600" />
                </div>
                <div className="mt-2 text-3xl font-bold text-slate-900">
                  {data.unreadNotificationsCount}
                </div>
                <Link
                  to="/notifications"
                  className="mt-2 inline-block text-xs font-semibold text-blue-700 hover:underline"
                >
                  Open notification center →
                </Link>
              </div>
            </div>

            {/* My Pending Claims & Recent Notifications */}
            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">
                    My Pending Claims
                  </h2>
                  <Link
                    to="/my-activity"
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    All activity
                  </Link>
                </div>
                {data.myPendingClaims.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No active ownership claims. Browse found items if you lost something on campus.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.myPendingClaims.map((c) => (
                      <li key={c.id} className="flex items-center justify-between py-3 gap-3">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            {c.itemName}
                          </div>
                          <div className="text-xs text-slate-500">{c.claimRef}</div>
                        </div>
                        <ClaimStatusBadge status={c.claimStatus} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">
                    Recent Notifications
                  </h2>
                  <Link
                    to="/notifications"
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    View all
                  </Link>
                </div>
                {data.recentNotifications.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    You have no notifications yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.recentNotifications.map((n) => (
                      <li key={n.id} className="py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {n.title}
                          </span>
                          {!n.isRead && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                              NEW
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600">{n.body}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Recent Found Items & Recent Lost Reports */}
            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">
                    Recent Found Items on Campus
                  </h2>
                  <Link
                    to="/browse?type=FOUND"
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    Browse all found →
                  </Link>
                </div>
                {data.recentFoundItems.length === 0 ? (
                  <p className="text-sm text-slate-500">No found items listed yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.recentFoundItems.map((item) => (
                      <li key={item.id} className="py-3">
                        <Link
                          to={`/items/${item.id}`}
                          className="flex items-start justify-between gap-3 hover:opacity-85"
                        >
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              {item.itemName}
                            </div>
                            <div className="text-xs text-slate-500">
                              {item.categoryName} ·{' '}
                              {item.foundLocationName ?? 'BIET Campus'}
                            </div>
                          </div>
                          <CustodyStatusBadge status={item.custodyStatus} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">
                    Recent Lost Reports
                  </h2>
                  <Link
                    to="/browse?type=LOST"
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    Browse all lost →
                  </Link>
                </div>
                {data.recentLostReports.length === 0 ? (
                  <p className="text-sm text-slate-500">No open lost reports.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.recentLostReports.map((r) => (
                      <li key={r.id} className="flex items-start justify-between gap-3 py-3">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            {r.itemName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {r.reportRef} · {r.lastSeenLocationName}
                          </div>
                        </div>
                        <ReportStatusBadge status={r.reportStatus} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )
      )}
    </div>
  );
}
