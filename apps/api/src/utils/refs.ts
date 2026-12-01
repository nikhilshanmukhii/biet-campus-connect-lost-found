import type { DbExecutor } from '../db/client.js';

export type RefPrefix = 'LST' | 'FND' | 'CLM' | 'RCPT' | 'PHY';

const TABLE_CONFIG: Record<
  RefPrefix,
  { table: string; column: string; formatPrefix: string }
> = {
  LST: { table: 'lost_reports', column: 'report_ref', formatPrefix: 'LST' },
  FND: { table: 'found_reports', column: 'report_ref', formatPrefix: 'FND' },
  CLM: { table: 'claims', column: 'claim_ref', formatPrefix: 'CLM' },
  RCPT: {
    table: 'collection_records',
    column: 'receipt_number',
    formatPrefix: 'RCPT',
  },
  PHY: {
    table: 'items',
    column: 'physical_item_id',
    formatPrefix: 'BIET-PHY',
  },
};

export async function generateNextRef(
  db: DbExecutor,
  prefix: RefPrefix
): Promise<string> {
  const year = new Date().getUTCFullYear();
  const cfg = TABLE_CONFIG[prefix];
  const likePattern = `${cfg.formatPrefix}-${year}-%`;
  const res = await db.query<{ ref: string }>(
    `SELECT ${cfg.column} AS ref
     FROM ${cfg.table}
     WHERE ${cfg.column} LIKE $1
     ORDER BY ${cfg.column} DESC
     LIMIT 1`,
    [likePattern]
  );

  let nextSeq = 1;
  const lastRef = res.rows[0]?.ref;
  if (lastRef) {
    const parts = lastRef.split('-');
    const lastNum = Number(parts[parts.length - 1]);
    if (Number.isFinite(lastNum) && lastNum >= 1) {
      nextSeq = lastNum + 1;
    }
  }

  return `${cfg.formatPrefix}-${year}-${String(nextSeq).padStart(5, '0')}`;
}
