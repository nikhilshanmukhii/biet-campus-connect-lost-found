import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  Printer,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { CollectionReceiptModal } from '../../components/CollectionReceiptModal';
import { ClaimStatusBadge, CustodyStatusBadge } from '../../components/StatusBadges';
import {
  adminApi,
  ApiError,
  type CompletedReceiptRow,
  type ReadyForHandoverRow,
} from '../../lib/api';

export function AdminReturnsPage() {
  const [q, setQ] = useState('');
  const [readyQueue, setReadyQueue] = useState<ReadyForHandoverRow[]>([]);
  const [completed, setCompleted] = useState<CompletedReceiptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Handover modal
  const [target, setTarget] = useState<ReadyForHandoverRow | null>(null);
  const [recipientIdChecked, setRecipientIdChecked] = useState('');
  const [identityVerified, setIdentityVerified] = useState(false);
  const [ownershipCluesVerified, setOwnershipCluesVerified] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Receipt viewer modal
  const [viewReceiptNumber, setViewReceiptNumber] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi.returnsQueue(q || undefined);
      setReadyQueue(res.readyForHandover);
      setCompleted(res.completedReceipts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load returns queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openHandover = (row: ReadyForHandoverRow) => {
    setTarget(row);
    setRecipientIdChecked(`BIET ID ${row.claimantInstitutionalId}`);
    setIdentityVerified(false);
    setOwnershipCluesVerified(false);
    setNotes('');
    setError(null);
  };

  const handleConfirmHandover = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (!identityVerified || !ownershipCluesVerified) {
      setError('Confirm both in-person identity and ownership verification checkboxes.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.confirmHandover({
        claimId: target.claimId,
        recipientIdChecked,
        identityVerified: true,
        ownershipCluesVerified: true,
        notes: notes || null,
      });
      setTarget(null);
      setViewReceiptNumber(res.receiptNumber);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Handover failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-2xl font-bold text-slate-900">
          In-Person Verification, Handover &amp; Collection Receipts
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Look up verified claims by <code>claim_ref</code> or{' '}
          <code>physical_item_id</code>, complete the physical handover checklist,
          and issue official Collection Receipts (<code>RCPT-YYYY-NNNNN</code>).
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="no-print rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
        className="no-print flex gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Lookup by CLM-YYYY-NNNNN, BIET-PHY-..., or claimant ID..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Lookup
        </button>
      </form>

      {/* Ready for Physical Handover */}
      <section className="no-print space-y-3">
        <h2 className="text-lg font-bold text-slate-900">
          Ready for In-Person Handover ({readyQueue.length})
        </h2>
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading returns queue...
          </div>
        ) : readyQueue.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No claims currently awaiting in-person pickup. Approve eligible claims in
            Claims Verification first.
          </div>
        ) : (
          <div className="space-y-3">
            {readyQueue.map((row) => (
              <div
                key={row.claimId}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="font-mono text-xs text-slate-500">
                    {row.claimRef} · Tag: {row.physicalItemId ?? 'Unassigned'} · Bin:{' '}
                    {row.storageCode ?? '—'}
                  </div>
                  <h3 className="mt-1 text-base font-bold text-slate-900">
                    {row.itemName}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Claimant: <strong>{row.claimantName}</strong> (
                    {row.claimantInstitutionalId})
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ClaimStatusBadge status={row.claimStatus} />
                  <CustodyStatusBadge status={row.custodyStatus} />
                  <button
                    type="button"
                    onClick={() => openHandover(row)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Confirm Physical Handover
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Completed Handovers / Collection Receipts */}
      <section className="no-print space-y-3">
        <h2 className="text-lg font-bold text-slate-900">
          Issued Collection Receipts ({completed.length})
        </h2>
        {completed.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No completed handovers yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Receipt #</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Recipient &amp; ID Checked</th>
                  <th className="px-4 py-3">Handed Over At</th>
                  <th className="px-4 py-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {completed.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-emerald-800">
                      {rec.receiptNumber}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {rec.itemName}
                      </div>
                      <div className="text-xs text-slate-500">
                        {rec.physicalItemId ?? rec.claimRef}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-slate-900">
                        {rec.recipientName}
                      </div>
                      <div className="text-slate-500">{rec.recipientIdChecked}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {new Date(rec.handedOverAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-2">
                        <button
                          type="button"
                          onClick={() => setViewReceiptNumber(rec.receiptNumber)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Print View
                        </button>
                        <a
                          href={`/api/v1/receipts/${encodeURIComponent(
                            rec.receiptNumber
                          )}/pdf`}
                          className="inline-flex items-center gap-1 rounded bg-[#0f2744] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#163a66]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          PDF
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Handover Checklist Modal */}
      {target && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-700" />
                <h2 className="text-lg font-bold text-slate-900">
                  In-Person Verification Checklist
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setTarget(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmHandover} className="mt-4 space-y-4">
              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                <div>
                  <strong>Item:</strong> {target.itemName} ({target.physicalItemId})
                </div>
                <div>
                  <strong>Claimant:</strong> {target.claimantName} (
                  {target.claimantInstitutionalId})
                </div>
                <div className="mt-1">
                  <strong>Claimed Clues:</strong> {target.privateCluesProvided}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Institutional / Government ID Verified *
                </label>
                <input
                  type="text"
                  value={recipientIdChecked}
                  onChange={(e) => setRecipientIdChecked(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  required
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={identityVerified}
                  onChange={(e) => setIdentityVerified(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300"
                />
                <span>
                  I physically inspected the recipient&apos;s BIET Institutional ID
                  / photo ID card and confirmed their identity.
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={ownershipCluesVerified}
                  onChange={(e) => setOwnershipCluesVerified(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300"
                />
                <span>
                  I verified private ownership clues / physical item match in person
                  before releasing the item.
                </span>
              </label>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Handover Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting
                    ? 'Recording Handover...'
                    : 'Confirm Physical Handover & Issue Receipt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewReceiptNumber && (
        <CollectionReceiptModal
          receiptNumber={viewReceiptNumber}
          onClose={() => setViewReceiptNumber(null)}
        />
      )}
    </div>
  );
}
