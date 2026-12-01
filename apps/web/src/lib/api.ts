import type {
  AuthUser,
  AdminActivityLogDTO,
  CampusLocationDTO,
  CategoryDTO,
  ClaimStatus,
  CustodyHistoryEntryDTO,
  CustodyStatus,
  DuplicateMatchDTO,
  NotificationDTO,
  PrivateClueDTO,
  PublicItemDTO,
  PublicLostReportDTO,
  RegistrationSource,
  ReminderConfigDTO,
  ReportStatus,
  StorageLocationDTO,
} from '@biet/shared';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json')
    ? await res.json()
    : await res.text();

  if (!res.ok) {
    const msg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed with status ${res.status}`;
    const details =
      typeof data === 'object' && data && 'details' in data
        ? (data as { details: unknown }).details
        : undefined;
    throw new ApiError(res.status, msg, details);
  }

  return data as T;
}

export interface LoginResponse {
  user: AuthUser;
  redirectTo: string;
  token: string;
}

export interface LookupsResponse {
  categories: CategoryDTO[];
  campusLocations: CampusLocationDTO[];
  storageLocations: StorageLocationDTO[];
  reminderConfigs: ReminderConfigDTO[];
}

export interface StudentDashboardDTO {
  recentFoundItems: PublicItemDTO[];
  recentLostReports: PublicLostReportDTO[];
  myActiveLostReports: {
    id: string;
    reportRef: string;
    itemName: string;
    reportStatus: ReportStatus;
    createdAt: string;
  }[];
  myActiveFoundReports: {
    id: string;
    reportRef: string;
    itemName: string;
    custodyStatus: CustodyStatus;
    createdAt: string;
  }[];
  myPendingClaims: {
    id: string;
    claimRef: string;
    itemId: string;
    itemName: string;
    claimStatus: ClaimStatus;
    custodyStatus: CustodyStatus;
    createdAt: string;
  }[];
  unreadNotificationsCount: number;
  recentNotifications: {
    id: string;
    title: string;
    body: string;
    isRead: boolean;
    createdAt: string;
  }[];
}

export interface MyLostReportItem {
  id: string;
  reportRef: string;
  itemName: string;
  categoryId: number;
  categoryName: string;
  description: string;
  distinctiveDetails: string | null;
  lastSeenLocationId: number;
  lastSeenLocationName: string;
  lostAt: string;
  photoUrl: string | null;
  reportStatus: ReportStatus;
  duplicateOfReportId: string | null;
  createdAt: string;
}

export interface MyFoundReportItem {
  id: string;
  reportRef: string;
  itemName: string;
  categoryId: number;
  categoryName: string;
  description: string;
  foundLocationId: number;
  foundLocationName: string;
  foundAt: string;
  photoUrl: string | null;
  reportStatus: ReportStatus;
  itemId: string;
  physicalItemId: string | null;
  custodyStatus: CustodyStatus;
  receivedAt: string | null;
  isReceiptLocked: boolean;
  createdAt: string;
}

export interface ItemDetailResponse {
  item: PublicItemDTO & { foundAt: string | null; registrationSource: RegistrationSource };
  myExistingClaim: {
    id: string;
    claimRef: string;
    claimStatus: ClaimStatus;
    createdAt: string;
  } | null;
}

export interface AdminKpisResponse {
  awaitingDeposit: number;
  receivedByAdmin: number;
  readyForCollection: number;
  pendingClaims: number;
  verificationPending: number;
  returned: number;
  unclaimedEscalated: number;
  openLostReports: number;
  activeUsers: number;
  recentActivity: {
    id: number;
    actionCode: string;
    targetTable: string;
    targetId: string;
    adminName: string;
    createdAt: string;
  }[];
}

export interface AdminFoundReportRow {
  foundReportId: string;
  reportRef: string;
  itemId: string;
  physicalItemId: string | null;
  itemName: string;
  categoryId: number;
  categoryName: string;
  description: string;
  foundLocationName: string;
  foundAt: string;
  custodyStatus: CustodyStatus;
  reportStatus: ReportStatus;
  finderName: string;
  finderInstitutionalId: string;
  finderPhone: string | null;
  storageCode: string | null;
  receivedAt: string | null;
  createdAt: string;
}

export interface AdminInventoryRow {
  id: string;
  physicalItemId: string | null;
  foundReportId: string | null;
  foundReportRef: string | null;
  registrationSource: RegistrationSource;
  itemName: string;
  categoryId: number;
  categoryName: string;
  publicDescription: string;
  foundLocationName: string | null;
  storageLocationId: number | null;
  storageCode: string | null;
  storageDescription: string | null;
  custodyStatus: CustodyStatus;
  isPublicListed: boolean;
  receivedAt: string | null;
  privateClueCount: number;
  createdAt: string;
}

export interface AdminItemDetailResponse {
  item: {
    id: string;
    physicalItemId: string | null;
    foundReportId: string | null;
    foundReportRef: string | null;
    registrationSource: RegistrationSource;
    itemName: string;
    categoryName: string;
    publicDescription: string;
    publicPhotoUrl: string | null;
    foundLocationName: string | null;
    storageLocationId: number | null;
    storageCode: string | null;
    storageDescription: string | null;
    custodyStatus: CustodyStatus;
    isPublicListed: boolean;
    createdAt: string;
  };
  physicalReceipt: {
    id: string;
    received_at: string;
    received_by_name: string;
    depositor_name: string | null;
    depositor_contact: string | null;
    internal_notes: string | null;
  } | null;
  privateClues: PrivateClueDTO[];
  custodyHistory: CustodyHistoryEntryDTO[];
}

export const authApi = {
  login: (identifier: string, password: string) =>
    apiRequest<LoginResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),
  logout: () =>
    apiRequest<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),
  me: () => apiRequest<{ user: AuthUser; redirectTo: string }>('/api/v1/auth/me'),
  updateProfile: (payload: {
    fullName?: string;
    phone?: string | null;
    department?: string | null;
  }) =>
    apiRequest<{ user: AuthUser }>('/api/v1/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
};

export const lookupsApi = {
  getAll: (includeInactive = false) =>
    apiRequest<LookupsResponse>(
      `/api/v1/lookups${includeInactive ? '?includeInactive=true' : ''}`
    ),
};

export const uploadsApi = {
  uploadFile: (
    file: File,
    kind: 'PUBLIC_IMAGE' | 'CLAIM_EVIDENCE',
    entityType: 'LOST_REPORT' | 'FOUND_REPORT' | 'ITEM' | 'CLAIM'
  ) => {
    const fd = new FormData();
    fd.append('kind', kind);
    fd.append('entityType', entityType);
    fd.append('file', file);
    return apiRequest<{
      fileId: string;
      originalFilename: string;
      mimeType: string;
      sizeBytes: number;
      visibility: 'PUBLIC_SAFE' | 'PRIVATE_ADMIN';
      publicUrl: string | null;
    }>('/api/v1/uploads', {
      method: 'POST',
      body: fd,
    });
  },
};

export const reportsApi = {
  checkDuplicates: (payload: {
    type: 'LOST' | 'FOUND';
    itemName: string;
    categoryId: number;
    locationId: number;
    eventAt?: string;
  }) =>
    apiRequest<{ matches: DuplicateMatchDTO[] }>('/api/v1/reports/check-duplicates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createLost: (payload: {
    itemName: string;
    categoryId: number;
    description: string;
    distinctiveDetails?: string | null;
    lastSeenLocationId: number;
    lostAt: string;
    photoFileId?: string | null;
    duplicateOfReportId?: string | null;
  }) =>
    apiRequest<{ report: MyLostReportItem }>('/api/v1/reports/lost', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createFound: (payload: {
    itemName: string;
    categoryId: number;
    description: string;
    foundLocationId: number;
    foundAt: string;
    photoFileId?: string | null;
    duplicateOfReportId?: string | null;
  }) =>
    apiRequest<{
      foundReport: { id: string; reportRef: string; itemName: string };
      item: { id: string; custodyStatus: CustodyStatus };
      depositBanner: { reference: string; location: string; instruction: string };
    }>('/api/v1/reports/found', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  myActivity: () =>
    apiRequest<{
      lostReports: MyLostReportItem[];
      foundReports: MyFoundReportItem[];
    }>('/api/v1/reports/my'),
  updateLost: (
    id: string,
    payload: Partial<{
      itemName: string;
      categoryId: number;
      description: string;
      distinctiveDetails: string | null;
      lastSeenLocationId: number;
      lostAt: string;
    }>
  ) =>
    apiRequest<{ report: { id: string } }>(`/api/v1/reports/lost/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  withdrawLost: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/reports/lost/${id}/withdraw`, {
      method: 'POST',
    }),
  updateFound: (
    id: string,
    payload: Partial<{
      itemName: string;
      categoryId: number;
      description: string;
      foundLocationId: number;
      foundAt: string;
    }>
  ) =>
    apiRequest<{ ok: boolean }>(`/api/v1/reports/found/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  withdrawFound: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/reports/found/${id}/withdraw`, {
      method: 'POST',
    }),
};

export const itemsApi = {
  studentDashboard: () =>
    apiRequest<StudentDashboardDTO>('/api/v1/dashboard/student'),
  browse: (params: Record<string, string | undefined>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') sp.set(k, v);
    }
    return apiRequest<{
      foundItems: PublicItemDTO[];
      lostReports: PublicLostReportDTO[];
    }>(`/api/v1/browse?${sp.toString()}`);
  },
  getById: (id: string) => apiRequest<ItemDetailResponse>(`/api/v1/items/${id}`),
};

export const notificationsApi = {
  list: () =>
    apiRequest<{ notifications: NotificationDTO[] }>('/api/v1/notifications'),
  markRead: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/notifications/${id}/read`, {
      method: 'POST',
    }),
  markAllRead: () =>
    apiRequest<{ ok: boolean }>('/api/v1/notifications/read-all', {
      method: 'POST',
    }),
};

