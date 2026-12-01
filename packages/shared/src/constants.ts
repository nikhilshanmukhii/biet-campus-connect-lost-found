export const ROLE_CODES = [
  'STUDENT',
  'TEACHING_STAFF',
  'NON_TEACHING_STAFF',
  'ADMIN',
  'SYSTEM_OWNER',
] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export const STUDENT_STAFF_ROLES: readonly RoleCode[] = [
  'STUDENT',
  'TEACHING_STAFF',
  'NON_TEACHING_STAFF',
];

export const ADMIN_ROLES: readonly RoleCode[] = ['ADMIN', 'SYSTEM_OWNER'];

export const INTERFACE_TARGETS = ['STUDENT_STAFF', 'ADMIN'] as const;
export type InterfaceTarget = (typeof INTERFACE_TARGETS)[number];

export const USER_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const REPORT_STATUSES = [
  'OPEN',
  'FLAGGED',
  'MATCHED_LINKED',
  'WITHDRAWN',
  'CLOSED',
  'ARCHIVED',
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const CUSTODY_STATUSES = [
  'AWAITING_DEPOSIT',
  'RECEIVED_BY_ADMIN',
  'READY_FOR_COLLECTION',
  'RETURNED',
  'UNCLAIMED_ESCALATED',
  'CANCELLED_NOT_DEPOSITED',
  'ARCHIVED',
] as const;
export type CustodyStatus = (typeof CUSTODY_STATUSES)[number];

export const CLAIM_STATUSES = [
  'CLAIM_SUBMITTED',
  'UNDER_REVIEW',
  'INFO_REQUESTED',
  'VERIFICATION_PENDING',
  'VERIFIED_READY',
  'COMPLETED_RETURNED',
  'REJECTED',
  'WITHDRAWN',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const REGISTRATION_SOURCES = [
  'ONLINE_FOUND_REPORT',
  'ADMIN_MANUAL',
] as const;
export type RegistrationSource = (typeof REGISTRATION_SOURCES)[number];

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const ALLOWED_EVIDENCE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export function getHomeRouteForRole(roleCode: RoleCode): string {
  return ADMIN_ROLES.includes(roleCode) ? '/admin/dashboard' : '/dashboard';
}

export function getInterfaceForRole(roleCode: RoleCode): InterfaceTarget {
  return ADMIN_ROLES.includes(roleCode) ? 'ADMIN' : 'STUDENT_STAFF';
}
