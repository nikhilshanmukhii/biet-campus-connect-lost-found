import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSearch,
  Inbox,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { adminApi, type AdminKpisResponse } from '../../lib/api';

export function AdminDashboardPage() {
  const [data, setData] = useState<AdminKpisResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminApi
      .kpis()
      .then(setData)
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Failed to load KPIs')
      )
      .finally(() => setLoading(false));
  }, []);

  const kpiCards = data
    ? [
        {
          label: 'Awaiting Physical Deposit',
          value: data.awaitingDeposit,
          to: '/admin/found-reports',
          icon: Inbox,
          tone: 'border-amber-300 bg-amber-50 text-amber-950',
        },
        {
          label: 'In Admin Custody',
          value: data.receivedByAdmin,
          to: '/admin/inventory',
          icon: Boxes,
          tone: 'border-sky-200 bg-sky-50 text-sky-950',
        },
        {
          label: 'Ready for Collection',
          value: data.readyForCollection,
          to: '/admin/returns',
          icon: ShieldCheck,
          tone: 'border-indigo-200 bg-indigo-50 text-indigo-950',
        },
        {
          label: 'Pending Claims',
          value: data.pendingClaims,
          to: '/admin/claims',
          icon: ClipboardCheck,
          tone: 'border-purple-200 bg-purple-50 text-purple-950',
        },
        {
          label: 'Verification Pending',
          value: data.verificationPending,
          to: '/admin/returns',
          icon: Clock,
          tone: 'border-teal-200 bg-teal-50 text-teal-950',
        },
        {
          label: 'Returned Items',
          value: data.returned,
          to: '/admin/inventory',
          icon: CheckCircle2,
          tone: 'border-emerald-200 bg-emerald-50 text-emerald-950',
        },
        {
          label: 'Unclaimed Escalations',
          value: data.unclaimedEscalated,
          to: '/admin/reports',
          icon: AlertOctagon,
          tone: 'border-rose-200 bg-rose-50 text-rose-950',
        },
        {
          label: 'Open Lost Reports',
          value: data.openLostReports,
          to: '/admin/inventory',
          icon: FileSearch,
          tone: 'border-slate-200 bg-white text-slate-900',
        },
        {
          label: 'Active Campus Users',
          value: data.activeUsers,
          to: '/admin/users',
          icon: Users,
          tone: 'border-slate-200 bg-white text-slate-900',
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Admin Custody &amp; Operations Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live custody counts, physical deposit queue, claim reviews, and immutable
            audit activity.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/found-reports"
            className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
          >
            Confirm Physical Receipts
          </Link>
          <Link
            to="/admin/inventory/new"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            + Manual Walk-In Intake
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((k) => (
            <div
              key={k}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {kpiCards.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.label}
                  to={card.to}
                  className={`rounded-2xl border p-5 shadow-sm transition hover:shadow ${card.tone}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide opacity-80">
                      {card.label}
                    </span>
                    <Icon className="h-5 w-5 opacity-75" />
                  </div>
                  <div className="mt-3 text-3xl font-extrabold">{card.value}</div>
                </Link>
              );
            })}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Recent Administrator Activity Feed
              </h2>
              <Link
                to="/admin/reports"
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                View full immutable log →
              </Link>
            </div>
            {data && (data.recentActivity?.length ?? 0) === 0 ? (
              <p className="text-sm text-slate-500">
                No admin custody or verification actions recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {(data?.recentActivity ?? []).map((act) => (
                  <li
                    key={act.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                  >
                    <div>
                      <span className="font-mono text-xs font-bold text-slate-800">
                        {act.actionCode}
                      </span>{' '}
                      <span className="text-slate-600">
                        by <strong>{act.adminName}</strong> on{' '}
                        <span className="font-mono text-xs">{act.targetTable}</span>
                      </span>
                    </div>
                    <span className="text-xs text-slate-400">
                      {new Date(act.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
