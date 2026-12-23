-- Journey gamification ledger and revocable share links.
--
-- Both tables are additive. Existing journeys, nodes, and workspace exports are
-- untouched. The ledger stores keys, not text: the passage key is enough to
-- identify the act and the corpus still owns the content.
--
-- dedupe_key makes the natural act unique per user, so a double click cannot
-- create a second award even if the client sends a fresh idempotency key.
-- idempotency_key makes a retried request return the original row.

CREATE TABLE "journey_events" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "user_id" TEXT NOT NULL,
  "journey_id" TEXT,
  "passage_key" TEXT,
  "text_id" TEXT,
  "kind" TEXT NOT NULL,
  "dedupe_key" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "xp_awarded" INTEGER NOT NULL DEFAULT 0,
  "correct" BOOLEAN,
  "pair_key" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "journey_events_user_dedupe_key_key" UNIQUE ("user_id", "dedupe_key"),
  CONSTRAINT "journey_events_user_idempotency_key_key" UNIQUE ("user_id", "idempotency_key")
);

CREATE INDEX "journey_events_user_day_kind_idx" ON "journey_events"("user_id", "day", "kind");
CREATE INDEX "journey_events_user_journey_kind_idx" ON "journey_events"("user_id", "journey_id", "kind");
CREATE INDEX "journey_events_user_passage_key_idx" ON "journey_events"("user_id", "passage_key");

CREATE TABLE "journey_shares" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "journey_id" TEXT NOT NULL,
  "token_hash" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" TIMESTAMP(3),
  CONSTRAINT "journey_shares_token_hash_key" UNIQUE ("token_hash"),
  CONSTRAINT "journey_shares_journey_id_fkey" FOREIGN KEY ("journey_id") REFERENCES "journeys"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "journey_shares_journey_id_idx" ON "journey_shares"("journey_id");
