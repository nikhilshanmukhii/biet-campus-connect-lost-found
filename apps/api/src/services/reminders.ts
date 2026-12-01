import type { AppDatabase } from '../db/client.js';
import { appendAdminAuditLog } from '../utils/audit.js';

export interface ReminderRunResult {
  checkedThresholds: number;
  newlyEscalatedItems: number;
  dispatchesCreated: number;
}

export async function runUnclaimedReminderJob(
  db: AppDatabase,
  actorUserId?: string,
  ipAddress?: string | null
): Promise<ReminderRunResult> {
  return db.withContext({ roleCode: 'SYSTEM_OWNER', userId: actorUserId ?? null }, async (tx) => {
    const configsRes = await tx.query<{
      id: number;
      name: string;
      days_unclaimed: number;
    }>(
      `SELECT id, name, days_unclaimed
       FROM reminder_configurations
       WHERE is_active = TRUE
       ORDER BY days_unclaimed ASC`
    );

    let effectiveActorId = actorUserId;
    if (!effectiveActorId) {
      const ownerRes = await tx.query<{ id: string }>(
        `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
         WHERE r.code IN ('SYSTEM_OWNER', 'ADMIN') AND u.status = 'ACTIVE'
         ORDER BY (r.code = 'SYSTEM_OWNER') DESC LIMIT 1`
      );
      effectiveActorId = ownerRes.rows[0]?.id;
    }

    if (!effectiveActorId) {
      return {
        checkedThresholds: configsRes.rows.length,
        newlyEscalatedItems: 0,
        dispatchesCreated: 0,
      };
    }

    const adminsRes = await tx.query<{ id: string }>(
      `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.code IN ('ADMIN', 'SYSTEM_OWNER') AND u.status = 'ACTIVE'`
    );

    let dispatchesCreated = 0;
    const escalatedItemIds = new Set<string>();

    for (const cfg of configsRes.rows) {
      const eligibleRes = await tx.query<{
        id: string;
        physical_item_id: string | null;
        item_name: string;
        custody_status: string;
      }>(
        `SELECT i.id, i.physical_item_id, i.item_name, i.custody_status
         FROM items i
         LEFT JOIN physical_receipts pr ON pr.item_id = i.id
         WHERE i.custody_status IN ('RECEIVED_BY_ADMIN', 'READY_FOR_COLLECTION', 'UNCLAIMED_ESCALATED')
           AND COALESCE(pr.received_at, i.created_at) <= NOW() - ($1::int * INTERVAL '1 day')
           AND NOT EXISTS (
             SELECT 1 FROM item_reminder_dispatches d
             WHERE d.item_id = i.id AND d.reminder_config_id = $2
           )`,
        [cfg.days_unclaimed, cfg.id]
      );

      for (const item of eligibleRes.rows) {
        await tx.query(
          `INSERT INTO item_reminder_dispatches (item_id, reminder_config_id, triggered_by, notes)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (item_id, reminder_config_id) DO NOTHING`,
          [
            item.id,
            cfg.id,
            effectiveActorId,
            `Threshold "${cfg.name}" (${cfg.days_unclaimed} days) triggered escalation notice. Never auto-disposed.`,
          ]
        );
        dispatchesCreated += 1;

        if (item.custody_status !== 'UNCLAIMED_ESCALATED') {
          await tx.query(
            `UPDATE items SET custody_status = 'UNCLAIMED_ESCALATED', updated_at = NOW() WHERE id = $1`,
            [item.id]
          );
          escalatedItemIds.add(item.id);
        }

        await tx.query(
          `INSERT INTO custody_history (
             item_id, event_type, from_status, to_status, actor_user_id, notes
           )
           VALUES ($1, 'UNCLAIMED_ESCALATED', $2, 'UNCLAIMED_ESCALATED', $3, $4)`,
          [
            item.id,
            item.custody_status,
            effectiveActorId,
            `Flagged by "${cfg.name}" (${cfg.days_unclaimed}+ days unclaimed). Held safely for manual admin review; zero auto-disposal.`,
          ]
        );

        for (const adm of adminsRes.rows) {
          await tx.query(
            `INSERT INTO notifications (user_id, title, body, related_entity_type, related_entity_id)
             VALUES ($1, $2, $3, 'ITEM', $4)`,
            [
              adm.id,
              `Unclaimed Escalation: ${item.physical_item_id ?? item.item_name}`,
              `"${item.item_name}" triggered "${cfg.name}" (${cfg.days_unclaimed}+ days unclaimed). Manual admin review required.`,
              item.id,
            ]
          );
        }
      }
    }

    if (dispatchesCreated > 0 || actorUserId) {
      await appendAdminAuditLog(tx, {
        adminUserId: effectiveActorId,
        actionCode: 'RUN_UNCLAIMED_REMINDER_JOB',
        targetTable: 'item_reminder_dispatches',
        targetId: 'BATCH_CHECK',
        afterState: {
          checkedThresholds: configsRes.rows.length,
          newlyEscalatedItems: escalatedItemIds.size,
          dispatchesCreated,
        },
        ipAddress: ipAddress ?? null,
      });
    }

    return {
      checkedThresholds: configsRes.rows.length,
      newlyEscalatedItems: escalatedItemIds.size,
      dispatchesCreated,
    };
  });
}
