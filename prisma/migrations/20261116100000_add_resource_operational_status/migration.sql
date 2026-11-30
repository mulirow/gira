CREATE TYPE "ResourceOperationalStatus" AS ENUM ('AVAILABLE', 'IN_MAINTENANCE', 'BROKEN');

ALTER TABLE "Resource"
    ADD COLUMN "operationalStatus" "ResourceOperationalStatus" NOT NULL DEFAULT 'AVAILABLE';

CREATE UNIQUE INDEX "Resource_location_name_key" ON "Resource"("location", "name");