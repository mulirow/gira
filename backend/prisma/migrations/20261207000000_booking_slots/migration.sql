-- A booking request now has 1 to 31 days. "Booking" is the request (its startsAt/endsAt are the total
-- interval) and each day is a "BookingSlot". The status of a slot copies the booking's, kept in the
-- same transaction by the app, because an exclusion constraint only sees its own table.
-- Order matters: the new constraint exists before the old one is dropped, so there is no unprotected window.

CREATE TABLE "BookingSlot" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "BookingStatus" NOT NULL,

    CONSTRAINT "BookingSlot_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BookingSlot_resourceId_startsAt_endsAt_status_idx" ON "BookingSlot"("resourceId", "startsAt", "endsAt", "status");

CREATE INDEX "BookingSlot_bookingId_idx" ON "BookingSlot"("bookingId");

ALTER TABLE "BookingSlot" ADD CONSTRAINT "BookingSlot_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every existing booking becomes a request of one day (older rows may cross midnight: the day rule is for new requests).
INSERT INTO "BookingSlot" ("id", "bookingId", "resourceId", "startsAt", "endsAt", "status")
SELECT "id", "id", "resourceId", "startsAt", "endsAt", "status" FROM "Booking";

ALTER TABLE "BookingSlot"
  ADD CONSTRAINT "BookingSlot_valid_period" CHECK ("endsAt" > "startsAt");

-- The constraint index shares the name with the constraint and index names are unique per schema:
-- free the name on "Booking" first, create the same rule on "BookingSlot", then drop the old one.
ALTER TABLE "Booking" RENAME CONSTRAINT "Booking_no_overlap" TO "Booking_no_overlap_old";

-- Same name and same rule as before, now over the days.
ALTER TABLE "BookingSlot"
  ADD CONSTRAINT "Booking_no_overlap"
  EXCLUDE USING gist ("resourceId" WITH =, tstzrange("startsAt", "endsAt", '[)') WITH &&)
  WHERE (status IN ('PENDING', 'APPROVED'));

ALTER TABLE "Booking" DROP CONSTRAINT "Booking_no_overlap_old";
