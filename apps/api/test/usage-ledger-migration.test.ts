import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  join(__dirname, '../prisma/migrations/30_usage_ledger_latency_bigint/migration.sql'),
  'utf8',
);

describe('usage-ledger BIGINT migration', () => {
  it('converts every cumulative latency counter to bigint', () => {
    for (const table of [
      'jev_daily_feature_usage',
      'laya_daily_usage',
      'savant_daily_usage',
      'savant_daily_by_scope',
    ]) {
      expect(migration).toContain(
        `ALTER TABLE "${table}"\n  ALTER COLUMN "latency_ms_sum" TYPE bigint USING "latency_ms_sum"::bigint;`,
      );
    }
  });

  it('does not cast a cumulative total back to int4', () => {
    expect(migration).not.toContain('::integer');
    expect(migration).not.toContain('LEAST(2147483647');
  });
});