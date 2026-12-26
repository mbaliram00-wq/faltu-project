-- Support case durable idempotency (issue #403)
ALTER TABLE "SupportCase" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
ALTER TABLE "SupportCase" ADD COLUMN IF NOT EXISTS "idempotencyHash" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "SupportCase_storeId_idempotencyKey_key"
  ON "SupportCase" ("storeId", "idempotencyKey");

ALTER TABLE "SupportCaseMessage" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
ALTER TABLE "SupportCaseMessage" ADD COLUMN IF NOT EXISTS "idempotencyHash" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "SupportCaseMessage_caseId_authorId_idempotencyKey_key"
  ON "SupportCaseMessage" ("caseId", "authorId", "idempotencyKey");
