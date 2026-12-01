import { useEffect, useState, type FormEvent } from 'react';
import {
  Download,
  Lock,
  MessageSquare,
  Pencil,
  Printer,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { CollectionReceiptModal } from '../../components/CollectionReceiptModal';
import {
  ClaimStatusBadge,
  CustodyStatusBadge,
  ReportStatusBadge,
} from '../../components/StatusBadges';
import {
  ApiError,
  claimsApi,
  reportsApi,
  type ClaimMessageItem,
  type MyFoundReportItem,
  type MyLostReportItem,
  type StudentClaimRow,
} from '../../lib/api';

export function MyActivityPage() {
  const [tab, setTab] = useState<'lost' | 'found' | 'claims'>('lost');
  const [lostReports, setLostReports] = useState<MyLostReportItem[]>([]);
  const [foundReports, setFoundReports] = useState<MyFoundReportItem[]>([]);
  const [claims, setClaims] = useState<StudentClaimRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingLostId, setEditingLostId] = useState<string | null>(null);
  const [editDesc, setEditDesc] = useState('');

  // Messaging Drawer
  const [activeClaim, setActiveClaim] = useState<StudentClaimRow | null>(null);
  const [messages, setMessages] = useState<ClaimMessageItem[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [viewReceiptNumber, setViewReceiptNumber] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [repRes, clmRes] = await Promise.all([
        reportsApi.myActivity(),
        claimsApi.myClaims(),
      ]);
      setLostReports(repRes.lostReports);
      setFoundReports(repRes.foundReports);
      setClaims(clmRes.claims);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load activity');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openMessages = async (claim: StudentClaimRow) => {
    setActiveClaim(claim);
    const res = await claimsApi.messages(claim.id);
    setMessages(res.messages);
  };

  const handleSendMsg = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeClaim || !newMessage.trim()) return;
    setSendingMsg(true);
    try {
      const res = await claimsApi.sendMessage(activeClaim.id, newMessage.trim());
      setMessages((prev) => [...prev, res.message]);
      setNewMessage('');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleWithdrawLost = async (id: string) => {
    setError(null);
    try {
      await reportsApi.withdrawLost(id);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to withdraw');
    }
  };

  const handleSaveLostEdit = async (id: string) => {
    setError(null);
    try {
      await reportsApi.updateLost(id, { description: editDesc });
      setEditingLostId(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update');
    }
  };

  const handleWithdrawFound = async (id: string) => {
    setError(null);
    try {
      await reportsApi.withdrawFound(id);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to withdraw');
    }
  };

  const handleWithdrawClaim = async (id: string) => {
    setError(null);
    try {
      await claimsApi.withdraw(id);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to withdraw claim');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Reports &amp; Claims</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your lost reports, track physical deposit status of found items,
          and communicate privately with BIET Lost &amp; Found Administrators.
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

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setTab('lost')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === 'lost'
              ? 'bg-[#0f2744] text-white'
              : 'text-slate-700 hover:bg-slate-200/70'
          }`}
        >
          My Lost Reports ({lostReports.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('found')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === 'found'
              ? 'bg-[#0f2744] text-white'
              : 'text-slate-700 hover:bg-slate-200/70'
          }`}
        >
          My Found Reports ({foundReports.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('claims')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === 'claims'
              ? 'bg-[#0f2744] text-white'
              : 'text-slate-700 hover:bg-slate-200/70'
          }`}
        >
          My Ownership Claims ({claims.length})
        </button>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading your activity...
        </div>
      ) : tab === 'lost' ? (
        lostReports.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            You have not submitted any lost reports yet.{' '}
            <Link to="/report/lost" className="font-semibold text-blue-700 underline">
              Report a lost item
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {lostReports.map((r) => {
              const editable = ['OPEN', 'FLAGGED', 'MATCHED_LINKED'].includes(
                r.reportStatus
              );
              return (
                <div
                  key={r.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-slate-500">
                        {r.reportRef} · {r.categoryName} · {r.lastSeenLocationName}
                      </div>
                      <h2 className="mt-1 text-base font-bold text-slate-900">
                        {r.itemName}
                      </h2>
                    </div>
                    <ReportStatusBadge status={r.reportStatus} />
                  </div>

                  {editingLostId === r.id ? (
                    <div className="mt-3 space-y-2">
                      <textarea
                        rows={3}
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveLostEdit(r.id)}
                          className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Save Changes
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLostId(null)}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-slate-700">{r.description}</p>
                  )}

                  {editable && editingLostId !== r.id && (
                    <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLostId(r.id);
                          setEditDesc(r.description);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit Description
                      </button>
                      <button
                        type="button"
                        onClick={() => handleWithdrawLost(r.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Withdraw Report
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : tab === 'found' ? (
        foundReports.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            You have not submitted any found reports yet.
          </div>
        ) : (
          <div className="space-y-4">
            {foundReports.map((r) => (
              <div
                key={r.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      {r.reportRef}
                      {r.physicalItemId ? ` · Physical ID: ${r.physicalItemId}` : ''} ·{' '}
                      {r.foundLocationName}
                    </div>
                    <h2 className="mt-1 text-base font-bold text-slate-900">
                      {r.itemName}
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <ReportStatusBadge status={r.reportStatus} />
                    <CustodyStatusBadge status={r.custodyStatus} />
                  </div>
                </div>
                <p className="mt-2 text-sm text-slate-700">{r.description}</p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  {r.isReceiptLocked ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                      <Lock className="h-3.5 w-3.5 text-emerald-700" />
                      Confirmed &amp; locked in BIET Admin custody (read-only)
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleWithdrawFound(r.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Withdraw Pre-Deposit Report
                    </button>
                  )}
                  <Link
                    to={`/items/${r.itemId}`}
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    View public listing →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )
      ) : claims.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          You have not submitted any ownership claims yet. Browse{' '}
          <Link to="/browse" className="font-semibold text-blue-700 underline">
            Found Items
          </Link>{' '}
          to claim a lost item.
        </div>
      ) : (
        <div className="space-y-4">
          {claims.map((c) => {
            const canWithdraw = !['COMPLETED_RETURNED', 'REJECTED', 'WITHDRAWN'].includes(
              c.claimStatus
            );
            return (
              <div
                key={c.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      {c.claimRef}
                      {c.physicalItemId ? ` · Item: ${c.physicalItemId}` : ''}
                    </div>
                    <h2 className="mt-1 text-base font-bold text-slate-900">
                      {c.itemName}
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <ClaimStatusBadge status={c.claimStatus} />
                    <CustodyStatusBadge status={c.custodyStatus} />
                  </div>
                </div>

                <p className="text-sm text-slate-700">{c.ownershipExplanation}</p>

                {c.rejectionReason && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    <strong>Rejection Reason:</strong> {c.rejectionReason}
                  </div>
                )}

                {c.collectionRecord && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-bold">
                          <Lock className="h-3.5 w-3.5" />
                          Collection Confirmed (Read-Only) · Receipt{' '}
                          <span className="font-mono">
                            {c.collectionRecord.receiptNumber}
                          </span>
                        </div>
                        <div className="mt-1">
                          Handed over at{' '}
                          {new Date(c.collectionRecord.handedOverAt).toLocaleString()} ·
                          ID Checked: {c.collectionRecord.recipientIdChecked}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setViewReceiptNumber(c.collectionRecord!.receiptNumber)
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-100"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Print Receipt
                        </button>
                        <a
                          href={`/api/v1/receipts/${encodeURIComponent(
                            c.collectionRecord.receiptNumber
                          )}/pdf`}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-900"
                        >
                          <Download className="h-3.5 w-3.5" />
                          PDF
                        </a>
                      </div>
                    </div>
                  </div>
                )}

                {c.evidenceFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {c.evidenceFiles.map((ev) => (
                      <a
                        key={ev.id}
                        href={ev.signedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:underline"
                      >
                        {ev.originalFilename}
                      </a>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => openMessages(c)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2744] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#163a66]"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Private Messages with Admin
                  </button>
                  {canWithdraw && (
                    <button
                      type="button"
                      onClick={() => handleWithdrawClaim(c.id)}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800"
                    >
                      Withdraw Claim
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Private Messages Drawer */}
      {activeClaim && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50">
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <div className="font-mono text-xs text-slate-500">
                  {activeClaim.claimRef}
                </div>
                <h2 className="text-base font-bold text-slate-900">
                  Admin Messages — {activeClaim.itemName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveClaim(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
                aria-label="Close message drawer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {messages.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No messages yet. Send a private message to BIET Lost &amp; Found
                  Administrators below.
                </p>
              ) : (
                messages.map((m) => {
                  const isAdm = ['ADMIN', 'SYSTEM_OWNER'].includes(m.senderRoleCode);
                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl p-3 text-xs ${
                        isAdm
                          ? 'bg-slate-100 text-slate-900 mr-6'
                          : 'bg-[#0f2744] text-white ml-6'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[10px] opacity-75">
                        <span className="font-bold">
                          {isAdm ? `BIET Admin (${m.senderName})` : 'You'}
                        </span>
                        <span>{new Date(m.sentAt).toLocaleString()}</span>
                      </div>
                      <div>{m.messageBody}</div>
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={handleSendMsg}
              className="flex gap-2 border-t border-slate-200 p-4"
            >
              <input
                type="text"
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                placeholder="Write a private message..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={sendingMsg || !newMessage.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0f2744] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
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
