import { useEffect, useState, type FormEvent } from 'react';
import type {
  CampusLocationDTO,
  CategoryDTO,
  ReminderConfigDTO,
  StorageLocationDTO,
} from '@biet/shared';
import { Plus } from 'lucide-react';
import { adminApi, ApiError, lookupsApi } from '../../lib/api';

export function AdminSettingsPage() {
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [campusLocations, setCampusLocations] = useState<CampusLocationDTO[]>([]);
  const [storageLocations, setStorageLocations] = useState<StorageLocationDTO[]>([]);
  const [reminders, setReminders] = useState<ReminderConfigDTO[]>([]);

  const [newCat, setNewCat] = useState('');
  const [newLocName, setNewLocName] = useState('');
  const [newLocZone, setNewLocZone] = useState('');
  const [newStorageCode, setNewStorageCode] = useState('');
  const [newStorageDesc, setNewStorageDesc] = useState('');
  const [newRemName, setNewRemName] = useState('');
  const [newRemDays, setNewRemDays] = useState('14');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await lookupsApi.getAll(true);
      setCategories(res.categories);
      setCampusLocations(res.campusLocations);
      setStorageLocations(res.storageLocations);
      setReminders(res.reminderConfigs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const addCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!newCat.trim()) return;
    setError(null);
    try {
      await adminApi.createCategory(newCat.trim());
      setNewCat('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add category');
    }
  };

  const addCampusLocation = async (e: FormEvent) => {
    e.preventDefault();
    if (!newLocName.trim()) return;
    setError(null);
    try {
      await adminApi.createCampusLocation(newLocName.trim(), newLocZone.trim());
      setNewLocName('');
      setNewLocZone('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add location');
    }
  };

  const addStorageLocation = async (e: FormEvent) => {
    e.preventDefault();
    if (!newStorageCode.trim() || !newStorageDesc.trim()) return;
    setError(null);
    try {
      await adminApi.createStorageLocation(
        newStorageCode.trim(),
        newStorageDesc.trim()
      );
      setNewStorageCode('');
      setNewStorageDesc('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add storage bin');
    }
  };

  const addReminder = async (e: FormEvent) => {
    e.preventDefault();
    if (!newRemName.trim()) return;
    setError(null);
    try {
      await adminApi.createReminderConfig(newRemName.trim(), Number(newRemDays));
      setNewRemName('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add reminder');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Database-Driven BIET Campus Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Configure categories, campus locations, Admin Office storage bins, and
          unclaimed-item reminder thresholds.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Categories */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900">Item Categories</h2>
          <form onSubmit={addCategory} className="flex gap-2">
            <input
              type="text"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              placeholder="New category name..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </form>
          <ul className="divide-y divide-slate-100 text-sm">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center justify-between py-2">
                <span className={c.isActive ? 'text-slate-900' : 'text-slate-400 line-through'}>
                  {c.name}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await adminApi.updateCategory(c.id, { isActive: !c.isActive });
                    await load();
                  }}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  {c.isActive ? 'Disable' : 'Enable'}
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* Campus Locations */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900">Campus Locations</h2>
          <form onSubmit={addCampusLocation} className="grid gap-2 sm:grid-cols-5">
            <input
              type="text"
              value={newLocName}
              onChange={(e) => setNewLocName(e.target.value)}
              placeholder="Location name..."
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              type="text"
              value={newLocZone}
              onChange={(e) => setNewLocZone(e.target.value)}
              placeholder="Building / zone"
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </form>
          <ul className="divide-y divide-slate-100 text-sm">
            {campusLocations.map((l) => (
              <li key={l.id} className="flex items-center justify-between py-2">
                <span className={l.isActive ? 'text-slate-900' : 'text-slate-400 line-through'}>
                  {l.name}{' '}
                  {l.buildingZone ? (
                    <span className="text-xs text-slate-500">({l.buildingZone})</span>
                  ) : null}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await adminApi.updateCampusLocation(l.id, { isActive: !l.isActive });
                    await load();
                  }}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  {l.isActive ? 'Disable' : 'Enable'}
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* Storage Locations */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900">
            Admin Office Storage Bins
          </h2>
          <form onSubmit={addStorageLocation} className="grid gap-2 sm:grid-cols-5">
            <input
              type="text"
              value={newStorageCode}
              onChange={(e) => setNewStorageCode(e.target.value)}
              placeholder="Bin code"
              className="sm:col-span-1 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm"
            />
            <input
              type="text"
              value={newStorageDesc}
              onChange={(e) => setNewStorageDesc(e.target.value)}
              placeholder="Storage description..."
              className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </form>
          <ul className="divide-y divide-slate-100 text-sm">
            {storageLocations.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2">
                <span className={s.isActive ? 'text-slate-900' : 'text-slate-400 line-through'}>
                  <strong className="font-mono">{s.code}</strong> — {s.description}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await adminApi.updateStorageLocation(s.id, { isActive: !s.isActive });
                    await load();
                  }}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  {s.isActive ? 'Disable' : 'Enable'}
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* Reminder Configs */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900">
            Unclaimed-Item Reminder Thresholds
          </h2>
          <form onSubmit={addReminder} className="grid gap-2 sm:grid-cols-5">
            <input
              type="text"
              value={newRemName}
              onChange={(e) => setNewRemName(e.target.value)}
              placeholder="Reminder label..."
              className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              type="number"
              min={1}
              value={newRemDays}
              onChange={(e) => setNewRemDays(e.target.value)}
              placeholder="Days"
              className="sm:col-span-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </form>
          <ul className="divide-y divide-slate-100 text-sm">
            {reminders.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2">
                <span className={r.isActive ? 'text-slate-900' : 'text-slate-400 line-through'}>
                  <strong>{r.name}</strong> ({r.daysUnclaimed} days)
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await adminApi.updateReminderConfig(r.id, { isActive: !r.isActive });
                    await load();
                  }}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  {r.isActive ? 'Disable' : 'Enable'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
