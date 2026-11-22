-- Additive, draft-only city-provisioning intake. No activation/backfill.
-- The runtime city list continues to come from approved config defaults.
CREATE TABLE "CityLaunchDraft" (
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "proposedConfig" JSONB NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CityLaunchDraft_pkey" PRIMARY KEY ("slug"),
    CONSTRAINT "CityLaunchDraft_state_draft_only" CHECK ("state" = 'DRAFT')
);

CREATE INDEX "CityLaunchDraft_state_createdAt_idx"
    ON "CityLaunchDraft"("state", "createdAt");
