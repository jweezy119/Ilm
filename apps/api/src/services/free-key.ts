import type { LicenseInfo } from '@ilm/shared';
import { prisma } from './passage';
import { mintLicense } from './licenses';

export type FreeKeyResult =
  | { allowed: true; rawKey: string; license: LicenseInfo }
  | { allowed: false };

/**
 * Mint a self-serve free developer key under a global per-UTC-day cap.
 *
 * The counter increment and the license insert happen in one transaction. The
 * counter row is created with INSERT ... ON CONFLICT DO NOTHING (not Prisma
 * upsert, whose race raises P2002 and aborts the transaction), then the
 * increment is conditional on count < cap. Concurrent requests therefore
 * cannot both take the last slot, and a failed mint rolls the slot back.
 */
export async function reserveFreeKeySlot(cap: number): Promise<FreeKeyResult> {
  const day = new Date().toISOString().slice(0, 10);
  const mintedBox: { value: { rawKey: string; license: LicenseInfo } | null } = { value: null };

  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        INSERT INTO free_key_counter (id, count, updated_at)
        VALUES (${day}, 0, now())
        ON CONFLICT (id) DO NOTHING
      `;

      const counter = await tx.freeKeyCounter.findUnique({
        where: { id: day },
        select: { count: true },
      });
      if (!counter || counter.count >= cap) throw new Error('FREE_KEY_CAP');

      const updated = await tx.freeKeyCounter.updateMany({
        where: { id: day, count: { lt: cap } },
        data: { count: { increment: 1 } },
      });
      if (updated.count !== 1) throw new Error('FREE_KEY_CAP');

      mintedBox.value = await mintLicense(
        {
          tier: 'developer',
          rateLimitPerMin: 600,
          dailyQuota: 0,
          monthlyQuota: 500,
          isFree: true,
        },
        tx
      );
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'FREE_KEY_CAP') return { allowed: false };
    throw error;
  }

  const minted = mintedBox.value;
  if (!minted) throw new Error('FREE_KEY_MINT_FAILED');
  return { allowed: true, rawKey: minted.rawKey, license: minted.license };
}
