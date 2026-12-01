import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  createLostReportSchema,
  type CampusLocationDTO,
  type CategoryDTO,
  type DuplicateMatchDTO,
} from '@biet/shared';
import { AlertTriangle, CheckCircle2, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiError, lookupsApi, reportsApi, uploadsApi } from '../../lib/api';

export function ReportLostPage() {
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [locations, setLocations] = useState<CampusLocationDTO[]>([]);

  const [itemName, setItemName] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [lastSeenLocationId, setLastSeenLocationId] = useState<string>('');
  const [lostAt, setLostAt] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [description, setDescription] = useState('');
  const [distinctiveDetails, setDistinctiveDetails] = useState('');
  const [photoFileId, setPhotoFileId] = useState<string | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [duplicates, setDuplicates] = useState<DuplicateMatchDTO[]>([]);
  const [linkedDuplicateId, setLinkedDuplicateId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createdRef, setCreatedRef] = useState<string | null>(null);

  useEffect(() => {
    lookupsApi.getAll().then((res) => {
      setCategories(res.categories);
      setLocations(res.campusLocations);
      if (res.categories[0]) setCategoryId(String(res.categories[0].id));
      if (res.campusLocations[0])
        setLastSeenLocationId(String(res.campusLocations[0].id));
    });
  }, []);

  const checkForDuplicates = async () => {
    if (itemName.trim().length < 3 || !categoryId || !lastSeenLocationId) return;
    try {
      const res = await reportsApi.checkDuplicates({
        type: 'LOST',
        itemName: itemName.trim(),
        categoryId: Number(categoryId),
        locationId: Number(lastSeenLocationId),
      });
      setDuplicates(res.matches);
    } catch {
      // Non-blocking duplicate check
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
        'LOST_REPORT'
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

    const parsed = createLostReportSchema.safeParse({
      itemName,
      categoryId: Number(categoryId),
      description,
      distinctiveDetails: distinctiveDetails || null,
      lastSeenLocationId: Number(lastSeenLocationId),
      lostAt: new Date(lostAt).toISOString(),
      photoFileId,
      duplicateOfReportId: linkedDuplicateId,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check your input');
      return;
    }

    setSubmitting(true);
    try {
      const res = await reportsApi.createLost(parsed.data);
      setCreatedRef(res.report.reportRef);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (createdRef) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-emerald-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3 text-emerald-700">
          <CheckCircle2 className="h-8 w-8" />
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Lost Report Registered
            </h1>
            <p className="text-sm text-slate-600">
              Reference ID: <strong className="font-mono">{createdRef}</strong>
            </p>
          </div>
        </div>
        <p className="mt-4 text-sm text-slate-700">
          Your report is now active on BIET Campus Connect. Also check the public
          found items board regularly and submit a claim if a matching item is deposited.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/browse?type=FOUND"
            className="rounded-lg bg-[#0f2744] px-4 py-2 text-sm font-semibold text-white hover:bg-[#163a66]"
          >
            Browse Found Items
          </Link>
          <Link
            to="/my-activity"
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            View My Activity
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Report a Lost Item</h1>
        <p className="mt-1 text-sm text-slate-600">
          Describe what you misplaced on BIET campus. Your email and phone number
          will never appear on public listings.
        </p>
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
            <span>Potential Existing Lost Reports Found (Non-Blocking Warning)</span>
          </div>
          <p className="mt-1 text-xs text-amber-800">
            You can link to an existing similar report or continue submitting your own.
          </p>
          <ul className="mt-3 space-y-2">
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
                  {linkedDuplicateId === m.id ? 'Linked ✓' : 'Link as Related'}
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
              htmlFor="lost-item-name"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Item Name *
            </label>
            <input
              id="lost-item-name"
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              onBlur={checkForDuplicates}
              placeholder="e.g. Casio fx-991EX Scientific Calculator"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div>
            <label
              htmlFor="lost-category"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Category *
            </label>
            <select
              id="lost-category"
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
              htmlFor="lost-location"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Last Seen Campus Location *
            </label>
            <select
              id="lost-location"
              value={lastSeenLocationId}
              onChange={(e) => setLastSeenLocationId(e.target.value)}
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
              htmlFor="lost-at"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Approximate Date &amp; Time Lost *
            </label>
            <input
              id="lost-at"
              type="datetime-local"
              value={lostAt}
              onChange={(e) => setLostAt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="lost-description"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Public Description *
            </label>
            <textarea
              id="lost-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Color, brand, model, bag/case appearance (avoid posting sensitive serial numbers publicly)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="lost-distinctive"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Private Distinctive Details (Hidden from public browse)
            </label>
            <textarea
              id="lost-distinctive"
              rows={2}
              value={distinctiveDetails}
              onChange={(e) => setDistinctiveDetails(e.target.value)}
              placeholder="Serial number, inner sticker, engraved initials, lockscreen photo..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Optional Photo (.jpg, .png, .webp · max 5MB)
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
                  alt="Uploaded preview"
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
            Check Similar Reports
          </button>
          <button
            type="submit"
            disabled={submitting || uploading}
            className="rounded-lg bg-[#0f2744] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#163a66] disabled:opacity-60"
          >
            {submitting ? 'Submitting...' : 'Submit Lost Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