export const adminApi = {
  kpis: () => apiRequest<AdminKpisResponse>('/api/v1/admin/kpis'),
  foundReports: (custodyStatus?: string) =>
    apiRequest<{
      suggestedPhysicalId: string;
      foundReports: AdminFoundReportRow[];
    }>(
      `/api/v1/admin/found-reports${
        custodyStatus ? `?custodyStatus=${encodeURIComponent(custodyStatus)}` : ''
      }`
    ),
  confirmReceipt: (
    itemId: string,
    payload: {
      physicalItemId: string;
      storageLocationId: number;
      receivedAt?: string;
      depositorName?: string | null;
      depositorContact?: string | null;
      internalNotes?: string | null;
      privateClues?: { clueLabel: string; clueDetail: string }[];
    }
  ) =>
    apiRequest<{ itemId: string; physicalItemId: string; custodyStatus: CustodyStatus }>(
      `/api/v1/admin/items/${itemId}/confirm-receipt`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  cancelNotDeposited: (itemId: string, notes?: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/v1/admin/items/${itemId}/cancel-not-deposited`,
      { method: 'POST', body: JSON.stringify({ notes }) }
    ),
  inventory: (params: { q?: string; custodyStatus?: string; storageLocationId?: string }) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.custodyStatus) sp.set('custodyStatus', params.custodyStatus);
    if (params.storageLocationId) sp.set('storageLocationId', params.storageLocationId);
    return apiRequest<{ suggestedPhysicalId: string; items: AdminInventoryRow[] }>(
      `/api/v1/admin/items?${sp.toString()}`
    );
  },
  itemDetail: (itemId: string) =>
    apiRequest<AdminItemDetailResponse>(`/api/v1/admin/items/${itemId}/detail`),
  registerManualItem: (payload: {
    physicalItemId: string;
    itemName: string;
    categoryId: number;
    publicDescription: string;
    foundLocationId?: number | null;
    storageLocationId: number;
    publicPhotoFileId?: string | null;
    isPublicListed?: boolean;
    foundReportId?: string | null;
    depositorName?: string | null;
    depositorContact?: string | null;
    internalNotes?: string | null;
    privateClues?: { clueLabel: string; clueDetail: string }[];
  }) =>
    apiRequest<{
      item: { id: string; physicalItemId: string; custodyStatus: CustodyStatus };
    }>('/api/v1/admin/items/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  moveStorage: (itemId: string, storageLocationId: number, notes?: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/admin/items/${itemId}/storage`, {
      method: 'PATCH',
      body: JSON.stringify({ storageLocationId, notes }),
    }),
  addPrivateClue: (itemId: string, clueLabel: string, clueDetail: string) =>
    apiRequest<{ clue: PrivateClueDTO }>(`/api/v1/admin/items/${itemId}/clues`, {
      method: 'POST',
      body: JSON.stringify({ clueLabel, clueDetail }),
    }),
  linkFoundReport: (itemId: string, foundReportId: string, notes?: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/admin/items/${itemId}/link-found-report`, {
      method: 'POST',
      body: JSON.stringify({ foundReportId, notes }),
    }),
  claims: (claimStatus?: string) =>
    apiRequest<{ claims: AdminClaimRow[] }>(
      `/api/v1/admin/claims${claimStatus ? `?claimStatus=${encodeURIComponent(claimStatus)}` : ''}`
    ),
  claimDetail: (claimId: string) =>
    apiRequest<AdminClaimDetailResponse>(`/api/v1/admin/claims/${claimId}`),
  reviewClaim: (
    claimId: string,
    payload: {
      action: 'UNDER_REVIEW' | 'INFO_REQUESTED' | 'APPROVE_FOR_VERIFICATION' | 'REJECT';
      rejectionReason?: string | null;
      messageToClaimant?: string | null;
      readyStatus?: 'VERIFICATION_PENDING' | 'VERIFIED_READY';
    }
  ) =>
    apiRequest<{ claimId: string; claimStatus: ClaimStatus; custodyStatus: CustodyStatus }>(
      `/api/v1/admin/claims/${claimId}/review`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  returnsQueue: (q?: string) =>
    apiRequest<{
      readyForHandover: ReadyForHandoverRow[];
      completedReceipts: CompletedReceiptRow[];
    }>(`/api/v1/admin/returns/queue${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  confirmHandover: (payload: {
    claimId: string;
    recipientIdChecked: string;
    identityVerified: true;
    ownershipCluesVerified: true;
    notes?: string | null;
  }) =>
    apiRequest<{
      collectionRecordId: string;
      receiptNumber: string;
      handedOverAt: string;
      custodyStatus: CustodyStatus;
      claimStatus: ClaimStatus;
    }>('/api/v1/admin/returns/handover', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  users: (params?: { q?: string; roleCode?: string; status?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.roleCode) sp.set('roleCode', params.roleCode);
    if (params?.status) sp.set('status', params.status);
    return apiRequest<{ users: AuthUser[] }>(`/api/v1/admin/users?${sp.toString()}`);
  },
  updateUserStatus: (userId: string, status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED') =>
    apiRequest<{ ok: boolean }>(`/api/v1/admin/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  updateUserRole: (
    userId: string,
    roleCode: 'STUDENT' | 'TEACHING_STAFF' | 'NON_TEACHING_STAFF' | 'ADMIN'
  ) =>
    apiRequest<{ ok: boolean }>(`/api/v1/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ roleCode }),
    }),
  auditLogs: (actionCode?: string) =>
    apiRequest<{ logs: AdminActivityLogDTO[] }>(
      `/api/v1/admin/audit-logs${actionCode ? `?actionCode=${encodeURIComponent(actionCode)}` : ''}`
    ),
  escalations: () =>
    apiRequest<{
      escalatedItems: {
        id: string;
        physicalItemId: string | null;
        itemName: string;
        custodyStatus: CustodyStatus;
        storageCode: string | null;
        receivedAt: string | null;
        daysInCustody: number;
      }[];
      dispatches: {
        id: string;
        itemId: string;
        itemName: string;
        physicalItemId: string | null;
        reminderName: string;
        daysUnclaimed: number;
        dispatchedAt: string;
        notes: string | null;
      }[];
    }>('/api/v1/admin/escalations'),
  runEscalations: () =>
    apiRequest<{
      checkedThresholds: number;
      newlyEscalatedItems: number;
      dispatchesCreated: number;
    }>('/api/v1/admin/escalations/run', { method: 'POST' }),
  createCategory: (name: string) =>
    apiRequest<{ category: CategoryDTO }>('/api/v1/admin/settings/categories', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  updateCategory: (id: number, payload: { name?: string; isActive?: boolean }) =>
    apiRequest<{ ok: boolean }>(`/api/v1/admin/settings/categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createCampusLocation: (name: string, buildingZone?: string) =>
    apiRequest<{ campusLocation: CampusLocationDTO }>(
      '/api/v1/admin/settings/campus-locations',
      {
        method: 'POST',
        body: JSON.stringify({ name, buildingZone: buildingZone || null }),
      }
    ),
  updateCampusLocation: (
    id: number,
    payload: { name?: string; buildingZone?: string | null; isActive?: boolean }
  ) =>
    apiRequest<{ ok: boolean }>(`/api/v1/admin/settings/campus-locations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createStorageLocation: (code: string, description: string) =>
    apiRequest<{ storageLocation: StorageLocationDTO }>(
      '/api/v1/admin/settings/storage-locations',
      { method: 'POST', body: JSON.stringify({ code, description }) }
    ),
  updateStorageLocation: (
    id: number,
    payload: { code?: string; description?: string; isActive?: boolean }
  ) =>
    apiRequest<{ ok: boolean }>(`/api/v1/admin/settings/storage-locations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createReminderConfig: (name: string, daysUnclaimed: number) =>
    apiRequest<{ reminderConfig: ReminderConfigDTO }>(
      '/api/v1/admin/settings/reminders',
      { method: 'POST', body: JSON.stringify({ name, daysUnclaimed }) }
    ),
  updateReminderConfig: (
    id: number,
    payload: { name?: string; daysUnclaimed?: number; isActive?: boolean }
  ) =>
    apiRequest<{ ok: boolean }>(`/api/v1/admin/settings/reminders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
};

export interface ReadyForHandoverRow {
  claimId: string;
  claimRef: string;
  claimStatus: ClaimStatus;
  itemId: string;
  physicalItemId: string | null;
  itemName: string;
  custodyStatus: CustodyStatus;
  storageCode: string | null;
  claimantId: string;
  claimantName: string;
  claimantInstitutionalId: string;
  privateCluesProvided: string;
}

export interface CompletedReceiptRow {
  id: string;
  receiptNumber: string;
  claimId: string;
  claimRef: string;
  itemId: string;
  physicalItemId: string | null;
  itemName: string;
  recipientName: string;
  recipientInstitutionalId: string;
  recipientIdChecked: string;
  verifiedByAdminName: string;
  handedOverAt: string;
  notes: string | null;
}

export interface FullReceiptDTO extends CompletedReceiptRow {
  categoryName: string;
  foundReportRef: string | null;
  verificationOutcome: 'VERIFIED';
}

export const receiptsApi = {
  getByNumber: (receiptNumber: string) =>
    apiRequest<{ receipt: FullReceiptDTO }>(
      `/api/v1/receipts/${encodeURIComponent(receiptNumber)}`
    ),
};

export interface AdminClaimRow {
  id: string;
  claimRef: string;
  itemId: string;
  itemName: string;
  physicalItemId: string | null;
  custodyStatus: CustodyStatus;
  claimantId: string;
  claimantName: string;
  claimantInstitutionalId: string;
  claimantEmail: string;
  claimantPhone: string | null;
  ownershipExplanation: string;
  privateCluesProvided: string;
  claimStatus: ClaimStatus;
  reviewedByAdminId: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminClaimDetailResponse {
  claim: AdminClaimRow & {
    publicDescription: string;
    storageCode: string | null;
  };
  adminPrivateClues: {
    id: string;
    clueLabel: string;
    clueDetail: string;
    createdAt: string;
  }[];
  physicalInternalNotes: string | null;
  evidenceFiles: {
    id: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    visibility: 'PUBLIC_SAFE' | 'PRIVATE_ADMIN';
    scanStatus: 'PENDING' | 'CLEAN' | 'QUARANTINED';
    signedUrl: string;
    uploadedAt: string;
  }[];
}

export interface StudentClaimRow {
  id: string;
  claimRef: string;
  itemId: string;
  itemName: string;
  physicalItemId: string | null;
  custodyStatus: CustodyStatus;
  ownershipExplanation: string;
  privateCluesProvided: string;
  claimStatus: ClaimStatus;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  evidenceFiles: {
    id: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    signedUrl: string;
  }[];
  collectionRecord: {
    receiptNumber: string;
    handedOverAt: string;
    recipientIdChecked: string;
    verificationOutcome: 'VERIFIED';
  } | null;
}

export interface ClaimMessageItem {
  id: string;
  claimId: string;
  senderUserId: string;
  senderName: string;
  senderRoleCode: string;
  messageBody: string;
  isRead: boolean;
  sentAt: string;
}

export const claimsApi = {
  submit: (payload: {
    itemId: string;
    ownershipExplanation: string;
    privateCluesProvided: string;
    evidenceFileIds: string[];
  }) =>
    apiRequest<{
      claim: { id: string; claimRef: string; claimStatus: ClaimStatus };
    }>('/api/v1/claims', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  myClaims: () => apiRequest<{ claims: StudentClaimRow[] }>('/api/v1/claims/my'),
  withdraw: (claimId: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/claims/${claimId}/withdraw`, {
      method: 'POST',
    }),
  messages: (claimId: string) =>
    apiRequest<{ messages: ClaimMessageItem[] }>(
      `/api/v1/claims/${claimId}/messages`
    ),
  sendMessage: (claimId: string, messageBody: string) =>
    apiRequest<{ message: ClaimMessageItem }>(
      `/api/v1/claims/${claimId}/messages`,
      { method: 'POST', body: JSON.stringify({ messageBody }) }
    ),
};
