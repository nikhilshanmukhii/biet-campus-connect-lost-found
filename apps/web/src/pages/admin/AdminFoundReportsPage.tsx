import { useEffect, useState, type FormEvent } from 'react';
import type { StorageLocationDTO } from '@biet/shared';
import { CheckCircle2, Plus, Trash2, X, XCircle } from 'lucide-react';
import { CustodyStatusBadge } from '../../components/StatusBadges';
import {
  adminApi,
  ApiError,
  lookupsApi,
  type AdminFoundReportRow,
} from '../../lib/api';

export function AdminFoundReportsPage() {
  const [rows, setRows] = useState<AdminFoundReportRow[]>([]);
  const [storageLocations, setStorageLocations] = useState<StorageLocationDTO[]>([]);
  const [suggestedPhysicalId, setSuggestedPhysicalId] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('AWAITING_DEPOSIT');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [activeRow, setActiveRow] = useState<AdminFoundReportRow | null>(null);
  const [physicalItemId, setPhysicalItemId] = useState('');
  const [storageLocationId, setStorageLocationId] = useState('');
  const [receivedAt, setReceivedAt] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [depositorName, setDepositorName] = useState('');
  const [depositorContact, setDepositorContact] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [clues, setClues] = useState<{ clueLabel: string; clueDetail: string }[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [queueRes, lookupRes] = await Promise.all([
        adminApi.foundReports(filterStatus || undefined),
        lookupsApi.getAll(),
      ]);
      setRows(queueRes.foundReports);
      setSuggestedPhysicalId(queueRes.suggestedPhysicalId);
      setStorageLocations(lookupRes.storageLocations);
      if (lookupRes.storageLocations[0] && !storageLocationId) {
        setStorageLocationId(String(lookupRes.storageLocations[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterStatus]);

  const openModal = (row: AdminFoundReportRow) => {
    setActiveRow(row);
    setPhysicalItemId(suggestedPhysicalId);
    setReceivedAt(new Date().toISOString().slice(0, 16));
    setDepositorName(row.finderName);
    setDepositorContact(row.finderPhone ?? '');
    setInternalNotes('');
    setClues([{ clueLabel: '', clueDetail: '' }]);
    setError(null);
  };

  const handleConfirmReceipt = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeRow) return;
    setSubmitting(true);
    setError(null);
    try {
      const validClues = clues.filter(
        (c) => c.clueLabel.trim().length >= 2 && c.clueDetail.trim().length >= 2
      );
      await adminApi.confirmReceipt(activeRow.itemId, {
        physicalItemId: physicalItemId.trim(),
        storageLocationId: Number(storageLocationId),
        receivedAt: new Date(receivedAt).toISOString(),
        depositorName: depositorName || null,
        depositorContact: depositorContact || null,
        internalNotes: internalNotes || null,
        privateClues: validClues,
      });
      setActiveRow(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to confirm receipt');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelNotDeposited = async (row: AdminFoundReportRow) => {
    try {
      await adminApi.cancelNotDeposited(row.itemId);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to cancel');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Found Reports &amp; Physical Deposit Queue
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Verify items physically dropped at the BIET Admin Office, assign a
            physical inventory tag, storage bin, and private ownership clues.
          </p>
        </div>

        <select
          aria-label="Filter found reports queue"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
        >
          <option value="AWAITING_DEPOSIT">Awaiting Physical Deposit</option>
          <option value="RECEIVED_BY_ADMIN">Already Received by Admin</option>
          <option value="">All Found Reports</option>
        </select>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading found reports queue...
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No found reports matching this queue filter.
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div
              key={r.foundReportId}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-slate-500">
                    {r.reportRef}
                    {r.physicalItemId ? ` · Tag: ${r.physicalItemId}` : ''} ·{' '}
                    {r.categoryName} · {r.foundLocationName}
                  </div>
                  <h2 className="mt-1 text-base font-bold text-slate-900">
                    {r.itemName}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">{r.description}</p>
                  <div className="mt-2 text-xs text-slate-500">
                    Finder: <strong>{r.finderName}</strong> ({r.finderInstitutionalId})
                    {r.finderPhone ? ` · ${r.finderPhone}` : ''}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <CustodyStatusBadge status={r.custodyStatus} />
                  {r.storageCode && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                      Bin: {r.storageCode}
                    </span>
                  )}
                </div>
              </div>

              {r.custodyStatus === 'AWAITING_DEPOSIT' && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => openModal(r)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Confirm Physical Receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelNotDeposited(r)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    <XCircle className="h-4 w-4" />
                    Mark Not Deposited
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Confirm Physical Receipt Modal */}
      {activeRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Confirm Physical Receipt
                </h2>
                <p className="text-xs text-slate-500">
                  {activeRow.reportRef} · {activeRow.itemName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveRow(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmReceipt} className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Physical Item ID *
                  </label>
                  <input
                    type="text"
                    value={physicalItemId}
                    onChange={(e) => setPhysicalItemId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Storage Bin *
                  </label>
                  <select
                    value={storageLocationId}
                    onChange={(e) => setStorageLocationId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    required
                  >
                    {storageLocations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.description}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Received Timestamp *
                  </label>
                  <input
                    type="datetime-local"
                    value={receivedAt}
                    onChange={(e) => setReceivedAt(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Depositor Name
                  </label>
                  <input
                    type="text"
                    value={depositorName}
                    onChange={(e) => setDepositorName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Internal Admin Notes (Private)
                </label>
                <textarea
                  rows={2}
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Condition upon deposit, contents counted..."
                />
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Private Ownership Clues (Hidden from Public)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setClues((c) => [...c, { clueLabel: '', clueDetail: '' }])
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Clue
                  </button>
                </div>
                {clues.map((clue, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-5">
                    <input
                      type="text"
                      placeholder="Label (e.g. Serial No)"
                      value={clue.clueLabel}
                      onChange={(e) =>
                        setClues((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, clueLabel: e.target.value } : item
                          )
                        )
                      }
                      className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Hidden detail..."
                      value={clue.clueDetail}
                      onChange={(e) =>
                        setClues((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, clueDetail: e.target.value } : item
                          )
                        )
                      }
                      className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setClues((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="flex items-center justify-center rounded border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-rose-600"
                      aria-label="Remove clue"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveRow(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting ? 'Confirming...' : 'Confirm Physical Custody'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
