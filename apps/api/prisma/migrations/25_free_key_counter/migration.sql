-- Atomic cap counter for self-serve free developer keys.
--
-- One row per UTC date. The route increments with
-- UPDATE ... WHERE count < cap, so concurrent requests cannot both take the
-- last slot. The license insert happens in the same transaction as the
-- increment, so a failed mint does not leak a counter slot.

CREATE TABLE "free_key_counter" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "count" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
