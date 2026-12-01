import { useEffect, useState, type FormEvent } from 'react';
import {
  CUSTODY_STATUSES,
  type CampusLocationDTO,
  type CategoryDTO,
  type PublicItemDTO,
  type PublicLostReportDTO,
} from '@biet/shared';
import { MapPin, Package, Search, Tag } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CustodyStatusBadge,
  ReportStatusBadge,
} from '../../components/StatusBadges';
import { itemsApi, lookupsApi } from '../../lib/api';

export function BrowseItemsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [locations, setLocations] = useState<CampusLocationDTO[]>([]);

  const [q, setQ] = useState(searchParams.get('q') ?? '');
  const [type, setType] = useState<'ALL' | 'FOUND' | 'LOST'>(
    (searchParams.get('type') as 'ALL' | 'FOUND' | 'LOST') || 'ALL'
  );
  const [categoryId, setCategoryId] = useState(searchParams.get('categoryId') ?? '');
  const [locationId, setLocationId] = useState(searchParams.get('locationId') ?? '');
  const [custodyStatus, setCustodyStatus] = useState(
    searchParams.get('custodyStatus') ?? ''
  );
  const [fromDate, setFromDate] = useState(searchParams.get('fromDate') ?? '');
  const [toDate, setToDate] = useState(searchParams.get('toDate') ?? '');
  const [sort, setSort] = useState<'newest' | 'relevance'>('newest');

  const [foundItems, setFoundItems] = useState<PublicItemDTO[]>([]);
  const [lostReports, setLostReports] = useState<PublicLostReportDTO[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    lookupsApi.getAll().then((res) => {
      setCategories(res.categories);
      setLocations(res.campusLocations);
    });
  }, []);

  const fetchResults = async () => {
    setLoading(true);
    try {
      const res = await itemsApi.browse({
        q: q || undefined,
        type,
        categoryId: categoryId || undefined,
        locationId: locationId || undefined,
        custodyStatus: custodyStatus || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        sort,
      });
      setFoundItems(res.foundItems);
      setLostReports(res.lostReports);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchResults();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, categoryId, locationId, custodyStatus, fromDate, toDate, sort]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (type !== 'ALL') next.set('type', type);
    setSearchParams(next);
    void fetchResults();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Browse Campus Lost &amp; Found Records
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Public-safe listings across BIET campus. Reporter contact details and
          private verification clues are hidden to protect ownership integrity.
        </p>
      </div>

      {/* Filters Bar */}
      <form
        onSubmit={handleSearch}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search item name or description (e.g. Casio calculator, bottle, ID card)..."
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#0f2744] px-5 py-2 text-sm font-semibold text-white hover:bg-[#163a66]"
          >
            Search
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <select
            aria-label="Filter by report type"
            value={type}
            onChange={(e) => setType(e.target.value as 'ALL' | 'FOUND' | 'LOST')}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
          >
            <option value="ALL">All Found &amp; Lost</option>
            <option value="FOUND">Found Items Only</option>
            <option value="LOST">Lost Reports Only</option>
          </select>

          <select
            aria-label="Filter by category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by campus location"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
          >
            <option value="">All Locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by custody status"
            value={custodyStatus}
            onChange={(e) => setCustodyStatus(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
          >
            <option value="">All Custody Statuses</option>
            {CUSTODY_STATUSES.filter(
              (s) => s !== 'CANCELLED_NOT_DEPOSITED' && s !== 'ARCHIVED'
            ).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <input
            aria-label="From date"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
          />

          <select
            aria-label="Sort order"
            value={sort}
            onChange={(e) => setSort(e.target.value as 'newest' | 'relevance')}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium"
          >
            <option value="newest">Sort: Newest First</option>
            <option value="relevance">Sort: Relevance</option>
          </select>
        </div>
      </form>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-44 animate-pulse rounded-xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {(type === 'ALL' || type === 'FOUND') && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-slate-900">
                Found Items ({foundItems.length})
              </h2>
              {foundItems.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                  No matching found items.
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {foundItems.map((item) => (
                    <Link
                      key={item.id}
                      to={`/items/${item.id}`}
                      className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300 hover:shadow"
                    >
                      <div>
                        {item.publicPhotoUrl ? (
                          <img
                            src={item.publicPhotoUrl}
                            alt={item.itemName}
                            className="mb-3 h-36 w-full rounded-xl object-cover"
                          />
                        ) : (
                          <div className="mb-3 flex h-24 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                            <Package className="h-8 w-8" />
                          </div>
                        )}
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-700">
                            {item.itemName}
                          </h3>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                          {item.publicDescription}
                        </p>
                      </div>
                      <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <Tag className="h-3.5 w-3.5" />
                          <span>{item.categoryName}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <MapPin className="h-3.5 w-3.5" />
                          <span>{item.foundLocationName ?? 'BIET Campus'}</span>
                        </div>
                        <div className="pt-1">
                          <CustodyStatusBadge status={item.custodyStatus} />
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          )}

          {(type === 'ALL' || type === 'LOST') && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-slate-900">
                Lost Reports ({lostReports.length})
              </h2>
              {lostReports.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                  No matching lost reports.
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {lostReports.map((rep) => (
                    <div
                      key={rep.id}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                    >
                      <div>
                        <div className="text-xs font-mono text-slate-500">
                          {rep.reportRef}
                        </div>
                        <h3 className="mt-1 text-base font-bold text-slate-900">
                          {rep.itemName}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                          {rep.description}
                        </p>
                      </div>
                      <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <Tag className="h-3.5 w-3.5" />
                          <span>{rep.categoryName}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <MapPin className="h-3.5 w-3.5" />
                          <span>Last seen: {rep.lastSeenLocationName}</span>
                        </div>
                        <div className="pt-1">
                          <ReportStatusBadge status={rep.reportStatus} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
