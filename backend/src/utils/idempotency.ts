import { and, eq } from 'drizzle-orm';
import { idempotencyKeys } from '../database/schema.js';
import type { AppDb } from '../providers/interfaces.js';

export async function findIdempotentResponse(
  tx: AppDb,
  organizationId: string,
  scope: string,
  key: string,
): Promise<{ status: number; body: unknown } | null> {
  const rows = await tx
    .select()
    .from(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.organizationId, organizationId),
        eq(idempotencyKeys.scope, scope),
        eq(idempotencyKeys.idempotencyKey, key),
      ),
    )
    .limit(1);

  if (rows.length === 0) return null;
  return {
    status: rows[0].responseStatus,
    body: rows[0].responseBody,
  };
}

export async function saveIdempotentResponse(
  tx: AppDb,
  organizationId: string,
  scope: string,
  key: string,
  status: number,
  body: unknown,
): Promise<void> {
  await tx
    .insert(idempotencyKeys)
    .values({
      organizationId,
      scope,
      idempotencyKey: key,
      responseStatus: status,
      responseBody: body as Record<string, unknown>,
    })
    .onConflictDoNothing();
}

