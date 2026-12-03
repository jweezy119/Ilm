-- Central Brain: Zero-Prose Persistent Semantic Memory & Anonymized Study Signals

CREATE TABLE "query_memories" (
    "id" TEXT NOT NULL,
    "normalized_query" TEXT NOT NULL,
    "display_query" TEXT NOT NULL,
    "verdict" TEXT NOT NULL DEFAULT 'unknown',
    "source" TEXT NOT NULL DEFAULT 'local',
    "hit_count" INTEGER NOT NULL DEFAULT 1,
    "corpus_verdicts" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "query_memories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "query_passage_memories" (
    "id" TEXT NOT NULL,
    "query_memory_id" TEXT NOT NULL,
    "passage_key" TEXT NOT NULL,
    "text_id" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'local',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "query_passage_memories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "query_passage_signals" (
    "id" TEXT NOT NULL,
    "normalized_query" TEXT NOT NULL,
    "passage_key" TEXT NOT NULL,
    "click_count" INTEGER NOT NULL DEFAULT 0,
    "save_count" INTEGER NOT NULL DEFAULT 0,
    "compare_count" INTEGER NOT NULL DEFAULT 0,
    "last_signal_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "query_passage_signals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "passage_pair_signals" (
    "id" TEXT NOT NULL,
    "source_passage_key" TEXT NOT NULL,
    "target_passage_key" TEXT NOT NULL,
    "co_compare_count" INTEGER NOT NULL DEFAULT 0,
    "co_journey_count" INTEGER NOT NULL DEFAULT 0,
    "co_save_count" INTEGER NOT NULL DEFAULT 0,
    "last_signal_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "passage_pair_signals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "query_memories_normalized_query_key" ON "query_memories"("normalized_query");
CREATE INDEX "query_memories_hit_count_idx" ON "query_memories"("hit_count" DESC);
CREATE INDEX "query_memories_updated_at_idx" ON "query_memories"("updated_at" DESC);

CREATE UNIQUE INDEX "query_passage_memories_query_memory_id_passage_key_key" ON "query_passage_memories"("query_memory_id", "passage_key");
CREATE INDEX "query_passage_memories_query_memory_id_score_idx" ON "query_passage_memories"("query_memory_id", "score" DESC);
CREATE INDEX "query_passage_memories_passage_key_idx" ON "query_passage_memories"("passage_key");

CREATE UNIQUE INDEX "query_passage_signals_normalized_query_passage_key_key" ON "query_passage_signals"("normalized_query", "passage_key");
CREATE INDEX "query_passage_signals_normalized_query_idx" ON "query_passage_signals"("normalized_query");
CREATE INDEX "query_passage_signals_passage_key_idx" ON "query_passage_signals"("passage_key");

CREATE UNIQUE INDEX "passage_pair_signals_source_passage_key_target_passage_key_key" ON "passage_pair_signals"("source_passage_key", "target_passage_key");
CREATE INDEX "passage_pair_signals_co_compare_count_idx" ON "passage_pair_signals"("co_compare_count" DESC);
CREATE INDEX "passage_pair_signals_source_passage_key_idx" ON "passage_pair_signals"("source_passage_key");
CREATE INDEX "passage_pair_signals_target_passage_key_idx" ON "passage_pair_signals"("target_passage_key");

ALTER TABLE "query_passage_memories"
    ADD CONSTRAINT "query_passage_memories_query_memory_id_fkey"
    FOREIGN KEY ("query_memory_id") REFERENCES "query_memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
