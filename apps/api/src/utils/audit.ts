import net from 'node:net';
import type { Request } from 'express';
import type { DbExecutor } from '../db/client.js';

export function extractValidIp(req?: Request): string | null {
  if (!req) return null;
  const raw =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
      : undefined) ??
    req.ip ??
    req.socket?.remoteAddress ??
    '';

  if (!raw) return null;
  const normalized = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  return net.isIP(normalized) ? normalized : null;
}

export async function appendAdminAuditLog(
  tx: DbExecutor,
  params: {
    adminUserId: string;
    actionCode: string;
    targetTable: string;
    targetId: string;
    beforeState?: Record<string, unknown> | null;
    afterState?: Record<string, unknown> | null;
    ipAddress?: string | null;
  }
): Promise<void> {
  await tx.query(
    `INSERT INTO admin_activity_logs (
       admin_user_id, action_code, target_table, target_id,
       before_state, after_state, ip_address
     )
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::inet)`,
    [
      params.adminUserId,
      params.actionCode,
      params.targetTable,
      params.targetId,
      params.beforeState ? JSON.stringify(params.beforeState) : null,
      params.afterState ? JSON.stringify(params.afterState) : null,
      params.ipAddress ?? null,
    ]
  );
}
