// Safe detail of an error for the client: only a local day or a day position of its own request.
export interface DomainErrorDetails {
  day?: string;
  dayIndex?: number;
}

export class DomainError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: DomainErrorDetails;

  constructor(code: string, statusCode: number, message: string, options?: { cause?: unknown; details?: DomainErrorDetails }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "DomainError";
    this.code = code;
    this.statusCode = statusCode;
    if (options?.details) this.details = options.details;
  }
}
