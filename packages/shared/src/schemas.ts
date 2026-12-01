import { z } from 'zod';
import { CLAIM_STATUSES, CUSTODY_STATUSES, REPORT_STATUSES, USER_STATUSES } from './constants.js';

export const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(2, 'Enter your BIET Institutional ID or Email')
    .max(160),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const createLostReportSchema = z.object({
  itemName: z.string().trim().min(2, 'Item name is required').max(150),
  categoryId: z.coerce.number().int().positive('Select a category'),
  description: z.string().trim().min(10, 'Provide at least 10 characters describing the item').max(2000),
  distinctiveDetails: z.string().trim().max(1000).optional().nullable(),
  lastSeenLocationId: z.coerce.number().int().positive('Select last seen location'),
  lostAt: z.string().trim().min(1, 'Lost date and time is required'),
  photoFileId: z.string().uuid().optional().nullable(),
  duplicateOfReportId: z.string().uuid().optional().nullable(),
});
export type CreateLostReportInput = z.infer<typeof createLostReportSchema>;

export const updateLostReportSchema = z.object({
  itemName: z.string().trim().min(2).max(150).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  description: z.string().trim().min(10).max(2000).optional(),
  distinctiveDetails: z.string().trim().max(1000).optional().nullable(),
  lastSeenLocationId: z.coerce.number().int().positive().optional(),
  lostAt: z.string().trim().min(1).optional(),
  photoFileId: z.string().uuid().optional().nullable(),
});

export const createFoundReportSchema = z.object({
  itemName: z.string().trim().min(2, 'Item name is required').max(150),
  categoryId: z.coerce.number().int().positive('Select a category'),
  description: z.string().trim().min(10, 'Provide at least 10 characters describing the item').max(2000),
  foundLocationId: z.coerce.number().int().positive('Select found location'),
  foundAt: z.string().trim().min(1, 'Found date and time is required'),
  photoFileId: z.string().uuid().optional().nullable(),
  duplicateOfReportId: z.string().uuid().optional().nullable(),
});
export type CreateFoundReportInput = z.infer<typeof createFoundReportSchema>;

export const updateFoundReportSchema = z.object({
  itemName: z.string().trim().min(2).max(150).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  description: z.string().trim().min(10).max(2000).optional(),
  foundLocationId: z.coerce.number().int().positive().optional(),
  foundAt: z.string().trim().min(1).optional(),
  photoFileId: z.string().uuid().optional().nullable(),
});

export const duplicateCheckSchema = z.object({
  type: z.enum(['LOST', 'FOUND']),
  itemName: z.string().trim().min(2).max(150),
  categoryId: z.coerce.number().int().positive(),
  locationId: z.coerce.number().int().positive(),
  eventAt: z.string().trim().optional(),
});

export const browseQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  type: z.enum(['ALL', 'FOUND', 'LOST']).default('ALL'),
  categoryId: z.coerce.number().int().positive().optional(),
  locationId: z.coerce.number().int().positive().optional(),
  custodyStatus: z.enum(CUSTODY_STATUSES).optional(),
  reportStatus: z.enum(REPORT_STATUSES).optional(),
  fromDate: z.string().trim().optional(),
  toDate: z.string().trim().optional(),
  sort: z.enum(['newest', 'relevance']).default('newest'),
});

export const privateClueInputSchema = z.object({
  clueLabel: z.string().trim().min(2, 'Clue label is required').max(100),
  clueDetail: z.string().trim().min(2, 'Clue detail is required').max(1000),
});

export const confirmPhysicalReceiptSchema = z.object({
  physicalItemId: z.string().trim().min(3, 'Physical Item ID is required').max(32),
  storageLocationId: z.coerce.number().int().positive('Select a storage location'),
  receivedAt: z.string().trim().optional(),
  depositorName: z.string().trim().max(120).optional().nullable(),
  depositorContact: z.string().trim().max(80).optional().nullable(),
  internalNotes: z.string().trim().max(2000).optional().nullable(),
  privateClues: z.array(privateClueInputSchema).optional().default([]),
});

