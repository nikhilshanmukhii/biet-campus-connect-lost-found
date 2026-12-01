import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  createFoundReportSchema,
  type CampusLocationDTO,
  type CategoryDTO,
  type DuplicateMatchDTO,
} from '@biet/shared';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Upload,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiError, lookupsApi, reportsApi, uploadsApi } from '../../lib/api';

export function ReportFoundPage() {
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [locations, setLocations] = useState<CampusLocationDTO[]>([]);

  const [itemName, setItemName] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [foundLocationId, setFoundLocationId] = useState<string>('');
  const [foundAt, setFoundAt] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [description, setDescription] = useState('');
  const [photoFileId, setPhotoFileId] = useState<string | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [duplicates, setDuplicates] = useState<DuplicateMatchDTO[]>([]);
  const [linkedDuplicateId, setLinkedDuplicateId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    reportRef: string;
    location: string;
    instruction: string;
  } | null>(null);

  useEffect(() => {
    lookupsApi.getAll().then((res) => {
      setCategories(res.categories);
      setLocations(res.campusLocations);
      if (res.categories[0]) setCategoryId(String(res.categories[0].id));
      if (res.campusLocations[0])
        setFoundLocationId(String(res.campusLocations[0].id));
    });
  }, []);

  const checkForDuplicates = async () => {
    if (itemName.trim().length < 3 || !categoryId || !foundLocationId) return;
    try {
      const res = await reportsApi.checkDuplicates({
        type: 'FOUND',
        itemName: itemName.trim(),
        categoryId: Number(categoryId),
        locationId: Number(foundLocationId),
      });
      setDuplicates(res.matches);
    } catch {
      // Non-blocking
    }
  };

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const uploaded = await uploadsApi.uploadFile(
        file,
        'PUBLIC_IMAGE',
        'FOUND_REPORT'
      );
      setPhotoFileId(uploaded.fileId);
      setPhotoPreviewUrl(uploaded.publicUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Photo upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = createFoundReportSchema.safeParse({
      itemName,
      categoryId: Number(categoryId),
      description,
      foundLocationId: Number(foundLocationId),
      foundAt: new Date(foundAt).toISOString(),
      photoFileId,
      duplicateOfReportId: linkedDuplicateId,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check your input');
      return;
    }

    setSubmitting(true);
    try {
      const res = await reportsApi.createFound(parsed.data);
      setResult({
        reportRef: res.foundReport.reportRef,
        location: res.depositBanner.location,
        instruction: res.depositBanner.instruction,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <Building2 className="mt-0.5 h-7 w-7 shrink-0 text-amber-800" />
            <div>
              <span className="inline-block rounded-full bg-amber-200 px-2.5 py-0.5 text-xs font-bold uppercase text-amber-950">
                Action Required · Status: AWAITING_DEPOSIT
              </span>
              <h1 className="mt-2 text-xl font-bold text-slate-900">
                Deposit Item at BIET Administrative Office
              </h1>
              <p className="mt-1 text-sm font-semibold text-amber-950">
                {result.location}
              </p>
              <p className="mt-2 text-sm text-amber-900">{result.instruction}</p>
              <div className="mt-3 inline-block rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-mono font-bold text-slate-900">
                Found Report Reference: {result.reportRef}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 text-emerald-700 font-semibold">
            <CheckCircle2 className="h-5 w-5" />
            <span>Online found report recorded successfully</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              to="/my-activity"
              className="rounded-lg bg-[#0f2744] px-4 py-2 text-sm font-semibold text-white hover:bg-[#163a66]"
            >
              Track Deposit Status in My Activity
            </Link>
            <Link
              to="/dashboard"
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Report a Found Item</h1>
        <p className="mt-1 text-sm text-slate-600">
          Log an item you found on BIET campus. Avoid revealing secret identifying marks
          in the public description so the true owner can verify ownership.
        </p>
      </div>

      {/* Prominent BIET Admin Office Deposit Policy Banner */}
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <div className="flex items-start gap-3">
          <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" />
          <div>
            <div className="font-bold">
              Physical Handover Policy — BIET Administrative Office
            </div>
            <p className="mt-0.5 text-xs text-amber-900">
              All online found reports start in{' '}
              <strong>AWAITING_DEPOSIT</strong> custody status. Please submit the
              physical item at the{' '}
              <strong>BIET Admin Office Lost &amp; Found Desk</strong> so an
              authorised administrator can confirm receipt and secure storage.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
        >
          {error}
        </div>
      )}

      {duplicates.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
            <AlertTriangle className="h-4 w-4" />
            <span>Similar Found Reports Already Exist</span>
          </div>
          <ul className="mt-2 space-y-2">
            {duplicates.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">{m.itemName}</span>{' '}
                  <span className="text-slate-500">
                    ({m.reportRef} · {m.locationName})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setLinkedDuplicateId((prev) => (prev === m.id ? null : m.id))
                  }
                  className={`rounded px-2.5 py-1 font-semibold ${
                    linkedDuplicateId === m.id
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {linkedDuplicateId === m.id ? 'Linked ✓' : 'Link Related'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor="found-item-name"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Item Name *
            </label>
            <input
              id="found-item-name"
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              onBlur={checkForDuplicates}
              placeholder="e.g. Black Leather Wallet / Blue Water Bottle"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div>
            <label
              htmlFor="found-category"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Category *
            </label>
            <select
              id="found-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              onBlur={checkForDuplicates}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="found-location"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Campus Location Found *
            </label>
            <select
              id="found-location"
              value={foundLocationId}
              onChange={(e) => setFoundLocationId(e.target.value)}
              onBlur={checkForDuplicates}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="found-at"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Date &amp; Time Found *
            </label>
            <input
              id="found-at"
              type="datetime-local"
              value={foundAt}
              onChange={(e) => setFoundAt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="found-description"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              General Public Description *
            </label>
            <textarea
              id="found-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe general appearance only (leave unique serial numbers/contents for the BIET Admin Desk to record privately)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Optional Public Photo (.jpg, .png, .webp · max 5MB)
            </label>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                <Upload className="h-4 w-4" />
                <span>{uploading ? 'Validating & uploading...' : 'Choose Image'}</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp"
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
              </label>
              {photoPreviewUrl && (
                <img
                  src={photoPreviewUrl}
                  alt="Found item preview"
                  className="h-14 w-14 rounded-lg border border-slate-200 object-cover"
                />
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={checkForDuplicates}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Check Duplicates
          </button>
          <button
            type="submit"
            disabled={submitting || uploading}
            className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
          >
            {submitting ? 'Submitting...' : 'Submit Found Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
