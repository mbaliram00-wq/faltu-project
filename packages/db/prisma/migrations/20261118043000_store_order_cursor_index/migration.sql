-- Supports stable keyset pagination for store order queues.
-- Sort order is createdAt DESC, id DESC; storeId is the authenticated scope.
CREATE INDEX IF NOT EXISTS "Order_storeId_createdAt_id_idx"
  ON "Order" ("storeId", "createdAt", "id");
