import { useEffect, useState, type FormEvent } from 'react';
import { CLAIM_STATUSES } from '@biet/shared';
import {
  CheckCircle2,
  FileText,
  HelpCircle,
  KeyRound,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { ClaimStatusBadge, CustodyStatusBadge } from '../../components/StatusBadges';
import {
  adminApi,
  ApiError,
  claimsApi,
  type AdminClaimDetailResponse,
  type AdminClaimRow,
  type ClaimMessageItem,
} from '../../lib/api';

export function AdminClaimsPage() {
  const [claims, setClaims] = useState<AdminClaimRow[]>([]);
  const [filterStatus, setFilterStatus] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminClaimDetailResponse | null>(null);
  const [messages, setMessages] = useState<ClaimMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [msgText, setMsgText] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [infoPrompt, setInfoPrompt] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [showInfoBox, setShowInfoBox] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const loadList = async () => {
    setLoading(true);
    try {
      const res = await adminApi.claims(filterStatus || undefined);
      setClaims(res.claims);
      if (!selectedId && res.claims[0]) {
        setSelectedId(res.claims[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load claims');
    } finally {
      setLoading(false);
    }
  };

  const loadSelected = async (claimId: string) => {
    try {
      const [det, msgs] = await Promise.all([
        adminApi.claimDetail(claimId),
        claimsApi.messages(claimId),
      ]);
      setDetail(det);
      setMessages(msgs.messages);
      setShowRejectBox(false);
      setShowInfoBox(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load claim detail');
    }
  };

  useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterStatus]);

  useEffect(() => {
    if (selectedId) {
      void loadSelected(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId]);

  const handleReviewAction = async (
    action: 'UNDER_REVIEW' | 'INFO_REQUESTED' | 'APPROVE_FOR_VERIFICATION' | 'REJECT'
  ) => {
    if (!selectedId) return;
    setError(null);
    setActionBusy(true);
    try {
      await adminApi.reviewClaim(selectedId, {
        action,
        rejectionReason: action === 'REJECT' ? rejectReason : null,
        messageToClaimant:
          action === 'INFO_REQUESTED'
            ? infoPrompt
            : action === 'APPROVE_FOR_VERIFICATION'
            ? 'Claim approved for in-person verification. Please visit BIET Admin Office with your institutional ID card.'
            : null,
        readyStatus: 'VERIFICATION_PENDING',
      });
      await Promise.all([loadList(), loadSelected(selectedId)]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Review action failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedId || !msgText.trim()) return;
    try {
      const res = await claimsApi.sendMessage(selectedId, msgText.trim());
      setMessages((prev) => [...prev, res.message]);
      setMsgText('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to send message');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Claims Verification &amp; Evidence Review
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Compare admin-recorded private clues against claimant submissions.
            Approval moves items to <strong>READY_FOR_COLLECTION</strong> for
            mandatory in-person handover (never directly <code>RETURNED</code>).
          </p>
        </div>

        <select
          aria-label="Filter claims by status"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
        >
          <option value="">All Claim Statuses</option>
          {CLAIM_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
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

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Claims Queue */}
        <div className="lg:col-span-4 space-y-2">
          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
              Loading claims...
            </div>
          ) : claims.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              No claims found.
            </div>
          ) : (
            claims.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full rounded-xl border p-4 text-left transition ${
                  selectedId === c.id
                    ? 'border-amber-500 bg-amber-50/60 shadow-sm'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-slate-700">
                    {c.claimRef}
                  </span>
                  <ClaimStatusBadge status={c.claimStatus} />
                </div>
                <div className="mt-1 font-bold text-sm text-slate-900">
                  {c.itemName}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  Claimant: {c.claimantName} ({c.claimantInstitutionalId})
                </div>
              </button>
            ))
          )}
        </div>

        {/* Right: Split Comparison & Messaging */}
        <div className="lg:col-span-8">
          {!detail ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Select a claim on the left to inspect private clues and evidence.
            </div>
          ) : (
            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="font-mono text-xs text-slate-500">
                    {detail.claim.claimRef} · Physical Item:{' '}
                    {detail.claim.physicalItemId ?? 'Unassigned'} · Bin:{' '}
                    {detail.claim.storageCode ?? '—'}
                  </div>
                  <h2 className="mt-1 text-xl font-bold text-slate-900">
                    {detail.claim.itemName}
                  </h2>
                  <div className="mt-1 text-xs text-slate-600">
                    Claimant: <strong>{detail.claim.claimantName}</strong> (
                    {detail.claim.claimantInstitutionalId} ·{' '}
                    {detail.claim.claimantEmail}
                    {detail.claim.claimantPhone
                      ? ` · ${detail.claim.claimantPhone}`
                      : ''}
                    )
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <ClaimStatusBadge status={detail.claim.claimStatus} />
                  <CustodyStatusBadge status={detail.claim.custodyStatus} />
                </div>
              </div>

              {/* Split Comparison */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-950">
                    <KeyRound className="h-4 w-4" />
                    Admin Private Clues (Ground Truth)
                  </div>
                  {detail.adminPrivateClues.length === 0 ? (
                    <p className="text-xs text-amber-900">
                      No private clues recorded on this item yet.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {detail.adminPrivateClues.map((cl) => (
                        <li key={cl.id} className="rounded bg-white/80 p-2 text-xs">
                          <div className="font-bold text-slate-900">
                            {cl.clueLabel}
                          </div>
                          <div className="text-slate-700">{cl.clueDetail}</div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {detail.physicalInternalNotes && (
                    <div className="border-t border-amber-200 pt-2 text-xs text-amber-900">
                      <strong>Receipt Notes:</strong> {detail.physicalInternalNotes}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-950">
                    <ShieldAlert className="h-4 w-4" />
                    Claimant Submission &amp; Evidence
                  </div>
                  <div className="text-xs">
                    <div className="font-bold text-slate-900">Explanation:</div>
                    <p className="text-slate-700">
                      {detail.claim.ownershipExplanation}
                    </p>
                  </div>
                  <div className="text-xs">
                    <div className="font-bold text-slate-900">
                      Private Clues Provided:
                    </div>
                    <p className="text-slate-700">
                      {detail.claim.privateCluesProvided}
                    </p>
                  </div>
                  <div className="text-xs">
                    <div className="font-bold text-slate-900">
                      Private Evidence (Short-Lived Signed URLs):
                    </div>
                    {detail.evidenceFiles.length === 0 ? (
                      <p className="text-slate-500">No files uploaded.</p>
                    ) : (
                      <div className="mt-1 flex flex-wrap gap-2">
                        {detail.evidenceFiles.map((ev) => (
                          <a
                            key={ev.id}
                            href={ev.signedUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:underline"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            {ev.originalFilename}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Controls */}
              {!['COMPLETED_RETURNED', 'REJECTED', 'WITHDRAWN'].includes(
                detail.claim.claimStatus
              ) && (
                <div className="space-y-3 border-t border-slate-100 pt-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleReviewAction('UNDER_REVIEW')}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Mark Under Review
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        setShowInfoBox((v) => !v);
                        setShowRejectBox(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      <HelpCircle className="h-4 w-4" />
                      Request Additional Info
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleReviewAction('APPROVE_FOR_VERIFICATION')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Approve for In-Person Verification
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        setShowRejectBox((v) => !v);
                        setShowInfoBox(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                    >
                      <XCircle className="h-4 w-4" />
                      Reject Claim
                    </button>
                  </div>

                  {showInfoBox && (
                    <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                      <input
                        type="text"
                        value={infoPrompt}
                        onChange={(e) => setInfoPrompt(e.target.value)}
                        placeholder="Ask claimant for specific proof or serial number..."
                        className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleReviewAction('INFO_REQUESTED')}
                        className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Send Info Request
                      </button>
                    </div>
                  )}

                  {showRejectBox && (
                    <div className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Mandatory rejection reason (min 5 characters)..."
                        className="flex-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleReviewAction('REJECT')}
                        className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Private Message Thread */}
              <div className="border-t border-slate-100 pt-4">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Private Claim Thread
                </h3>
                <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3">
                  {messages.length === 0 ? (
                    <p className="text-xs text-slate-500">No messages yet.</p>
                  ) : (
                    messages.map((m) => {
                      const isAdm = ['ADMIN', 'SYSTEM_OWNER'].includes(
                        m.senderRoleCode
                      );
                      return (
                        <div
                          key={m.id}
                          className={`rounded-lg p-2.5 text-xs ${
                            isAdm
                              ? 'bg-slate-900 text-white ml-8'
                              : 'bg-white border border-slate-200 text-slate-900 mr-8'
                          }`}
                        >
                          <div className="mb-0.5 flex justify-between text-[10px] opacity-75">
                            <span className="font-bold">{m.senderName}</span>
                            <span>{new Date(m.sentAt).toLocaleString()}</span>
                          </div>
                          <div>{m.messageBody}</div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form onSubmit={handleSendMessage} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder="Send private message to claimant..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!msgText.trim()}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
