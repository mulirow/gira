CREATE TABLE "Space" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Space_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Space_name_key" ON "Space"("name");

INSERT INTO "Space" ("id", "name", "updatedAt")
SELECT 'space-' || md5("location"), "location", CURRENT_TIMESTAMP
FROM "Resource"
GROUP BY "location";

CREATE TABLE "SpaceManager" (
    "spaceId" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaceManager_pkey" PRIMARY KEY ("spaceId", "managerId")
);

CREATE INDEX "SpaceManager_managerId_idx" ON "SpaceManager"("managerId");

INSERT INTO "SpaceManager" ("spaceId", "managerId")
SELECT DISTINCT "Space"."id", "ResourceManager"."managerId"
FROM "ResourceManager"
JOIN "Resource" ON "Resource"."id" = "ResourceManager"."resourceId"
JOIN "Space" ON "Space"."name" = "Resource"."location";

ALTER TABLE "SpaceManager"
    ADD CONSTRAINT "SpaceManager_spaceId_fkey"
    FOREIGN KEY ("spaceId") REFERENCES "Space"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SpaceManager"
    ADD CONSTRAINT "SpaceManager_managerId_fkey"
    FOREIGN KEY ("managerId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

DROP TABLE "ResourceManager";

CREATE INDEX "Resource_location_idx" ON "Resource"("location");

ALTER TABLE "Resource"
    ADD CONSTRAINT "Resource_location_fkey"
    FOREIGN KEY ("location") REFERENCES "Space"("name")
    ON DELETE RESTRICT ON UPDATE CASCADE;