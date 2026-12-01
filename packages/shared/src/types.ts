import type {
  ClaimStatus,
  CustodyStatus,
  InterfaceTarget,
  RegistrationSource,
  ReportStatus,
  RoleCode,
  UserStatus,
} from './constants.js';

export interface AuthUser {
  id: string;
  institutionalId: string;
  fullName: string;
  email: string;
  phone: string | null;
  department: string | null;
  roleCode: RoleCode;
  roleName: string;
  interfaceTarget: InterfaceTarget;
  status: UserStatus;
  createdAt: string;
}

export interface CategoryDTO {
  id: number;
  name: string;
  isActive: boolean;
}

export interface CampusLocationDTO {
  id: number;
  name: string;
  buildingZone: string | null;
  isActive: boolean;
}

export interface StorageLocationDTO {
  id: number;
  code: string;
  description: string;
  isActive: boolean;
}

export interface ReminderConfigDTO {
  id: number;
  name: string;
  daysUnclaimed: number;
  isActive: boolean;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PublicItemDTO {
  id: string;
  physicalItemId: string | null;
  foundReportId: string | null;
  foundReportRef: string | null;
  registrationSource: RegistrationSource;
  itemName: string;
  categoryId: number;
  categoryName: string;
  publicDescription: string;
  publicPhotoUrl: string | null;
  foundLocationId: number | null;
  foundLocationName: string | null;
  custodyStatus: CustodyStatus;
  isPublicListed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicLostReportDTO {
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
  createdAt: string;
  isOwner?: boolean;
}

export interface DuplicateMatchDTO {
  id: string;
  reportRef: string;
  itemName: string;
  categoryName: string;
  locationName: string;
  eventAt: string;
  similarityScore: number;
  status: string;
}

export interface PrivateClueDTO {
  id: string;
  itemId: string;
  clueLabel: string;
  clueDetail: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
}

export interface CustodyHistoryEntryDTO {
  id: number;
  itemId: string;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  storageLocationId: number | null;
  storageLocationCode: string | null;
  actorUserId: string;
  actorName: string;
  relatedClaimId: string | null;
  notes: string | null;
  recordedAt: string;
}

export interface EvidenceFileDTO {
  id: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  visibility: 'PUBLIC_SAFE' | 'PRIVATE_ADMIN';
  scanStatus: 'PENDING' | 'CLEAN' | 'QUARANTINED';
  signedUrl: string;
  uploadedAt: string;
}

export interface ClaimSummaryDTO {
  id: string;
  claimRef: string;
  itemId: string;
  itemName: string;
  physicalItemId: string | null;
  custodyStatus: CustodyStatus;
  claimantId: string;
  claimantName: string;
  claimantInstitutionalId: string;
  ownershipExplanation: string;
  privateCluesProvided: string;
  claimStatus: ClaimStatus;
  reviewedByAdminId: string | null;
  reviewedByAdminName: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  evidenceFiles?: EvidenceFileDTO[];
  collectionRecord?: CollectionRecordDTO | null;
}

export interface CollectionRecordDTO {
  id: string;
  receiptNumber: string;
  itemId: string;
  claimId: string;
  claimRef: string;
  physicalItemId: string | null;
  itemName: string;
  verifiedByAdminId: string;
  verifiedByAdminName: string;
  recipientUserId: string;
  recipientName: string;
  recipientInstitutionalId: string;
  recipientIdChecked: string;
  verificationOutcome: 'VERIFIED';
  handedOverAt: string;
  notes: string | null;
}

export interface PrivateMessageDTO {
  id: string;
  claimId: string;
  senderUserId: string;
  senderName: string;
  senderRoleCode: RoleCode;
  messageBody: string;
  isRead: boolean;
  sentAt: string;
}

export interface NotificationDTO {
  id: string;
  userId: string;
  title: string;
  body: string;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AdminActivityLogDTO {
  id: number;
  adminUserId: string;
  adminName: string;
  adminInstitutionalId: string;
  actionCode: string;
  targetTable: string;
  targetId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}
