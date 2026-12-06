import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { describe, expect, it, inject } from "vitest";

const migrationsDir = fileURLToPath(new URL("../../prisma/migrations/", import.meta.url));
const TARGET = "20261207000000_booking_slots";
const migrations = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const sqlOf = (name: string) => readFileSync(`${migrationsDir}${name}/migration.sql`, "utf8");

function urlFor(database: string): string {
  const url = new URL(inject("testDatabaseUrl"));
  url.pathname = `/${database}`;
  return url.toString();
}

// A scratch database in the same container, migrated up to the one before TARGET and filled with bookings
// as the previous version wrote them (one period per booking).
async function withPreviousSchema(run: (client: pg.Client) => Promise<void>) {
  const name = `gira_mig_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  const admin = new pg.Client({ connectionString: inject("testDatabaseUrl") });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  const client = new pg.Client({ connectionString: urlFor(name) });
  try {
    await client.connect();
    for (const migration of migrations.filter((candidate) => candidate < TARGET)) await client.query(sqlOf(migration));
    await run(client);
  } finally {
    await client.end();
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.end();
  }
}

async function seed(client: pg.Client) {
  await client.query(`
    INSERT INTO "User" (id, name, email, "updatedAt") VALUES ('u1', 'Usuário', 'u1@ufpe.br', now());
    INSERT INTO "Coordination" (id, name, "updatedAt") VALUES ('c1', 'Coordenação', now());
    INSERT INTO "Resource" (id, name, description, "coordinationId", "updatedAt") VALUES ('r1', 'Sala', 'Sala', 'c1', now()), ('r2', 'Sala 2', 'Sala', 'c1', now());
    INSERT INTO "Booking" (id, "resourceId", "userId", "startsAt", "endsAt", status, "updatedAt") VALUES
      ('b-approved', 'r1', 'u1', '2030-03-04T12:00:00Z', '2030-03-04T14:00:00Z', 'APPROVED', now()),
      ('b-pending', 'r1', 'u1', '2030-03-05T12:00:00Z', '2030-03-05T13:00:00Z', 'PENDING', now()),
      ('b-rejected', 'r1', 'u1', '2030-03-04T12:30:00Z', '2030-03-04T13:00:00Z', 'REJECTED', now()),
      ('b-canceled', 'r1', 'u1', '2030-03-06T12:00:00Z', '2030-03-06T13:00:00Z', 'CANCELED', now()),
      ('b-long', 'r2', 'u1', '2030-03-04T22:00:00Z', '2030-03-07T02:00:00Z', 'APPROVED', now())`);
}

describe("migration booking_slots", () => {
  it("turns each existing booking into one identical slot and keeps the agenda the same", async () => {
    await withPreviousSchema(async (client) => {
      await seed(client);
      const agenda = `SELECT "resourceId", "startsAt", "endsAt", status FROM "%T" WHERE status IN ('PENDING', 'APPROVED') ORDER BY "resourceId", "startsAt"`;
      const before = (await client.query(agenda.replace("%T", "Booking"))).rows;

      await client.query(sqlOf(TARGET));

      const slots = (await client.query(`SELECT id, "bookingId", "resourceId", "startsAt", "endsAt", status FROM "BookingSlot" ORDER BY id`)).rows;
      const bookings = (await client.query(`SELECT id, "resourceId", "startsAt", "endsAt", status FROM "Booking" ORDER BY id`)).rows;
      expect(slots).toHaveLength(bookings.length);
      expect(slots).toEqual(bookings.map((booking) => ({ ...booking, bookingId: booking.id })));
      expect((await client.query(agenda.replace("%T", "BookingSlot"))).rows).toEqual(before);
      // Legacy rows may cross midnight: they stay valid as one-day slots.
      expect(slots.find((slot) => slot.id === "b-long")).toBeDefined();
    });
  });

  it("keeps Booking_no_overlap only on BookingSlot and refuses an overlapping slot afterwards", async () => {
    await withPreviousSchema(async (client) => {
      await seed(client);
      await client.query(sqlOf(TARGET));

      const constraints = (
        await client.query(`SELECT conrelid::regclass::text AS "table" FROM pg_constraint WHERE conname LIKE 'Booking%no_overlap%'`)
      ).rows;
      expect(constraints).toEqual([{ table: '"BookingSlot"' }]);

      const insert = (id: string, start: string, end: string, status: string) =>
        client.query(
          `INSERT INTO "BookingSlot" (id, "bookingId", "resourceId", "startsAt", "endsAt", status) VALUES ($1, 'b-pending', 'r1', $2, $3, $4::"BookingStatus")`,
          [id, start, end, status],
        );
      await expect(insert("s1", "2030-03-04T13:00:00Z", "2030-03-04T15:00:00Z", "PENDING")).rejects.toMatchObject({ code: "23P01" });
      await expect(insert("s2", "2030-03-04T14:00:00Z", "2030-03-04T15:00:00Z", "PENDING")).resolves.toBeDefined();
      await expect(insert("s3", "2030-03-04T12:00:00Z", "2030-03-04T14:00:00Z", "REJECTED")).resolves.toBeDefined();
      await expect(insert("s4", "2030-03-08T12:00:00Z", "2030-03-08T12:00:00Z", "PENDING")).rejects.toMatchObject({ code: "23514" });
    });
  });

  it("changes no status or other booking data", async () => {
    await withPreviousSchema(async (client) => {
      await seed(client);
      const read = () => client.query(`SELECT id, "resourceId", "userId", "startsAt", "endsAt", status, "rejectionReason" FROM "Booking" ORDER BY id`);
      const before = (await read()).rows;
      await client.query(sqlOf(TARGET));
      expect((await read()).rows).toEqual(before);
    });
  });
});
