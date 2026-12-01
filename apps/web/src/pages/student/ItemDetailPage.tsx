import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { createClaimSchema } from '@biet/shared';
import {
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  FileText,
  MapPin,
  ShieldCheck,
  Tag,
  Upload,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { ClaimStatusBadge, CustodyStatusBadge } from '../../components/StatusBadges';
import {
  ApiError,
  claimsApi,
  itemsApi,
  uploadsApi,
  type ItemDetailResponse,
} from '../../lib/api';

export function ItemDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<ItemDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [ownershipExplanation, setOwnershipExplanation] = useState('');
  const [privateCluesProvided, setPrivateCluesProvided] = useState('');
  const [uploadedEvidence, setUploadedEvidence] = useState<
    { id: string; filename: string }[]
  >([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const load = () => {
    if (!id) return;
    itemsApi
      .getById(id)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Item not found'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const handleEvidenceUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setClaimError(null);
    setUploading(true);
    try {
      const res = await uploadsApi.uploadFile(file, 'CLAIM_EVIDENCE', 'CLAIM');
      setUploadedEvidence((prev) => [
        ...prev,
        { id: res.fileId, filename: res.originalFilename },
      ]);
    } catch (err) {
      setClaimError(err instanceof ApiError ? err.message : 'Evidence upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleClaimSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setClaimError(null);

    const parsed = createClaimSchema.safeParse({
      itemId: id,
      ownershipExplanation,
      privateCluesProvided,
      evidenceFileIds: uploadedEvidence.map((ev) => ev.id),
    });

    if (!parsed.success) {
      setClaimError(parsed.error.issues[0]?.message ?? 'Invalid claim input');
      return;
    }

    setSubmitting(true);
    try {
      const res = await claimsApi.submit(parsed.data);
      setSubmittedRef(res.claim.claimRef);
      load();
    } catch (err) {
      setClaimError(err instanceof ApiError ? err.message : 'Failed to submit claim');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
        Loading item record...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {error ?? 'Item not found'}
      </div>
    );
  }

  const { item, myExistingClaim } = data;
  const canSubmitClaim =
    !myExistingClaim &&
    !submittedRef &&
    ['AWAITING_DEPOSIT', 'RECEIVED_BY_ADMIN', 'READY_FOR_COLLECTION', 'UNCLAIMED_ESCALATED'].includes(
      item.custodyStatus
    );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        to="/browse"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-blue-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Browse Items
      </Link>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-xs font-mono text-slate-500">
              {item.physicalItemId ?? item.foundReportRef ?? 'Pending Physical ID'}
            </div>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {item.itemName}
            </h1>
          </div>
          <CustodyStatusBadge status={item.custodyStatus} />
        </div>

        {item.publicPhotoUrl && (
          <img
            src={item.publicPhotoUrl}
            alt={item.itemName}
            className="max-h-72 w-full rounded-xl border border-slate-200 object-contain bg-slate-50"
          />
        )}

        <p className="text-sm leading-relaxed text-slate-700">
          {item.publicDescription}
        </p>

        <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-xs text-slate-700 sm:grid-cols-3">
          <div className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-slate-400" />
            <span>
              <strong>Category:</strong> {item.categoryName}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-slate-400" />
            <span>
              <strong>Found at:</strong> {item.foundLocationName ?? 'BIET Campus'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-400" />
            <span>
              <strong>Logged:</strong>{' '}
              {new Date(item.createdAt).toLocaleDateString()}
            </span>
          </div>
        </div>

        {item.custodyStatus === 'AWAITING_DEPOSIT' && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
            <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
            <div>
              <strong>Awaiting Physical Deposit:</strong> The finder has logged this
              item online and has been instructed to deposit it at the BIET
              Administrative Office. You can still register an early claim, but
              in-person verification happens only after physical deposit is confirmed.
            </div>
          </div>
        )}

        {submittedRef && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <div className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="h-5 w-5" />
              Claim Submitted ({submittedRef})
            </div>
            <p className="mt-1 text-xs">
              Track review progress, upload responses, and exchange private messages
              with BIET Admin in My Activity.
            </p>
          </div>
        )}

        {myExistingClaim && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-indigo-950">
                Your Ownership Claim:{' '}
                <span className="font-mono">{myExistingClaim.claimRef}</span>
              </div>
              <ClaimStatusBadge status={myExistingClaim.claimStatus} />
            </div>
            <Link
              to="/my-activity"
              className="mt-2 inline-block text-xs font-semibold text-indigo-700 hover:underline"
            >
              Open My Activity to view private messages &amp; status →
            </Link>
          </div>
        )}
      </div>

      {canSubmitClaim && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#0f2744]" />
            <h2 className="text-lg font-bold text-slate-900">
              Submit Ownership Claim
            </h2>
          </div>
          <p className="mb-4 text-xs text-slate-600">
            Your explanation, private ownership clues, and uploaded evidence are
            strictly confidential and visible only to BIET Lost &amp; Found
            Administrators.
          </p>

          {claimError && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {claimError}
            </div>
          )}

          <form onSubmit={handleClaimSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="claim-explanation"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Ownership Explanation *
              </label>
              <textarea
                id="claim-explanation"
                rows={3}
                value={ownershipExplanation}
                onChange={(e) => setOwnershipExplanation(e.target.value)}
                placeholder="Where and when did you lose this item? Describe how it matches yours..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>

            <div>
              <label
                htmlFor="claim-clues"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Private Identifying Clues (Only the real owner would know) *
              </label>
              <textarea
                id="claim-clues"
                rows={2}
                value={privateCluesProvided}
                onChange={(e) => setPrivateCluesProvided(e.target.value)}
                placeholder="Serial number, inner notes, specific sticker/scratch, contents inside bag/wallet..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Private Proof / Purchase Receipt (.jpg, .png, .webp, .pdf · max 5MB)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                  <Upload className="h-4 w-4" />
                  <span>{uploading ? 'Validating...' : 'Attach Private Evidence'}</span>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.pdf"
                    onChange={handleEvidenceUpload}
                    className="sr-only"
                  />
                </label>
                {uploadedEvidence.map((ev) => (
                  <span
                    key={ev.id}
                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    {ev.filename}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={submitting || uploading}
                className="rounded-lg bg-[#0f2744] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#163a66] disabled:opacity-60"
              >
                {submitting ? 'Submitting Claim...' : 'Submit Private Ownership Claim'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
