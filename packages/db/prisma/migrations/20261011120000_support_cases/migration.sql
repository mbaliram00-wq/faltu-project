-- SupportCase: buyer support tickets with message thread.
CREATE TABLE "SupportCase" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "orderId" TEXT,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "intent" TEXT NOT NULL DEFAULT 'other',
    "agentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "SupportCase_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SupportCaseMessage" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorRole" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupportCaseMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SupportCase_buyerId_idx" ON "SupportCase"("buyerId");
CREATE INDEX "SupportCase_status_idx" ON "SupportCase"("status");
CREATE INDEX "SupportCase_orderId_idx" ON "SupportCase"("orderId");
CREATE INDEX "SupportCaseMessage_caseId_idx" ON "SupportCaseMessage"("caseId");

ALTER TABLE "SupportCaseMessage" ADD CONSTRAINT "SupportCaseMessage_caseId_fkey"
  FOREIGN KEY ("caseId") REFERENCES "SupportCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
