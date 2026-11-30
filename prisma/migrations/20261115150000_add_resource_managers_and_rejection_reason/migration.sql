CREATE TABLE "ResourceManager" (
    "resourceId" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResourceManager_pkey" PRIMARY KEY ("resourceId", "managerId")
);

CREATE INDEX "ResourceManager_managerId_idx" ON "ResourceManager"("managerId");

ALTER TABLE "ResourceManager"
    ADD CONSTRAINT "ResourceManager_resourceId_fkey"
    FOREIGN KEY ("resourceId") REFERENCES "Resource"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ResourceManager"
    ADD CONSTRAINT "ResourceManager_managerId_fkey"
    FOREIGN KEY ("managerId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Booking"
    ADD COLUMN "rejectionReason" VARCHAR(300);