export const manualItemRegistrationSchema = z.object({
  physicalItemId: z.string().trim().min(3, 'Physical Item ID is required').max(32),
  itemName: z.string().trim().min(2, 'Item name is required').max(150),
  categoryId: z.coerce.number().int().positive('Select a category'),
  publicDescription: z.string().trim().min(10, 'Public description must be at least 10 characters').max(2000),
  foundLocationId: z.coerce.number().int().positive().optional().nullable(),
  storageLocationId: z.coerce.number().int().positive('Select a storage location'),
  publicPhotoFileId: z.string().uuid().optional().nullable(),
  isPublicListed: z.boolean().default(true),
  foundReportId: z.string().uuid().optional().nullable(),
  depositorName: z.string().trim().max(120).optional().nullable(),
  depositorContact: z.string().trim().max(80).optional().nullable(),
  internalNotes: z.string().trim().max(2000).optional().nullable(),
  privateClues: z.array(privateClueInputSchema).optional().default([]),
});

export const storageMoveSchema = z.object({
  storageLocationId: z.coerce.number().int().positive('Select target storage location'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const linkFoundReportSchema = z.object({
  foundReportId: z.string().uuid('Valid found report ID required'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const createClaimSchema = z.object({
  itemId: z.string().uuid('Valid item ID required'),
  ownershipExplanation: z
    .string()
    .trim()
    .min(15, 'Explain why you believe this item belongs to you (min 15 chars)')
    .max(3000),
  privateCluesProvided: z
    .string()
    .trim()
    .min(5, 'Provide hidden/private identifying details (min 5 chars)')
    .max(3000),
  evidenceFileIds: z.array(z.string().uuid()).max(5).optional().default([]),
});

export const reviewClaimSchema = z
  .object({
    action: z.enum([
      'UNDER_REVIEW',
      'INFO_REQUESTED',
      'APPROVE_FOR_VERIFICATION',
      'REJECT',
    ]),
    rejectionReason: z.string().trim().max(2000).optional().nullable(),
    messageToClaimant: z.string().trim().max(2000).optional().nullable(),
    readyStatus: z.enum(['VERIFICATION_PENDING', 'VERIFIED_READY']).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'REJECT' && (!data.rejectionReason || data.rejectionReason.trim().length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rejectionReason'],
        message: 'A mandatory rejection reason (min 5 characters) is required when rejecting a claim',
      });
    }
    if (data.action === 'INFO_REQUESTED' && (!data.messageToClaimant || data.messageToClaimant.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['messageToClaimant'],
        message: 'Provide a clear question or info request message for the claimant',
      });
    }
  });

export const sendMessageSchema = z.object({
  messageBody: z.string().trim().min(1, 'Message cannot be empty').max(3000),
});

export const confirmHandoverSchema = z.object({
  claimId: z.string().uuid('Valid claim ID required'),
  recipientIdChecked: z.string().trim().min(3, 'Enter verified Institutional ID / Govt ID').max(64),
  identityVerified: z.literal(true, {
    errorMap: () => ({ message: 'Identity check confirmation is required' }),
  }),
  ownershipCluesVerified: z.literal(true, {
    errorMap: () => ({ message: 'In-person ownership verification is required' }),
  }),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export const updateUserStatusSchema = z.object({
  status: z.enum(USER_STATUSES),
});

export const updateUserRoleSchema = z.object({
  roleCode: z.enum(['STUDENT', 'TEACHING_STAFF', 'NON_TEACHING_STAFF', 'ADMIN']),
});

export const categoryPayloadSchema = z.object({
  name: z.string().trim().min(2).max(80),
  isActive: z.boolean().optional(),
});

export const campusLocationPayloadSchema = z.object({
  name: z.string().trim().min(2).max(120),
  buildingZone: z.string().trim().max(80).optional().nullable(),
  isActive: z.boolean().optional(),
});

export const storageLocationPayloadSchema = z.object({
  code: z.string().trim().min(2).max(40),
  description: z.string().trim().min(2).max(160),
  isActive: z.boolean().optional(),
});

export const reminderConfigPayloadSchema = z.object({
  name: z.string().trim().min(2).max(80),
  daysUnclaimed: z.coerce.number().int().positive().max(3650),
  isActive: z.boolean().optional(),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(20).optional().nullable(),
  department: z.string().trim().max(100).optional().nullable(),
});

export const claimStatusEnumSchema = z.enum(CLAIM_STATUSES);
