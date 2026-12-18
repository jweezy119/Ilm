import { beforeEach, describe, expect, it } from 'vitest';
import { reserveFreeKeySlot } from '../src/services/free-key';
import { prisma } from '../src/services/passage';

// Real-Postgres concurrency test for the global free-key cap. Run with:
//   DATABASE_URL=... INTEGRATION=1 npx vitest run apps/api/test/free-key.integration.test.ts
// Assumes a dedicated test database: it truncates free_key_counter.
const enabled = process.env.INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)('free key cap against Postgres', () => {
  beforeEach(async () => {
    await prisma.freeKeyCounter.deleteMany();
  });

  it('mints exactly 3 keys under 20 concurrent requests with cap 3', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => reserveFreeKeySlot(3))
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(results.filter((r) => !r.allowed)).toHaveLength(17);
  });
});
