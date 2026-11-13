-- Platform admin mutation audit.
-- No relation to User: audit history must survive account deletion.
-- Request payloads, credentials, buyer PII and payout destinations are never stored.
CREATE TABLE "AdminAuditEvent" (
  "id" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorRole" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "responseStatus" INTEGER NOT NULL,
  "requestId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminAuditEvent_createdAt_id_idx"
  ON "AdminAuditEvent"("createdAt", "id");
CREATE INDEX "AdminAuditEvent_actorId_createdAt_idx"
  ON "AdminAuditEvent"("actorId", "createdAt");
CREATE INDEX "AdminAuditEvent_resourceType_createdAt_idx"
  ON "AdminAuditEvent"("resourceType", "createdAt");
