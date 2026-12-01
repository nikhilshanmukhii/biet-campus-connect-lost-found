import { useEffect, useState, type FormEvent } from 'react';
import {
  CUSTODY_STATUSES,
  type StorageLocationDTO,
} from '@biet/shared';
import {
  ArrowRightLeft,
  History,
  KeyRound,
  Link2,
  PlusSquare,
  Search,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { CustodyStatusBadge } from '../../components/StatusBadges';
import {
  adminApi,
  ApiError,
  lookupsApi,
  type AdminFoundReportRow,
  type AdminInventoryRow,
  type AdminItemDetailResponse,
} from '../../lib/api';

export function AdminInventoryPage() {
  const [items, setItems] = useState<AdminInventoryRow[]>([]);
  const [storageLocations, setStorageLocations] = useState<StorageLocationDTO[]>([]);
  const [q, setQ] = useState('');
  const [custodyStatus, setCustodyStatus] = useState('');
  const [storageLocationId, setStorageLocationId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Drawer & Modal states
  const [drawerDetail, setDrawerDetail] = useState<AdminItemDetailResponse | null>(
    null
  );
  const [moveTarget, setMoveTarget] = useState<AdminInventoryRow | null>(null);
  const [moveStorageId, setMoveStorageId] = useState('');
  const [moveNotes, setMoveNotes] = useState('');

  const [clueTarget, setClueTarget] = useState<AdminInventoryRow | null>(null);
  const [clueLabel, setClueLabel] = useState('');
  const [clueDetail, setClueDetail] = useState('');

  const [linkTarget, setLinkTarget] = useState<AdminInventoryRow | null>(null);
  const [awaitingReports, setAwaitingReports] = useState<AdminFoundReportRow[]>([]);
  const [selectedFoundReportId, setSelectedFoundReportId] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [invRes, lookRes] = await Promise.all([
        adminApi.inventory({
          q: q || undefined,
          custodyStatus: custodyStatus || undefined,
          storageLocationId: storageLocationId || undefined,
        }),
        lookupsApi.getAll(),
      ]);
      setItems(invRes.items);
      setStorageLocations(lookRes.storageLocations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custodyStatus, storageLocationId]);

  const openHistoryDrawer = async (itemId: string) => {
    try {
      const detail = await adminApi.itemDetail(itemId);
      setDrawerDetail(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load details');
    }
  };

  const handleMoveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    try {
      await adminApi.moveStorage(moveTarget.id, Number(moveStorageId), moveNotes);
      setMoveTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to move storage');
    }
  };

  const handleAddClueSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!clueTarget) return;
    try {
      await adminApi.addPrivateClue(clueTarget.id, clueLabel, clueDetail);
      setClueTarget(null);
      setClueLabel('');
      setClueDetail('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add clue');
    }
  };

  const openLinkModal = async (item: AdminInventoryRow) => {
    setLinkTarget(item);
    const qRes = await adminApi.foundReports('AWAITING_DEPOSIT');
    setAwaitingReports(qRes.foundReports);
    if (qRes.foundReports[0]) {
      setSelectedFoundReportId(qRes.foundReports[0].foundReportId);
    }
  };

  const handleLinkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!linkTarget || !selectedFoundReportId) return;
    try {
      await adminApi.linkFoundReport(linkTarget.id, selectedFoundReportId);
      setLinkTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to link found report');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Physical Custody Inventory
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track physical items, reassign storage locations, manage private clues,
            and inspect append-only custody history.
          </p>
        </div>
        <Link
          to="/admin/inventory/new"
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
        >
          <PlusSquare className="h-4 w-4" />
          Manual Registration
        </Link>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-4"
      >
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by Physical ID, Report Ref, or item name..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
          />
        </div>

        <select
          aria-label="Filter inventory custody status"
          value={custodyStatus}
          onChange={(e) => setCustodyStatus(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
        >
          <option value="">All Custody Statuses</option>
          {CUSTODY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter inventory storage bin"
          value={storageLocationId}
          onChange={(e) => setStorageLocationId(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
        >
          <option value="">All Storage Bins</option>
          {storageLocations.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code}
            </option>
          ))}
        </select>
      </form>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading inventory...
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Physical ID / Source</th>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">Custody Status</th>
                <th className="px-4 py-3">Storage Bin</th>
                <th className="px-4 py-3">Private Clues</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-bold text-slate-900">
                      {item.physicalItemId ?? 'UNASSIGNED'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {item.registrationSource === 'ADMIN_MANUAL'
                        ? 'Manual Walk-In'
                        : item.foundReportRef ?? 'Online Report'}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{item.itemName}</div>
                    <div className="text-xs text-slate-500">{item.categoryName}</div>
                  </td>
                  <td className="px-4 py-3">
                    <CustodyStatusBadge status={item.custodyStatus} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">
                    {item.storageCode ?? '—'}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-700">
                    {item.privateClueCount} clue(s)
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openHistoryDrawer(item.id)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <History className="h-3.5 w-3.5" />
                        History
                      </button>
                      {item.custodyStatus !== 'AWAITING_DEPOSIT' &&
                        item.custodyStatus !== 'RETURNED' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMoveTarget(item);
                              setMoveStorageId(
                                String(
                                  item.storageLocationId ??
                                    storageLocations[0]?.id ??
                                    ''
                                )
                              );
                              setMoveNotes('');
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            Move
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => setClueTarget(item)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Clue
                      </button>
                      {!item.foundReportId &&
                        item.registrationSource === 'ADMIN_MANUAL' && (
                          <button
                            type="button"
                            onClick={() => openLinkModal(item)}
                            className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            Link Report
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Move Storage Modal */}
      {moveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              Move Storage Bin ({moveTarget.physicalItemId})
            </h2>
            <form onSubmit={handleMoveSubmit} className="mt-4 space-y-3">
              <select
                value={moveStorageId}
                onChange={(e) => setMoveStorageId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              >
                {storageLocations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.description}
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                value={moveNotes}
                onChange={(e) => setMoveNotes(e.target.value)}
                placeholder="Reason for relocating storage bin..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMoveTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
                >
                  Confirm Move
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Clue Modal */}
      {clueTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              Add Private Ownership Clue
            </h2>
            <form onSubmit={handleAddClueSubmit} className="mt-4 space-y-3">
              <input
                type="text"
                placeholder="Clue label (e.g. Wallpaper / Inside engraving)"
                value={clueLabel}
                onChange={(e) => setClueLabel(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
              <textarea
                rows={3}
                placeholder="Hidden verification detail..."
                value={clueDetail}
                onChange={(e) => setClueDetail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setClueTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
                >
                  Save Private Clue
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link Online Found Report Modal */}
      {linkTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              Link to Online Found Report
            </h2>
            {awaitingReports.length === 0 ? (
              <div className="mt-4 space-y-4">
                <p className="text-sm text-slate-600">
                  No unlinked AWAITING_DEPOSIT online found reports available.
                </p>
                <button
                  type="button"
                  onClick={() => setLinkTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleLinkSubmit} className="mt-4 space-y-3">
                <select
                  value={selectedFoundReportId}
                  onChange={(e) => setSelectedFoundReportId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {awaitingReports.map((fr) => (
                    <option key={fr.foundReportId} value={fr.foundReportId}>
                      {fr.reportRef} — {fr.itemName} ({fr.finderName})
                    </option>
                  ))}
                </select>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setLinkTarget(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Link Found Report
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Chronological Custody History Drawer */}
      {drawerDetail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50">
          <div className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="font-mono text-xs text-slate-500">
                  {drawerDetail.item.physicalItemId ?? 'Pending Tag'}
                </div>
                <h2 className="text-lg font-bold text-slate-900">
                  {drawerDetail.item.itemName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawerDetail(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
                aria-label="Close drawer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-6">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Private Ownership Clues (Admin Only)
                </h3>
                {drawerDetail.privateClues.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500">No private clues recorded.</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {drawerDetail.privateClues.map((c) => (
                      <li
                        key={c.id}
                        className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs"
                      >
                        <div className="font-bold text-amber-950">{c.clueLabel}</div>
                        <div className="text-amber-900">{c.clueDetail}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Append-Only Chronological Custody History
                </h3>
                <ol className="mt-3 space-y-3 border-l-2 border-slate-200 pl-4">
                  {drawerDetail.custodyHistory.map((h) => (
                    <li key={h.id} className="relative">
                      <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-slate-800" />
                      <div className="text-xs font-bold text-slate-900">
                        {h.eventType}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {h.fromStatus ?? 'NONE'} → {h.toStatus ?? 'SAME'}
                        {h.storageLocationCode ? ` · Bin ${h.storageLocationCode}` : ''}
                      </div>
                      {h.notes && (
                        <p className="mt-1 text-xs text-slate-700">{h.notes}</p>
                      )}
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {h.actorName} · {new Date(h.recordedAt).toLocaleString()}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
