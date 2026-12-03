-- CreateTable
CREATE TABLE "licenses" (
    "id" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "key_prefix" TEXT NOT NULL,
    "tier" TEXT NOT NULL DEFAULT 'scholar',
    "email" TEXT,
    "workspace_user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "rate_limit_per_min" INTEGER NOT NULL DEFAULT 600,
    "requests_used" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "licenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "licenses_key_hash_key" ON "licenses"("key_hash");

-- CreateIndex
CREATE INDEX "licenses_workspace_user_id_idx" ON "licenses"("workspace_user_id");

-- CreateIndex
CREATE INDEX "licenses_status_tier_idx" ON "licenses"("status", "tier");
