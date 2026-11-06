-- A native push token represents one app installation and must have one
-- active account owner. Keep the most recently updated mapping when cleaning
-- historical duplicates, then enforce global uniqueness at the database layer.
WITH ranked_tokens AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "token"
      ORDER BY "updatedAt" DESC, "createdAt" DESC, "id" DESC
    ) AS position
  FROM "DeviceToken"
)
DELETE FROM "DeviceToken" AS existing
USING ranked_tokens AS ranked
WHERE existing."id" = ranked."id"
  AND ranked.position > 1;

DROP INDEX IF EXISTS "DeviceToken_userId_token_key";

CREATE UNIQUE INDEX "DeviceToken_token_key"
  ON "DeviceToken"("token");
