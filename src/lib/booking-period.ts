export function parseBookingPeriod(
  startsAtValue: FormDataEntryValue | null,
  endsAtValue: FormDataEntryValue | null,
  now: Date,
) {
  if (typeof startsAtValue !== "string" || typeof endsAtValue !== "string") {
    return null;
  }

  const startsAt = new Date(startsAtValue);
  const endsAt = new Date(endsAtValue);

  if (
    Number.isNaN(startsAt.getTime()) ||
    Number.isNaN(endsAt.getTime()) ||
    startsAt <= now ||
    endsAt <= startsAt
  ) {
    return null;
  }

  return { startsAt, endsAt };
}
