import { eq } from 'drizzle-orm';
import { organizationSettings } from '../database/schema.js';
import type { AppDb } from '../providers/interfaces.js';
import { ConflictError } from './errors.js';

/**
 * Blocks creating, updating, or deleting financial transactions dated on or before
 * the organization's configured `period_lock_date`.
 */
export async function assertNotPeriodLocked(
  tx: AppDb,
  organizationId: string,
  transactionDate: string | Date,
): Promise<void> {
  const [settings] = await tx
    .select({ periodLockDate: organizationSettings.periodLockDate })
    .from(organizationSettings)
    .where(eq(organizationSettings.organizationId, organizationId))
    .limit(1);

  if (!settings?.periodLockDate) return;

  const txIso =
    typeof transactionDate === 'string'
      ? transactionDate.slice(0, 10)
      : transactionDate.toISOString().slice(0, 10);
  const lockIso = String(settings.periodLockDate).slice(0, 10);

  if (txIso <= lockIso) {
    throw new ConflictError(
      `Accounting period is locked through ${lockIso}. Transactions dated on or before this date cannot be modified.`,
    );
  }
}
