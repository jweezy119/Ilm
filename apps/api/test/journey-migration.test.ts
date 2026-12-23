import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(resolve(__dirname, '../prisma/migrations/27_journey_gamification/migration.sql'), 'utf8');
const schema = readFileSync(resolve(__dirname, '../prisma/schema.prisma'), 'utf8');

describe('journey gamification migration', () => {
  it('adds unique natural and idempotency keys', () => {
    expect(migration).toContain('CONSTRAINT "journey_events_user_dedupe_key_key" UNIQUE ("user_id", "dedupe_key")');
    expect(migration).toContain('CONSTRAINT "journey_events_user_idempotency_key_key" UNIQUE ("user_id", "idempotency_key")');
    expect(schema).toContain('@@unique([userId, dedupeKey])');
    expect(schema).toContain('@@unique([userId, idempotencyKey])');
  });

  it('adds the supporting indexes and a revocable share token index', () => {
    expect(migration).toContain('journey_events_user_day_kind_idx');
    expect(migration).toContain('journey_events_user_journey_kind_idx');
    expect(migration).toContain('journey_events_user_passage_key_idx');
    expect(migration).toContain('CONSTRAINT "journey_shares_token_hash_key" UNIQUE ("token_hash")');
    expect(migration).toContain('revoked_at');
  });

  it('is additive only', () => {
    expect(/\bDROP\s+(TABLE|COLUMN|INDEX)/i.test(migration)).toBe(false);
    expect(/\bALTER\s+TABLE\s+"(journeys|journey_nodes)"/i.test(migration)).toBe(false);
  });
});
