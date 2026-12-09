import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { logger } from '../config/logger.js';
import { users } from './schema.js';
import type { DatabaseProvider } from '../providers/interfaces.js';

export const SUPER_ADMIN_EMAIL = 'admin21@ledgeflow.in';
const DEFAULT_SUPER_ADMIN_SECRET = 'ledgerflow@2026%#';

export async function ensureSuperAdminSeeded(dbProvider: DatabaseProvider): Promise<void> {
  const email = (process.env.SUPER_ADMIN_EMAIL || SUPER_ADMIN_EMAIL).trim().toLowerCase();
  const rawPassword = process.env.SUPER_ADMIN_PASSWORD || DEFAULT_SUPER_ADMIN_SECRET;
  const hash = await bcrypt.hash(rawPassword, 10);

  await dbProvider.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!existing) {
      await tx.insert(users).values({
        email,
        fullName: 'Platform Super Admin',
        emailVerified: true,
        isActive: true,
        platformRole: 'SUPER_ADMIN',
        passwordHash: hash,
        mustChangePassword: false,
      });
      logger.info({ email }, 'Seeded Platform Super Admin account');
      return;
    }

    const passwordMatches = existing.passwordHash
      ? await bcrypt.compare(rawPassword, existing.passwordHash)
      : false;

    await tx
      .update(users)
      .set({
        platformRole: 'SUPER_ADMIN',
        emailVerified: true,
        isActive: true,
        mustChangePassword: false,
        ...(passwordMatches ? {} : { passwordHash: hash }),
        updatedAt: new Date(),
      })
      .where(eq(users.id, existing.id));
  });
}
