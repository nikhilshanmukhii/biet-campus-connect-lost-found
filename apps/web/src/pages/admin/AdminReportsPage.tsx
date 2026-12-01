import { useEffect, useState } from 'react';
import type { AdminActivityLogDTO, CustodyStatus } from '@biet/shared';
import { AlertTriangle, Download, FileText, Play } from 'lucide-react';
import { CustodyStatusBadge } from '../../components/StatusBadges';
import { adminApi, ApiError } from '../../lib/api';

export function AdminReportsPage() {
  const [logs, setLogs] = useState<AdminActivityLogDTO[]>([]);
  const [escalated, setEscalated] = useState<
    {
      id: string;
      physicalItemId: string | null;
      itemName: string;
      custodyStatus: CustodyStatus;
      storageCode: string | null;
      receivedAt: string | null;
      daysInCustody: number;
    }[]
  >([]);
  const [dispatches, setDispatches] = useState<
    {
      id: string;
      itemName: string;
      physicalItemId: string | null;
      reminderName: string;
      daysUnclaimed: number;
      dispatchedAt: string;
      notes: string | null;
    }[]
  >([]);
  const [actionFilter, setActionFilter] = useState('');
  const [sweepMsg, setSweepMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [logRes, escRes] = await Promise.all([
        adminApi.auditLogs(actionFilter || undefined),
        adminApi.escalations(),
      ]);
      setLogs(logRes.logs);
      setEscalated(escRes.escalatedItems);
      setDispatches(escRes.dispatches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reports');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFilter]);

  const handleRunReminders = async () => {
    setError(null);
    setSweepMsg(null);
    try {
      const res = await adminApi.runEscalations();
      setSweepMsg(
        `Checked ${res.checkedThresholds} active threshold(s); flagged ${res.newlyEscalatedItems} item(s) and recorded ${res.dispatchesCreated} reminder dispatch(es). Zero items auto-disposed.`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sweep failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Unclaimed Escalations, Audit Logs &amp; Exports
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Read-only append-only administrator audit trail and unclaimed-item
            reminder escalation queue (no automatic disposal).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleRunReminders}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            <Play className="h-3.5 w-3.5" />
            Run Reminder Sweep Now
          </button>
          <a
            href="/api/v1/admin/reports/export.csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export Inventory CSV
          </a>
          <a
            href="/api/v1/admin/reports/export.pdf"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <FileText className="h-3.5 w-3.5" />
            Export Audit PDF
          </a>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {sweepMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {sweepMsg}
        </div>
      )}

      {/* Unclaimed Escalations Queue */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-600" />
          <h2 className="text-base font-bold text-slate-900">
            Unclaimed Escalated Items ({escalated.length})
          </h2>
        </div>

        {escalated.length === 0 ? (
          <p className="text-sm text-slate-500">
            No items currently exceed active retention reminder thresholds.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Physical Tag</th>
                  <th className="px-3 py-2">Item</th>
                  <th className="px-3 py-2">Storage Bin</th>
                  <th className="px-3 py-2">Days Unclaimed</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {escalated.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2 font-mono font-bold">
                      {item.physicalItemId ?? 'N/A'}
                    </td>
                    <td className="px-3 py-2 font-semibold">{item.itemName}</td>
                    <td className="px-3 py-2 font-mono">{item.storageCode ?? '—'}</td>
                    <td className="px-3 py-2">{item.daysInCustody} days</td>
                    <td className="px-3 py-2">
                      <CustodyStatusBadge status={item.custodyStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {dispatches.length > 0 && (
          <div className="border-t border-slate-100 pt-3">
            <h3 className="mb-2 text-xs font-bold uppercase text-slate-500">
              Recent Reminder Dispatches
            </h3>
            <ul className="space-y-1 text-xs text-slate-600">
              {dispatches.slice(0, 10).map((d) => (
                <li key={d.id}>
                  <strong>{d.reminderName}</strong> ({d.daysUnclaimed}d) —{' '}
                  {d.itemName} ({d.physicalItemId ?? 'Unassigned'}) ·{' '}
                  {new Date(d.dispatchedAt).toLocaleString()}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Immutable Admin Activity Logs */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">
            Immutable Administrator Activity Log (Append-Only)
          </h2>
          <input
            type="search"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Filter by action code..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">ID</th>
                <th className="px-3 py-2">Timestamp</th>
                <th className="px-3 py-2">Admin</th>
                <th className="px-3 py-2">Action Code</th>
                <th className="px-3 py-2">Target</th>
                <th className="px-3 py-2">After State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 font-mono text-slate-500">#{l.id}</td>
                  <td className="px-3 py-2 text-slate-600">
                    {new Date(l.createdAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 font-semibold">
                    {l.adminName} ({l.adminInstitutionalId})
                  </td>
                  <td className="px-3 py-2 font-mono font-bold text-slate-900">
                    {l.actionCode}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-600">
                    {l.targetTable}:{l.targetId.slice(0, 12)}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                    {l.afterState ? JSON.stringify(l.afterState) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
