UPDATE "Resource"
SET "operationalStatus" = 'IN_MAINTENANCE'
WHERE "isActive" = false AND "operationalStatus" = 'AVAILABLE';

DROP INDEX "Resource_isActive_name_idx";

ALTER TABLE "Resource" DROP COLUMN "isActive";
ALTER TABLE "Space" DROP COLUMN "isActive";

CREATE INDEX "Resource_operationalStatus_name_idx" ON "Resource"("operationalStatus", "name");