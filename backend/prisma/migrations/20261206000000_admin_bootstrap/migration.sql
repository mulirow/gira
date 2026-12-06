-- One-row marker that makes "define the first administrator" work once in the life of the database.
-- Enforced by the database: the primary key and the CHECK allow only the row with id = 1.
-- No foreign key on purpose: the marker survives even if the user is deleted.
CREATE TABLE "AdminBootstrap" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminBootstrap_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AdminBootstrap_single_row" CHECK ("id" = 1)
);

-- Installations that already have an administrator (set by hand): the command is closed for them.
-- Deterministic (oldest admin, ties by id) and it changes no "isAdmin". No admin, no row.
INSERT INTO "AdminBootstrap" ("id", "userId")
SELECT 1, "id" FROM "User" WHERE "isAdmin" ORDER BY "createdAt", "id" LIMIT 1;
