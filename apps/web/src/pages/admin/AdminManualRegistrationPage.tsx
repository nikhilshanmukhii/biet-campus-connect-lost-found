import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  manualItemRegistrationSchema,
  type CampusLocationDTO,
  type CategoryDTO,
  type StorageLocationDTO,
} from '@biet/shared';
import { CheckCircle2, Plus, Trash2, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { adminApi, ApiError, lookupsApi, uploadsApi } from '../../lib/api';

export function AdminManualRegistrationPage() {
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [campusLocations, setCampusLocations] = useState<CampusLocationDTO[]>([]);
  const [storageLocations, setStorageLocations] = useState<StorageLocationDTO[]>([]);

  const [physicalItemId, setPhysicalItemId] = useState('');
  const [itemName, setItemName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [foundLocationId, setFoundLocationId] = useState('');
  const [storageLocationId, setStorageLocationId] = useState('');
  const [publicDescription, setPublicDescription] = useState('');
  const [isPublicListed, setIsPublicListed] = useState(true);
  const [depositorName, setDepositorName] = useState('');
  const [depositorContact, setDepositorContact] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [publicPhotoFileId, setPublicPhotoFileId] = useState<string | null>(null);
  const [clues, setClues] = useState([{ clueLabel: '', clueDetail: '' }]);

  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdItem, setCreatedItem] = useState<{
    id: string;
    physicalItemId: string;
  } | null>(null);

  useEffect(() => {
    Promise.all([lookupsApi.getAll(), adminApi.inventory({})]).then(
      ([look, inv]) => {
        setCategories(look.categories);
        setCampusLocations(look.campusLocations);
        setStorageLocations(look.storageLocations);
        setPhysicalItemId(inv.suggestedPhysicalId);
        if (look.categories[0]) setCategoryId(String(look.categories[0].id));
        if (look.campusLocations[0])
          setFoundLocationId(String(look.campusLocations[0].id));
        if (look.storageLocations[0])
          setStorageLocationId(String(look.storageLocations[0].id));
      }
    );
  }, []);

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const up = await uploadsApi.uploadFile(file, 'PUBLIC_IMAGE', 'ITEM');
      setPublicPhotoFileId(up.fileId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const validClues = clues.filter(
      (c) => c.clueLabel.trim().length >= 2 && c.clueDetail.trim().length >= 2
    );

    const parsed = manualItemRegistrationSchema.safeParse({
      physicalItemId,
      itemName,
      categoryId: Number(categoryId),
      publicDescription,
      foundLocationId: foundLocationId ? Number(foundLocationId) : null,
      storageLocationId: Number(storageLocationId),
      publicPhotoFileId,
      isPublicListed,
      depositorName: depositorName || null,
      depositorContact: depositorContact || null,
      internalNotes: internalNotes || null,
      privateClues: validClues,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid input');
      return;
    }

    setSubmitting(true);
    try {
      const res = await adminApi.registerManualItem(parsed.data);
      setCreatedItem({
        id: res.item.id,
        physicalItemId: res.item.physicalItemId,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (createdItem) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-emerald-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3 text-emerald-700">
          <CheckCircle2 className="h-8 w-8" />
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Manual Physical Item Registered
            </h1>
            <p className="text-sm text-slate-600">
              Physical Tag: <strong className="font-mono">{createdItem.physicalItemId}</strong> ·
              Status: <strong>RECEIVED_BY_ADMIN</strong>
            </p>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/admin/inventory"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Open Physical Inventory
          </Link>
          <button
            type="button"
            onClick={() => {
              setCreatedItem(null);
              setItemName('');
              setPublicDescription('');
            }}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold"
          >
            Register Another Item
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Manual Administrator Item Registration
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Directly intake a walk-in physical item without requiring an online found
          report (<code>ADMIN_MANUAL</code>).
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

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="grid gap-4 sm:grid-cols-2">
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

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Item Name *
            </label>
            <input
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="e.g. Silver Parker Fountain Pen"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Category *
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Campus Location Found
            </label>
            <select
              value={foundLocationId}
              onChange={(e) => setFoundLocationId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {campusLocations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Public-Safe Description *
            </label>
            <textarea
              rows={3}
              value={publicDescription}
              onChange={(e) => setPublicDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Walk-in Depositor Name
            </label>
            <input
              type="text"
              value={depositorName}
              onChange={(e) => setDepositorName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Depositor Contact (Private)
            </label>
            <input
              type="text"
              value={depositorContact}
              onChange={(e) => setDepositorContact(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Internal Admin Notes (Private)
            </label>
            <textarea
              rows={2}
              value={internalNotes}
              onChange={(e) => setInternalNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2 flex items-center justify-between">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isPublicListed}
                onChange={(e) => setIsPublicListed(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Publish on public browse board (public-safe fields only)
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
              <Upload className="h-4 w-4" />
              <span>{uploading ? 'Uploading...' : publicPhotoFileId ? 'Photo Ready ✓' : 'Attach Photo'}</span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                onChange={handlePhotoChange}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800">
              Private Ownership Clues (Hidden from Public)
            </span>
            <button
              type="button"
              onClick={() =>
                setClues((prev) => [...prev, { clueLabel: '', clueDetail: '' }])
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700"
            >
              <Plus className="h-3.5 w-3.5" /> Add Clue
            </button>
          </div>
          {clues.map((c, idx) => (
            <div key={idx} className="grid gap-2 sm:grid-cols-5">
              <input
                type="text"
                placeholder="Label"
                value={c.clueLabel}
                onChange={(e) =>
                  setClues((prev) =>
                    prev.map((x, i) =>
                      i === idx ? { ...x, clueLabel: e.target.value } : x
                    )
                  )
                }
                className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Hidden detail..."
                value={c.clueDetail}
                onChange={(e) =>
                  setClues((prev) =>
                    prev.map((x, i) =>
                      i === idx ? { ...x, clueDetail: e.target.value } : x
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

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || uploading}
            className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? 'Registering...' : 'Register Walk-In Physical Item'}
          </button>
        </div>
      </form>
    </div>
  );
}
