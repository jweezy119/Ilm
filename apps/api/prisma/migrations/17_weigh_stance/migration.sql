-- Closed-set stance label for a remembered (query, passage) judgement.
-- Plain search memories keep the default; weighing writes supports/contradicts/etc.
ALTER TABLE "query_passage_memories" ADD COLUMN IF NOT EXISTS "stance" TEXT NOT NULL DEFAULT 'unrelated';
