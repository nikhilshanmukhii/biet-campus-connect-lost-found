import type { ClaimStatus, CustodyStatus, ReportStatus } from '@biet/shared';

const REPORT_BADGES: Record<ReportStatus, { label: string; classes: string }> = {
  OPEN: { label: 'Open', classes: 'bg-blue-50 text-blue-800 border-blue-200' },
  FLAGGED: { label: 'Flagged', classes: 'bg-amber-50 text-amber-800 border-amber-200' },
  MATCHED_LINKED: { label: 'Matched / Linked', classes: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  WITHDRAWN: { label: 'Withdrawn', classes: 'bg-slate-100 text-slate-700 border-slate-300' },
  CLOSED: { label: 'Closed', classes: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  ARCHIVED: { label: 'Archived', classes: 'bg-slate-100 text-slate-600 border-slate-300' },
};

const CUSTODY_BADGES: Record<CustodyStatus, { label: string; classes: string }> = {
  AWAITING_DEPOSIT: {
    label: 'Awaiting Physical Deposit',
    classes: 'bg-amber-50 text-amber-900 border-amber-300',
  },
  RECEIVED_BY_ADMIN: {
    label: 'In BIET Admin Custody',
    classes: 'bg-sky-50 text-sky-900 border-sky-300',
  },
  READY_FOR_COLLECTION: {
    label: 'Ready for In-Person Collection',
    classes: 'bg-indigo-50 text-indigo-900 border-indigo-300',
  },
  RETURNED: {
    label: 'Physically Returned',
    classes: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  },
  UNCLAIMED_ESCALATED: {
    label: 'Unclaimed Escalated',
    classes: 'bg-rose-50 text-rose-900 border-rose-300',
  },
  CANCELLED_NOT_DEPOSITED: {
    label: 'Cancelled (Not Deposited)',
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  ARCHIVED: {
    label: 'Archived',
    classes: 'bg-slate-100 text-slate-600 border-slate-300',
  },
};

const CLAIM_BADGES: Record<ClaimStatus, { label: string; classes: string }> = {
  CLAIM_SUBMITTED: { label: 'Claim Submitted', classes: 'bg-blue-50 text-blue-900 border-blue-200' },
  UNDER_REVIEW: { label: 'Under Review', classes: 'bg-purple-50 text-purple-900 border-purple-200' },
  INFO_REQUESTED: { label: 'Info Requested', classes: 'bg-amber-50 text-amber-900 border-amber-300' },
  VERIFICATION_PENDING: { label: 'In-Person Verification Pending', classes: 'bg-indigo-50 text-indigo-900 border-indigo-300' },
  VERIFIED_READY: { label: 'Verified Ready for Handover', classes: 'bg-teal-50 text-teal-900 border-teal-300' },
  COMPLETED_RETURNED: { label: 'Completed & Returned', classes: 'bg-emerald-50 text-emerald-900 border-emerald-300' },
  REJECTED: { label: 'Rejected', classes: 'bg-rose-50 text-rose-900 border-rose-200' },
  WITHDRAWN: { label: 'Withdrawn', classes: 'bg-slate-100 text-slate-700 border-slate-300' },
};

export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  const cfg = REPORT_BADGES[status] ?? {
    label: status,
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.classes}`}>
      {cfg.label}
    </span>
  );
}

export function CustodyStatusBadge({ status }: { status: CustodyStatus }) {
  const cfg = CUSTODY_BADGES[status] ?? {
    label: status,
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.classes}`}>
      {cfg.label}
    </span>
  );
}

export function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  const cfg = CLAIM_BADGES[status] ?? {
    label: status,
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.classes}`}>
      {cfg.label}
    </span>
  );
}
