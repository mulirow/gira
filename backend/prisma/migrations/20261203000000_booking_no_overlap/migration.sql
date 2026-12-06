-- Booking integrity enforced by the database (Prisma cannot model these constraints).
-- Before applying on a database with data, check for existing overlaps between
-- PENDING/APPROVED bookings of the same resource: this migration fails if there are any.

-- Needed to combine equality on "resourceId" with range overlap in one GiST index.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_valid_period" CHECK ("endsAt" > "startsAt");

-- Half-open ranges: a booking ending at 10:00 does not conflict with one starting at 10:00.
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_no_overlap"
  EXCLUDE USING gist ("resourceId" WITH =, tstzrange("startsAt", "endsAt", '[)') WITH &&)
  WHERE (status IN ('PENDING', 'APPROVED'));
