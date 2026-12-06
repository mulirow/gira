// Prisma 7 + @prisma/adapter-pg: unique/foreign key violations arrive as P2002/P2003.
// Other SQLSTATEs (e.g. 23P01 exclusion violation) arrive as P2039 (model queries) or
// P2010 (raw queries), with the driver details in `meta`.
// These helpers read plain properties so they work with any Prisma error and with test doubles.

const BOOKING_NO_OVERLAP = "Booking_no_overlap";
const EXCLUSION_VIOLATION = "23P01";
// Lost a lock race (deadlock) or a serialization failure: the transaction was rolled back, so retry-or-conflict.
const LOCK_RACE_SQLSTATES = new Set(["40P01", "40001"]);

type Fields = Record<string, unknown>;

function asFields(value: unknown): Fields | undefined {
  return typeof value === "object" && value !== null ? (value as Fields) : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function errorCode(error: unknown): string | undefined {
  return asString(asFields(error)?.code);
}

function driverError(error: unknown) {
  const meta = asFields(asFields(error)?.meta);
  const cause = asFields(asFields(meta?.driverAdapterError)?.cause);
  return {
    sqlState: asString(cause?.code) ?? asString(meta?.code),
    constraint: asString(cause?.constraint),
    message: asString(cause?.message) ?? asString(meta?.message),
  };
}

export function isUniqueViolation(error: unknown): boolean {
  return errorCode(error) === "P2002";
}

export function isForeignKeyViolation(error: unknown): boolean {
  return errorCode(error) === "P2003";
}

export function isBookingOverlapViolation(error: unknown): boolean {
  const { sqlState, constraint, message } = driverError(error);
  if (sqlState !== EXCLUSION_VIOLATION) return false;
  // The adapter does not expose the constraint name as a field; Postgres quotes it in the message.
  // Match only the quoted name: the surrounding words follow lc_messages (e.g. "restrição" in pt_BR).
  return constraint === BOOKING_NO_OVERLAP || message?.includes(`"${BOOKING_NO_OVERLAP}"`) === true;
}

// Prisma reports a write conflict or deadlock as P2034; raw/driver errors carry the SQLSTATE.
export function isLockRace(error: unknown): boolean {
  if (errorCode(error) === "P2034") return true;
  const { sqlState } = driverError(error);
  return sqlState !== undefined && LOCK_RACE_SQLSTATES.has(sqlState);
}

export function isRecordNotFound(error: unknown): boolean {
  return errorCode(error) === "P2025";
}
