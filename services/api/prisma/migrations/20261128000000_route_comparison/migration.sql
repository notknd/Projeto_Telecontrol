ALTER TABLE "OrderItem" ADD COLUMN "sequence" INTEGER;

WITH ranked_items AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "orderId"
    ORDER BY "createdAt" ASC, "id" ASC
  ) AS "sequence"
  FROM "OrderItem"
)
UPDATE "OrderItem" AS item
SET "sequence" = ranked_items."sequence"
FROM ranked_items
WHERE item."id" = ranked_items."id";

ALTER TABLE "OrderItem" ALTER COLUMN "sequence" SET NOT NULL;
CREATE UNIQUE INDEX "OrderItem_orderId_sequence_key" ON "OrderItem"("orderId", "sequence");

ALTER TABLE "Route"
  ADD COLUMN "conventionalDistanceMeters" DECIMAL(12,3),
  ADD COLUMN "conventionalPathNodeIds" JSONB;
